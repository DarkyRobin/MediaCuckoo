const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const ff = require("ffmpeg-static");
const { encode } = require("../desktop/encode.cjs");
const { exportPlan } = require("../desktop/formats.cjs");

async function fixture(t, args, name = "Cebu & Bay.mp4") {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "video test "));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const input = path.join(dir, name);
  execFileSync(ff, ["-v", "error", "-f", "lavfi", "-i", ...args, input]);
  return { dir, input };
}

function options(format, resolution = "Original", quality = "Balanced") {
  return { format, resolution, quality };
}

// Decode the result with the bundled FFmpeg. Inspect only the input section
// of its log so the null output's stream descriptions cannot match by mistake.
function inspect(file) {
  const result = spawnSync(
    ff,
    [
      "-hide_banner",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:V:0",
      "-map",
      "0:a:0?",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stderr.split("Stream mapping:")[0];
}

test("all video formats retain sound, preserve the source and avoid upscaling", async (t) => {
  const { dir, input } = await fixture(t, [
    "testsrc2=size=160x90:rate=8:duration=1",
    "-f",
    "lavfi",
    "-i",
    "sine=duration=1",
    "-c:v",
    "mpeg4",
    "-c:a",
    "aac",
  ]);
  const original = await fs.readFile(input);
  for (const format of ["MP4", "MKV", "MOV", "WEBM"]) {
    const events = [];
    const file = await encode(
      input,
      dir,
      options(format, "1920 × 1080"),
      new AbortController().signal,
      (event) => events.push(event.status),
    );
    const name =
      format === "MP4"
        ? "Cebu & Bay (1).mp4"
        : "Cebu & Bay." + format.toLowerCase();
    assert.equal(path.basename(file), name);
    assert.deepEqual([...new Set(events)], ["encoding", "verifying", "saving"]);
    const info = inspect(file);
    assert.match(info, format === "WEBM" ? /Video: vp9/ : /Video: h264/);
    assert.match(info, format === "WEBM" ? /Audio: opus/ : /Audio: aac/);
    assert.match(info, /yuv420p.*160x90/);
    assert.match(info, /Duration: 00:00:01\./);
  }
  assert.deepEqual(await fs.readFile(input), original);
  assert.equal((await fs.readdir(dir)).length, 5);
});

test("silent landscape and portrait sources fit inside the selected limit", async (t) => {
  for (const [source, target] of [
    ["960x720", "640x480"],
    ["720x960", "480x640"],
  ]) {
    const { dir, input } = await fixture(t, [
      "color=size=" + source + ":rate=4:duration=1",
    ]);
    const out = await encode(
      input,
      dir,
      options("MP4", "854 × 480", "High quality"),
      new AbortController().signal,
    );
    const info = inspect(out);
    assert.ok(info.includes(target), info);
    assert.doesNotMatch(info, /Audio:/);
  }
});

test("odd source dimensions can be converted at Original size", async (t) => {
  const { dir, input } = await fixture(
    t,
    ["testsrc=size=321x241:rate=3:duration=1", "-c:v", "ffv1"],
    "odd.mkv",
  );
  const out = await encode(
    input,
    dir,
    options("MOV", "Original", "Smaller file"),
    new AbortController().signal,
  );
  assert.match(inspect(out), /yuv420p.*320x240/);
});

test("rejects audio-only video containers without leaving output", async (t) => {
  const { dir, input } = await fixture(t, ["sine=duration=1", "-c:a", "aac"]);
  await assert.rejects(
    encode(input, dir, options("MKV"), new AbortController().signal),
    /No video track/,
  );
  assert.deepEqual(await fs.readdir(dir), [path.basename(input)]);
});

test("cancelling video during encoding or verification removes temporary files", async (t) => {
  const { dir, input } = await fixture(t, ["testsrc2=size=160x90:duration=1"]);
  for (const stage of ["encoding", "verifying"]) {
    const c = new AbortController();
    await assert.rejects(
      encode(input, dir, options("WEBM"), c.signal, ({ status }) => {
        if (status === stage) setImmediate(() => c.abort());
      }),
      /abort/i,
    );
    assert.deepEqual(await fs.readdir(dir), [path.basename(input)]);
  }
});

test("only supported video requests reach FFmpeg", () => {
  for (const invalid of [
    null,
    options("AVI"),
    options("../MP4"),
    options("MP4", "-vf"),
    options("MP4", "Original", "constructor"),
    options("WEBM", "__proto__"),
  ])
    assert.throws(() => exportPlan("movie.mp4", invalid), /Unsupported/);
  for (const name of ["image.jpg", "sound.mp3", "movie.mp4.exe"])
    assert.throws(() => exportPlan(name, options("MP4")), /Unsupported/);
  for (const format of ["MP4", "WEBM"]) {
    const values = ["High quality", "Balanced", "Smaller file"].map(
      (quality) => {
        const { codecs } = exportPlan(
          "movie.MOV",
          options(format, "Original", quality),
        );
        return Number(codecs[codecs.indexOf("-crf") + 1]);
      },
    );
    assert.ok(values[0] < values[1] && values[1] < values[2]);
  }
});
