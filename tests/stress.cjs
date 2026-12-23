const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { ExportBatch } = require("../desktop/batch.cjs");
const { History } = require("../desktop/history.cjs");

test("two pages of mixed jobs save unique files and reopen with consistent History", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "MediaCuckoo stress "));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const output = path.join(dir, "results");
  await fs.mkdir(output);
  const video = path.join(dir, "sample.mp4");
  const image = path.join(dir, "sample.png");
  execFileSync(require("ffmpeg-static"), [
    "-v",
    "error",
    "-nostdin",
    "-n",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x360:duration=3",
    "-f",
    "lavfi",
    "-i",
    "sine=duration=3",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    video,
    "-frames:v",
    "1",
    image,
  ]);
  const file = path.join(dir, "history.sqlite");
  const entries = Array.from({ length: 48 }, (_, i) => {
    const format = ["WEBP", "MP3", "MKV", "JPG"][i % 4];
    return {
      input: ["WEBP", "JPG"].includes(format) ? image : video,
      options: { format, quality: "Balanced", resolution: "Original" },
    };
  });
  const history = new History(file);
  const start = process.memoryUsage.rss();
  let peak = start;
  const sample = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage.rss());
  }, 100);
  const completed = [];
  try {
    const results = await new ExportBatch(
      entries,
      output,
      (index, event) => {
        if (event.status === "completed") completed.push(index);
      },
      history,
    ).run();
    for (const result of results) {
      assert.equal(result.status, "completed", result.message);
      assert.ok(result.record.size > 0 && !result.record.temporary);
    }
    assert.deepEqual(completed, [...entries.keys()]);
    assert.equal(new Set(results.map((r) => r.output)).size, entries.length);
    assert.equal((await fs.readdir(output)).length, entries.length);
  } finally {
    clearInterval(sample);
    history.db?.close();
  }
  const restored = new History(file);
  try {
    assert.equal(restored.list(true).records.length, entries.length);
    assert.equal(restored.page().records.length, 25);
    assert.equal(
      restored.page({ page: 1 }).records.length,
      entries.length - 25,
    );
  } finally {
    restored.db?.close();
  }
  t.diagnostic(
    "Batch controller RSS, initial to sampled peak in MiB " +
      [start, peak].map((bytes) => (bytes / 1048576).toFixed(1)).join(" to "),
  );
});
