const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const ff = require("ffmpeg-static");
const { encode } = require("../desktop/encode.cjs");
const mp3 = (quality) => ({ format: "MP3", quality, resolution: "Original" });
async function fixture(t, silent = false) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media test "));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const input = path.join(dir, "Cebu & Bay.mp4");
  execFileSync(ff, [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=size=128x128:duration=2",
    ...(silent ? [] : ["-f", "lavfi", "-i", "sine=duration=2", "-c:a", "aac"]),
    "-c:v",
    "mpeg4",
    input,
  ]);
  return { dir, input };
}
test("MP4 to MP3, preserves an existing destination", async (t) => {
  const { dir, input } = await fixture(t);
  const old = path.join(dir, "Cebu & Bay.mp3");
  await fs.writeFile(old, "original");
  const events = [];
  const out = await encode(
    input,
    dir,
    mp3("Balanced"),
    new AbortController().signal,
    (event) => events.push(event),
  );
  assert.deepEqual(events[0], { status: "encoding", seconds: 0 });
  assert.ok(events.some((e) => e.status === "encoding" && e.seconds > 0));
  assert.deepEqual(events.slice(-2), [
    { status: "verifying" },
    { status: "saving" },
  ]);
  assert.equal(path.basename(out), "Cebu & Bay (1).mp3");
  assert.equal(await fs.readFile(old, "utf8"), "original");
  const pcm = execFileSync(ff, [
    "-v",
    "error",
    "-i",
    out,
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "s16le",
    "pipe:1",
  ]);
  assert.ok(Math.abs(pcm.length - 32000) < 1000 && pcm.some((x) => x !== 0));
});
test("silent video fails cleanly", async (t) => {
  const { dir, input } = await fixture(t, true);
  await assert.rejects(
    encode(input, dir, mp3("High quality"), new AbortController().signal),
    /No audio track/,
  );
  assert.deepEqual(await fs.readdir(dir), [path.basename(input)]);
});
test("cancel during encoding cleans up", async (t) => {
  const { dir, input } = await fixture(t);
  const c = new AbortController();
  await assert.rejects(
    encode(input, dir, mp3("Smaller file"), c.signal, () =>
      setImmediate(() => c.abort()),
    ),
    /abort/i,
  );
  assert.deepEqual(await fs.readdir(dir), [path.basename(input)]);
});
test("cancellation at verification prevents saving and cleans up", async (t) => {
  const { dir, input } = await fixture(t);
  const c = new AbortController();
  await assert.rejects(
    encode(input, dir, mp3("Balanced"), c.signal, ({ status }) => {
      if (status === "verifying") c.abort();
    }),
    /abort/i,
  );
  assert.deepEqual(await fs.readdir(dir), [path.basename(input)]);
});
