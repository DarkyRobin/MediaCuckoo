const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { ExportBatch } = require("../desktop/batch.cjs");
const sharp = require("sharp");

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo batch "));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const output = path.join(dir, "results");
  await fs.mkdir(output);
  await sharp({
    create: { width: 80, height: 40, channels: 3, background: "red" },
  })
    .png()
    .toFile(path.join(dir, "photo.png"));
  const entry = (file, format) => ({
    input: path.join(dir, file),
    options: { format, quality: "Balanced", resolution: "Original" },
  });
  return { dir, output, entry };
}

test("one run handles image, video and audio in order, continuing after a failed entry", async (t) => {
  const { dir, output, entry } = await fixture(t);
  execFileSync(require("ffmpeg-static"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=64x64:duration=1",
    "-f",
    "lavfi",
    "-i",
    "sine=duration=1",
    path.join(dir, "clip.mp4"),
  ]);
  const items = [
    entry("photo.png", "JPG"),
    entry("gone.mp4", "MOV"),
    entry("clip.mp4", "MP3"),
    entry("clip.mp4", "MKV"),
  ];
  const events = [];
  const batch = new ExportBatch(items, output, (index, e) =>
    events.push([index, e.status]),
  );
  const results = await batch.run();
  assert.deepEqual(
    results.map((r) => r.status),
    ["completed", "failed", "completed", "completed"],
  );
  assert.deepEqual([...new Set(events.map(([i]) => i))], [0, 1, 2, 3]);
  for (let i = 1; i < events.length; i++)
    assert.ok(events[i][0] >= events[i - 1][0]);
  assert.deepEqual((await fs.readdir(output)).sort(), [
    "clip.mkv",
    "clip.mp3",
    "photo.jpg",
  ]);
});

test("per-file cancellation continues, batch stop retains saved outputs and never starts waiting items", async (t) => {
  const { output, entry } = await fixture(t);
  const events = [];
  const batch = new ExportBatch(
    ["WEBP", "AVIF", "JPG", "PNG"].map((format) => entry("photo.png", format)),
    output,
    (index, e) => {
      events.push([index, e.status]);
      if (index === 0 && e.status === "converting") batch.cancel(index);
      if (index === 1 && e.status === "converting") batch.cancel(0);
      if (index === 2 && e.status === "converting") batch.stop();
    },
  );
  const results = await batch.run();
  assert.deepEqual(
    results.map((r) => r.status),
    ["cancelled", "completed", "cancelled", "cancelled"],
  );
  assert.deepEqual(
    events.filter(([i]) => i === 3),
    [[3, "cancelled"]],
  );
  assert.deepEqual(await fs.readdir(output), ["photo.avif"]);
});
