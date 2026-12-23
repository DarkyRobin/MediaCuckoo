const path = require("node:path");
const {
  inputs,
  maxClips,
  qualities,
  resolutions,
} = require("../shared/formats.json");

function typeOf(input) {
  if (typeof input !== "string" || !path.isAbsolute(input)) return;
  const ext = path.extname(input).slice(1).toLowerCase();
  return Object.keys(inputs).find((type) =>
    inputs[type].split(" ").includes(ext),
  );
}

// Retain only local file capabilities and numeric processing parameters.
// HTTP sources, progress events and temporary paths never enter this table.
function snapshot(entry) {
  const { id, input, extra = [], outputId, size, options } = entry;
  if (
    typeof id !== "string" ||
    !/^(output-)?[a-f0-9-]{36}$/i.test(id) ||
    (outputId !== undefined
      ? id !== "output-" + outputId || input !== undefined
      : !typeOf(input)) ||
    !Array.isArray(extra) ||
    extra.length >= maxClips ||
    extra.some((file) => !typeOf(file))
  )
    throw Error("Invalid local queue entry.");
  const { format, quality, resolution, task } = options;
  if (
    !Number.isSafeInteger(size) ||
    size < 0 ||
    typeof format !== "string" ||
    !/^[A-Z0-9]{2,8}$/.test(format) ||
    typeof quality !== "string" ||
    !Object.hasOwn(qualities, quality) ||
    typeof resolution !== "string" ||
    !Object.hasOwn(resolutions, resolution)
  )
    throw Error("Invalid queue settings.");
  let operation;
  if (task?.mode === "compress" && Number.isSafeInteger(task.target))
    operation = { mode: "compress", target: task.target };
  else if (task?.mode === "merge") operation = { mode: "merge" };
  else if (task?.mode === "edit") {
    const { start, end, crop } = task;
    if (
      !Number.isFinite(start) ||
      (end !== null && !Number.isFinite(end)) ||
      (crop !== undefined &&
        ![crop?.left, crop?.top, crop?.right, crop?.bottom].every(
          Number.isInteger,
        ))
    )
      throw Error("Invalid edit.");
    operation = {
      mode: "edit",
      start,
      end,
      crop: crop && {
        left: crop.left,
        top: crop.top,
        right: crop.right,
        bottom: crop.bottom,
      },
    };
  } else if (task !== undefined) throw Error("Unknown task.");
  return {
    id,
    input,
    extra,
    outputId,
    size,
    options: { format, quality, resolution, task: operation },
  };
}

class Pending {
  constructor(db) {
    this.db = db;
    this.sources = new Map();
    db.exec(
      "CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, entry TEXT NOT NULL, status TEXT NOT NULL, message TEXT, priority INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
    this.write = db.prepare(
      "INSERT INTO pending(id,entry,status) VALUES (?,?,'queued') ON CONFLICT(id) DO UPDATE SET entry=excluded.entry,status=CASE WHEN ? THEN 'queued' ELSE status END",
    );
    this.finish = db.prepare(
      "UPDATE pending SET status=?,message=? WHERE id=?",
    );
    this.drop = db.prepare("DELETE FROM pending WHERE id=?");
  }
  folder(value) {
    if (value !== undefined)
      this.db
        .prepare("INSERT OR REPLACE INTO preferences VALUES ('folder',?)")
        .run(value);
    return this.db
      .prepare("SELECT value FROM preferences WHERE key='folder'")
      .get()?.value;
  }
  // An interrupted run is already queued on disk. No worker is launched at startup.
  remember(entries, starting = false) {
    const rows = entries
      .filter((entry) => !Object.hasOwn(entry, "url"))
      .map(snapshot);
    if (!rows.length) return;
    this.db.exec("BEGIN");
    try {
      for (const row of rows)
        this.write.run(row.id, JSON.stringify(row), Number(starting));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  settle(id, state) {
    if (state.status === "failed" || state.status === "cancelled")
      this.finish.run(state.status, state.message, id);
  }
  forget(ids) {
    this.db
      .prepare(
        "DELETE FROM pending WHERE id IN (SELECT value FROM json_each(?))",
      )
      .run(JSON.stringify(ids));
  }
  next(id) {
    this.db
      .prepare(
        "UPDATE pending SET priority=(SELECT COALESCE(MIN(priority),0)-1 FROM pending) WHERE id=?",
      )
      .run(id);
  }
  expand(entry) {
    if (!entry.sourceId) return entry;
    const saved = this.sources.get(entry.sourceId);
    if (!saved || saved.id !== entry.id)
      throw Error("Unknown recovered source.");
    // A recovered merge or edit retains its exact inputs and settings.
    return {
      ...saved,
      options: saved.options.task ? saved.options : entry.options,
    };
  }
  restore(output) {
    const rows = this.db
      .prepare("SELECT * FROM pending ORDER BY priority,rowid")
      .all();
    return rows.flatMap(({ entry, status, message }) => {
      const data = JSON.parse(entry);
      const { id, options, input, outputId, size, extra } = data;
      const source = input ?? output(outputId);
      if (!typeOf(source)) return [];
      const name = path.basename(source);
      this.sources.set(id, data);
      return {
        item: {
          id,
          ...options,
          type: typeOf(source),
          file: { name, size, sourceId: id },
          clipCount: extra.length ? extra.length + 1 : undefined,
        },
        // Consumed only by preload to deduplicate re-imports of the same local file.
        identity: !options.task ? input : undefined,
        state: status === "queued" ? { status } : { status, message },
      };
    });
  }
}
module.exports = { Pending };
