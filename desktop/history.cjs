const { Pending } = require("./pending.cjs");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs/promises");
const path = require("node:path");
const { videoFormats, imageFormats } = require("../shared/formats.json");
const allowed = new Set([...videoFormats, ...imageFormats, "MP3"]);

function searchText(record) {
  return [record.name, record.output, record.inputFormat, record.format]
    .join(" ")
    .toLowerCase();
}

// One row per successful attempt. Queue visibility is independent of retention.
class History {
  constructor(file) {
    this.session = new Map();
    try {
      this.db = new DatabaseSync(file);
      this.db.exec(
        "CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, record TEXT NOT NULL, visible INTEGER NOT NULL DEFAULT 1)",
      );
      this.db.exec("BEGIN");
      const columns = new Set(
        this.db
          .prepare("PRAGMA table_info(history)")
          .all()
          .map((column) => column.name),
      );
      if (!columns.has("archived"))
        this.db.exec(
          "ALTER TABLE history ADD COLUMN archived INTEGER NOT NULL DEFAULT 0",
        );
      // Only the migration and new saves need to decode complete records.
      if (!columns.has("searchText")) {
        this.db.exec(
          "ALTER TABLE history ADD COLUMN searchText TEXT; ALTER TABLE history ADD COLUMN operation TEXT",
        );
        this.db.function("search_text", (raw) => searchText(JSON.parse(raw)));
        this.db.exec(
          "UPDATE history SET searchText=search_text(record),operation=json_extract(record,'$.operation')",
        );
      }
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS by_visibility ON history(visible); CREATE INDEX IF NOT EXISTS by_archive ON history(archived); CREATE INDEX IF NOT EXISTS by_operation ON history(archived,operation)",
      );
      this.pending = new Pending(this.db);
      this.insert = this.db.prepare(
        "INSERT OR IGNORE INTO history (id,record,searchText,operation,visible) VALUES(?,?,?,?,?)",
      );
      this.db.exec("COMMIT");
    } catch (error) {
      console.error("History unavailable", error);
      this.db?.close();
      this.db = null;
    }
  }

  put(record, visible = true) {
    this.insert.run(
      record.id,
      JSON.stringify(record),
      searchText(record),
      record.operation,
      Number(visible),
    );
  }

  async save(id, entry, output, inputFormat) {
    const remote = Object.hasOwn(entry, "url");
    const { format, quality, resolution, task } = entry.options;
    const record = {
      id,
      output,
      format,
      quality,
      resolution,
      name: remote ? path.basename(output) : path.basename(entry.input),
      operation: remote
        ? "Download"
        : !task
          ? "Conversion"
          : task.mode === "compress"
            ? "Compression"
            : "Editing",
      originalSize: entry.originalSize,
      target: task?.mode === "compress" ? task.target : undefined,
      clipCount: task?.mode === "merge" ? 1 + entry.extra.length : undefined,
      inputFormat: remote
        ? inputFormat || "Web"
        : path.extname(entry.input).slice(1).toUpperCase(),
      size: await fs.stat(output).then(
        (s) => s.size,
        () => undefined,
      ),
      completedAt: Date.now(),
    };
    try {
      if (!this.db) throw Error("Storage unavailable");
      this.db.exec("BEGIN");
      this.put(record);
      if (!remote && entry.id) this.pending.drop.run(entry.id);
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db?.isTransaction) this.db.exec("ROLLBACK");
      console.error("Could not persist history", error);
      record.temporary = true;
      this.session.set(id, record);
    }
    return record;
  }

  list(visibleOnly = false) {
    const rows =
      this.db
        ?.prepare(
          "SELECT record,visible FROM history " +
            (visibleOnly ? "WHERE visible=1 " : "") +
            "ORDER BY rowid DESC",
        )
        .all() ?? [];
    return {
      available: !!this.db,
      records: [
        ...Array.from(this.session.values())
          .filter((r) => !visibleOnly || !r.hidden)
          .reverse(),
        ...rows.map((row) => ({
          ...JSON.parse(row.record),
          hidden: !row.visible,
        })),
      ],
    };
  }

  page({
    term = "",
    operation = "All",
    archived = false,
    oldest = false,
    page = 0,
  } = {}) {
    if (
      typeof term !== "string" ||
      typeof operation !== "string" ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > 1e8
    )
      throw Error("Invalid history query.");
    const limit = 25;
    const query = term.trim().toLowerCase();
    const params = [Number(!!archived)];
    let where = " WHERE archived=?";
    if (operation !== "All") {
      where += " AND operation=?";
      params.push(operation);
    }
    if (query) {
      where += " AND instr(searchText,?)>0";
      params.push(query);
    }
    const temp = [...this.session.values()].filter(
      (r) =>
        !!r.archived === !!archived &&
        (operation === "All" || r.operation === operation) &&
        searchText(r).includes(query),
    );
    const stored =
      this.db
        ?.prepare("SELECT count(*) AS n FROM history" + where)
        .get(...params).n ?? 0;
    const total = stored + temp.length;
    const index = Math.min(page, Math.max(0, Math.ceil(total / limit) - 1));
    const start = index * limit;
    const offset = oldest ? start : Math.max(0, start - temp.length);
    const fromMemory = oldest
      ? temp.slice(
          Math.max(0, start - stored),
          Math.max(0, start + limit - stored),
        )
      : temp.reverse().slice(start, start + limit);
    const rows =
      this.db
        ?.prepare(
          "SELECT record FROM history" +
            where +
            " ORDER BY rowid " +
            (oldest ? "ASC" : "DESC") +
            " LIMIT ? OFFSET ?",
        )
        .all(...params, limit - fromMemory.length, offset) ?? [];
    const saved = rows.map((row) => JSON.parse(row.record));
    return {
      total,
      page: index,
      limit,
      records: oldest ? [...saved, ...fromMemory] : [...fromMemory, ...saved],
    };
  }
  archive(ids, value) {
    if (
      !Array.isArray(ids) ||
      ids.length > 25 ||
      !ids.every((id) => typeof id === "string") ||
      typeof value !== "boolean"
    )
      throw Error("Invalid selection");
    this.db
      ?.prepare(
        "UPDATE history SET archived=? WHERE id IN (SELECT value FROM json_each(?))",
      )
      .run(Number(value), JSON.stringify(ids));
    for (const id of ids)
      if (this.session.has(id)) this.session.get(id).archived = value;
  }

  dismiss(ids) {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
      throw Error("Invalid selection");
    this.db
      ?.prepare(
        "UPDATE history SET visible=0 WHERE id IN (SELECT value FROM json_each(?))",
      )
      .run(JSON.stringify(ids));
    for (const id of ids) {
      const record = this.session.get(id);
      if (record) record.hidden = true;
    }
  }

  // The renderer can supply only an opaque job ID, never a path to launch.
  lookup(id) {
    if (typeof id !== "string") throw Error("Invalid output");
    const record =
      this.session.get(id) ??
      JSON.parse(
        this.db?.prepare("SELECT record FROM history WHERE id=?").get(id)
          ?.record ?? "null",
      );
    return record;
  }
  async resolve(id) {
    const record = this.lookup(id);
    if (
      !record ||
      !path.isAbsolute(record.output) ||
      !allowed.has(record.format) ||
      path.extname(record.output).slice(1).toUpperCase() !== record.format ||
      !(await fs.lstat(record.output)).isFile()
    )
      throw Error("Saved output unavailable");
    return record.output;
  }
}

module.exports = { History };
