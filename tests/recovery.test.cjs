const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { History } = require("../desktop/history.cjs");

const options = { format: "MP3", quality: "Balanced", resolution: "Original" };

test("local tasks recover across app restarts and never persist a link", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo recovery "));
  const db = path.join(dir, "history.sqlite");
  let h = new History(db);
  t.after(async () => {
    h.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const task = (mode) => ({
    id: randomUUID(),
    input: path.join(dir, mode + ".wav"),
    size: 64000,
    options: { ...options },
  });
  const one = task("one"),
    two = task("two"),
    three = task("three");
  two.options.task = { mode: "compress", target: 32000 };
  three.options.task = { mode: "merge" };
  three.extra = [one.input, two.input];
  h.pending.remember(
    [one, two, three, { url: "https://example.org/?secret=token", options }],
    true,
  );
  h.pending.next(three.id);
  h.pending.settle(one.id, { status: "failed", message: "Missing file" });
  h.pending.settle(two.id, { status: "cancelled", message: "Stopped" });
  h.pending.folder(dir);
  h.db.close();
  h = new History(db);
  const rows = h.pending.restore();
  assert.deepEqual(
    rows.map((r) => r.state.status),
    ["queued", "failed", "cancelled"],
  );
  assert.equal(h.pending.folder(), dir);
  assert.equal(rows[0].item.clipCount, 3);
  assert.equal(rows[2].item.task.target, 32000);
  const restored = h.pending.expand({
    id: three.id,
    sourceId: three.id,
    options: {},
  });
  assert.deepEqual(restored.extra, [one.input, two.input]);
  assert.throws(() => h.pending.expand({ sourceId: one.input, id: one.input }));
  assert.doesNotMatch(
    JSON.stringify(h.db.prepare("SELECT * FROM pending").all()),
    /token|example.org/,
  );
  h.pending.forget([one.id, two.id]);
  await h.save(randomUUID(), restored, path.join(dir, "three.mp3"));
  assert.equal(h.pending.restore().length, 0);
  assert.equal(h.page().total, 1);
});

test("paged and archived history is independent of queue visibility", () => {
  const h = new History(":memory:");
  try {
    for (let i = 0; i < 57; i++) {
      const id = String(i);
      h.put({
        id,
        output: "path/sample " + id + ".mp3",
        name: "file_" + id + ".wav",
        inputFormat: "WAV",
        format: "MP3",
        operation: i % 2 ? "Conversion" : "Editing",
      });
    }
    assert.equal(h.page().records.length, 25);
    assert.equal(h.page({ page: 2 }).records.length, 7);
    assert.equal(h.page({ page: 1, oldest: true }).records[0].id, "25");
    assert.equal(h.page({ operation: "Editing" }).total, 29);
    assert.equal(h.page({ term: "FILE_2." }).total, 1);
    assert.equal(h.page({ term: "%" }).total, 0);
    assert.equal(h.page({ term: "sample 5." }).total, 1);
    h.dismiss(["22"]);
    h.archive(["22", "33"], true);
    assert.equal(h.page().total, 55);
    assert.equal(h.page({ archived: true }).total, 2);
    assert.equal(h.list(true).records.length, 56);
    assert.equal(
      h.list(true).records.some((row) => row.id === "33"),
      true,
    );
    h.archive(["22"], false);
    assert.equal(h.page({ archived: true }).total, 1);
    assert.equal(
      h.list(true).records.some((row) => row.id === "22"),
      false,
    );
  } finally {
    h.db.close();
  }
});

test("pre-upgrade SQLite profile can be reopened without losing records", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo migration "));
  const file = path.join(dir, "legacy.sqlite");
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE history(id TEXT PRIMARY KEY,record TEXT NOT NULL,visible INTEGER NOT NULL DEFAULT 1)",
  );
  db.prepare("INSERT INTO history VALUES (?,?,0)").run(
    "older",
    JSON.stringify({ id: "older", name: "older.wav", format: "MP3" }),
  );
  db.close();
  const h = new History(file);
  t.after(async () => {
    h.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  assert.equal(h.page().records[0].name, "older.wav");
  assert.equal(h.list(true).records.length, 0);
  assert.equal(h.pending.restore().length, 0);
  h.archive(["older"], true);
  assert.equal(h.page({ archived: true }).total, 1);
});
