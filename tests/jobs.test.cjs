const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const {
  queued,
  advance,
  statusOf,
  countsFor,
  restored,
} = require("../src/jobs.ts");
const { History } = require("../desktop/history.cjs");
const { ExportBatch } = require("../desktop/batch.cjs");

const options = { format: "MP3", quality: "Balanced", resolution: "Original" };
const source = {
  ...options,
  id: "track",
  type: "Audio",
  file: { name: "test.wav", size: 240 },
};

test("one status model counts only waiting and active work for the badge", () => {
  const job = queued(source);
  const jobs = [
    job,
    ...[
      "downloading",
      "encoding",
      "compressing",
      "paused",
      "failed",
      "cancelled",
    ].map((status) => advance(job, { status })),
    restored({ id: "done", output: "track.mp3" }),
  ];
  assert.deepEqual(jobs.map(statusOf), [
    "Queued",
    "Downloading",
    "Converting",
    "Compressing",
    "Paused",
    "Failed",
    "Cancelled",
    "Completed",
  ]);
  assert.deepEqual(countsFor(jobs), {
    All: 8,
    Waiting: 1,
    Active: 3,
    Paused: 1,
    Completed: 1,
    Failed: 1,
    Cancelled: 1,
    badge: 4,
  });
  assert.equal(countsFor(jobs.slice(4)).badge, 0);
});

test("final results settle even directly from waiting and ignore late progress", () => {
  const job = queued(source);
  const result = {
    status: "completed",
    record: { id: "done", name: "test.wav", inputFormat: "WAV", size: 42 },
    output: "test.mp3",
  };
  for (const before of [job, advance(job, { status: "cancelling" })]) {
    const saved = advance(before, result);
    assert.equal(statusOf(saved), "Completed");
    assert.equal(saved.percent, 100);
    assert.equal(advance(saved, { status: "queued" }), saved);
    assert.equal(advance(saved, { status: "encoding", seconds: 0 }), saved);
    assert.equal(countsFor([saved]).badge, 0);
  }
});

test("progress follows real byte counts and encoder duration, with no fabricated estimates", () => {
  const job = queued({
    ...options,
    id: "link",
    url: "https://example.org/file?token=private",
  });
  assert.equal(job.name, "example.org");
  const transfer = advance(job, {
    status: "downloading",
    title: "sample",
    bytes: 200,
    total: 1000,
  });
  assert.equal(transfer.percent, 20);
  assert.equal(advance(transfer, { status: "paused" }).percent, 20);
  assert.equal(
    advance(transfer, { status: "encoding", seconds: 1 }).percent,
    undefined,
  );
  assert.equal(
    advance(transfer, { status: "encoding", seconds: 12, duration: 48 })
      .percent,
    25,
  );
});

test("reopening history preserves one record per success and queue visibility without exposing URLs or launching arbitrary paths", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo history "));
  const file = path.join(dir, "history.sqlite");
  let history = new History(file);
  t.after(async () => {
    history.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const output = path.join(dir, "result.mp3");
  await fs.writeFile(output, "existing");
  const entry = { url: "https://example.org/media?secret=private", options };
  await history.save("first", entry, output, "MP4");
  await history.save("first", entry, output, "MP4");
  history.dismiss(["first"]);
  await history.save("second", entry, path.join(dir, "result (1).mp3"), "MP4");
  history.db.close();
  history = new History(file);
  const { records } = history.list();
  assert.deepEqual(
    records.map((r) => [r.id, r.hidden]),
    [
      ["second", false],
      ["first", true],
    ],
  );
  assert.doesNotMatch(JSON.stringify(records), /secret|private|example.org/);
  assert.equal(await history.resolve("first"), output);
  await assert.rejects(history.resolve(output));
  await assert.rejects(history.resolve("second"));
  assert.equal(await fs.readFile(output, "utf8"), "existing");
});

test("pending job controls reorder and remove by stable index without starting removed work", async () => {
  const entries = [0, 1, 2, 3].map((i) => ({ input: "invalid" + i, options }));
  const started = [];
  const batch = new ExportBatch(entries, process.cwd(), (index, state) => {
    if (state.status !== "preparing") return;
    started.push(index);
    if (index === 0) {
      assert.equal(batch.control(0, "remove"), false);
      assert.equal(batch.control(1, "remove"), true);
      assert.equal(batch.control(3, "next"), true);
      assert.equal(batch.control(3, "pause"), false);
    }
  });
  const results = await batch.run();
  assert.deepEqual(started, [0, 3, 2]);
  assert.deepEqual(
    results.map((r) => r.status),
    ["failed", "removed", "failed", "failed"],
  );
});
