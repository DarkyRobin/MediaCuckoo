const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const sharp = require("sharp");
const ff = require("ffmpeg-static");
const { encode } = require("../desktop/encode.cjs");
const { History } = require("../desktop/history.cjs");
const { ExportBatch } = require("../desktop/batch.cjs");
const options = (format, task, resolution = "Original") => ({
  format,
  task,
  resolution,
  quality: "Balanced",
});
const edit = {
  mode: "edit",
  start: 0,
  end: null,
  crop: { left: 25, right: 25, top: 10, bottom: 10 },
};
const merge = { mode: "merge" };
const compress = (target) => ({ mode: "compress", target });
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo edit "));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  function make(name, ...sources) {
    const file = path.join(dir, name);
    execFileSync(ff, [
      "-v",
      "error",
      ...sources.flatMap((src) => ["-f", "lavfi", "-i", src]),
      ...(name.endsWith(".mkv") ? ["-c:v", "ffv1"] : []),
      file,
    ]);
    return file;
  }
  const save = (input, settings, extra = []) =>
    encode(
      input,
      dir,
      settings,
      new AbortController().signal,
      undefined,
      extra,
    );
  return { dir, make, save };
}
function pcm(file) {
  return execFileSync(ff, [
    "-v",
    "error",
    "-i",
    file,
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "s16le",
    "pipe:1",
  ]);
}
function frame(file, seconds = 0) {
  return execFileSync(
    ff,
    [
      "-v",
      "error",
      "-ss",
      String(seconds),
      "-i",
      file,
      "-frames:v",
      "1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { maxBuffer: 4e6 },
  );
}
test("compression verifies byte caps on video, audio and images and records real savings", async (t) => {
  const { dir, make } = await fixture(t);
  const clip = make(
    "source.mkv",
    "testsrc2=size=320x180:rate=15:duration=3",
    "sine=duration=3",
  );
  const audio = make("song.wav", "sine=duration=4");
  const image = make("still.png", "testsrc=size=320x180:rate=1:duration=1");
  const history = new History(":memory:");
  t.after(() => history.db.close());
  const entries = await Promise.all(
    [
      [clip, "MP4"],
      [audio, "MP3"],
      [image, "WEBP"],
    ].map(async ([input, format]) => ({
      input,
      options: options(
        format,
        compress(Math.floor((await fs.stat(input)).size * 0.85)),
      ),
    })),
  );
  const events = [];
  const results = await new ExportBatch(
    entries,
    dir,
    (_, state) => events.push(state.status),
    history,
  ).run();
  for (const result of results) {
    assert.equal(result.status, "completed", result.message);
    const { record } = result;
    assert.ok(
      record.size > 0 &&
        record.size <= record.target &&
        record.target < record.originalSize,
    );
    assert.equal(record.operation, "Compression");
  }
  assert.equal(history.list().records.length, 3);
  assert.ok(events.includes("compressing"));
  assert.ok(pcm(results[0].output).length > 46000);
  assert.ok(pcm(results[1].output).length > 62000);
  assert.equal(
    (await sharp(await fs.readFile(results[2].output)).metadata()).format,
    "webp",
  );
});

test("trim and crop can be combined, numbered and verified without modifying the source", async (t) => {
  const { dir, make, save } = await fixture(t);
  const clip = make(
    "film.mp4",
    "testsrc2=size=320x180:rate=20:duration=3",
    "sine=duration=3",
  );
  const original = await fs.readFile(clip);
  const settings = options("MP4", { ...edit, start: 1, end: 2 });
  const out = await save(clip, settings);
  assert.equal(frame(out).length, 160 * 144 * 3);
  assert.ok(Math.abs(pcm(out).length - 16000) < 1000);
  assert.equal(
    path.basename(await save(clip, settings)),
    "film - edited (1).mp4",
  );
  assert.deepEqual(await fs.readFile(clip), original);
  const image = path.join(dir, "alpha.png");
  await sharp({
    create: { width: 120, height: 100, channels: 4, background: "#ff000080" },
  })
    .png()
    .toFile(image);
  const crop = await sharp(
    await fs.readFile(await save(image, options("PNG", edit))),
  ).metadata();
  assert.deepEqual([crop.width, crop.height, crop.hasAlpha], [60, 80, true]);
});

test("merge fits mixed video sizes in order with silence where audio is missing", async (t) => {
  const { make, save } = await fixture(t);
  const red = make("red.mp4", "color=c=red:size=160x90:duration=1");
  const blue = make(
    "blue.mp4",
    "color=c=blue:size=90x160:duration=1",
    "sine=duration=1",
  );
  const merged = await save(red, options("MP4", merge, "854 × 480"), [blue]);
  const first = frame(merged, 0.4),
    second = frame(merged, 1.4);
  const center = (240 * 854 + 427) * 3;
  assert.equal(first.length, 854 * 480 * 3);
  assert.ok(first[center] > 200 && second[center + 2] > 200 && second[0] < 10);
  const samples = pcm(merged);
  assert.ok(Math.abs(samples.length - 32000) < 1000);
  assert.ok(!samples.subarray(0, 14000).some(Boolean));
  assert.ok(samples.subarray(18000).some(Boolean));
});

test("audio trim, merge, impossible targets, invalid edits and cancellation", async (t) => {
  const { dir, make, save } = await fixture(t);
  const song = make("song.wav", "sine=duration=2");
  const other = make("other.wav", "sine=sample_rate=16000:duration=1");
  const trimmed = await save(
    song,
    options("MP3", { mode: "edit", start: 0.5, end: 1.25 }),
  );
  assert.ok(Math.abs(pcm(trimmed).length - 12000) < 500);
  const out = await save(other, options("MP3", merge), [song]);
  assert.ok(Math.abs(pcm(out).length - 48000) < 500);
  const before = await fs.readdir(dir);
  for (const task of [
    compress(10),
    compress(-1),
    compress(1e12),
    merge,
    { mode: "edit", start: 1, end: 0 },
    { mode: "edit", start: 3, end: null },
    { mode: "edit", start: "-i", end: null },
    edit,
    { mode: "other" },
  ]) {
    await assert.rejects(save(song, options("MP3", task)));
  }
  await assert.rejects(save(song, options("MP3", merge), ["relative.mp3"]));
  const c = new AbortController();
  await assert.rejects(
    encode(song, dir, options("MP3", compress(40000)), c.signal, (e) => {
      if (e.status === "encoding") c.abort();
    }),
    /abort/i,
  );
  assert.deepEqual(await fs.readdir(dir), before);
});
test("workspace settings use per-file targets and keep the job status through verification", () => {
  const {
    newDraft,
    resetEdits,
    tasksFor,
    validate,
  } = require("../src/workspace.ts");
  const { queued, advance, statusOf, countsFor } = require("../src/jobs.ts");
  const draft = newDraft();
  const clip = {
    id: "img",
    file: { name: "image.png", size: 2 * 1024 * 1024 },
    type: "Image",
    ...resetEdits(),
  };
  draft.clips = [clip];
  draft.targetMode = "File size (MB)";
  draft.limit = "1.5";
  assert.equal(validate(draft, clip, true), undefined);
  const [item] = tasksFor(draft, clip, true);
  assert.equal(item.task.target, 1.5 * 1024 * 1024);
  const compressing = advance(queued(item), { status: "verifying" });
  assert.equal(statusOf(compressing), "Compressing");
  assert.ok(validate(draft, clip, false));
  clip.crop.top = 20;
  const [edited] = tasksFor(draft, clip, false);
  assert.equal(edited.task.crop.top, 20);
  const editing = advance(queued(edited), { status: "converting" });
  assert.equal(statusOf(editing), "Editing");
  assert.equal(countsFor([compressing, editing]).badge, 2);
  draft.merge = true;
  assert.ok(validate(draft, clip, false));
});
