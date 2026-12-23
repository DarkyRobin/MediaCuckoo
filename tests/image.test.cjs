const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const sharp = require("sharp");
const { encode } = require("../desktop/encode.cjs");
const { exportPlan } = require("../desktop/formats.cjs");

const options = (format, resolution = "Original", quality = "Balanced") => ({
  format,
  resolution,
  quality,
});
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo images "));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test("all four image outputs decode, preserve alpha or flatten to white, and protect originals", async (t) => {
  const dir = await fixture(t);
  const input = path.join(dir, "透明 & Bay.png");
  await sharp({
    create: { width: 33, height: 19, channels: 4, background: "#ff000000" },
  })
    .png()
    .toFile(input);
  const original = await fs.readFile(input);
  for (const [format, codec] of Object.entries({
    WEBP: "webp",
    PNG: "png",
    JPG: "jpeg",
    AVIF: "heif",
  })) {
    const events = [];
    const file = await encode(
      input,
      dir,
      options(format, "1920 × 1080"),
      new AbortController().signal,
      (e) => events.push(e.status),
    );
    assert.deepEqual(events, ["converting", "verifying", "saving"]);
    assert.equal(path.extname(file), "." + format.toLowerCase());
    if (format === "PNG")
      assert.equal(path.basename(file), "透明 & Bay (1).png");
    // Decode a buffer so libvips' cache cannot keep the fixture open on Windows.
    const buffer = await fs.readFile(file);
    const meta = await sharp(buffer).metadata();
    assert.equal(meta.format, codec);
    if (format === "AVIF") assert.equal(meta.compression, "av1");
    assert.deepEqual([meta.width, meta.height], [33, 19]);
    const data = await sharp(buffer).raw().toBuffer();
    if (format === "JPG") {
      assert.equal(meta.hasAlpha, false);
      assert.ok(data.every((n) => n >= 250));
    } else {
      assert.ok(meta.hasAlpha);
      assert.equal(data[3], 0);
    }
  }
  assert.deepEqual(await fs.readFile(input), original);
  assert.equal((await fs.readdir(dir)).length, 5);
});

test("image limits follow EXIF orientation and preserve aspect ratio", async (t) => {
  const dir = await fixture(t);
  const input = path.join(dir, "portrait.jpg");
  await sharp({
    create: { width: 960, height: 720, channels: 3, background: "red" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toFile(input);
  const out = await encode(
    input,
    dir,
    options("PNG", "854 × 480"),
    new AbortController().signal,
  );
  const meta = await sharp(await fs.readFile(out)).metadata();
  assert.deepEqual(
    [meta.width, meta.height, meta.orientation],
    [480, 640, undefined],
  );
});

test("BMP decoding and image quality presets", async (t) => {
  const dir = await fixture(t);
  const input = path.join(dir, "sample.bmp");
  execFileSync(require("ffmpeg-static"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=s=32x16",
    "-frames:v",
    "1",
    "-update",
    "1",
    input,
  ]);
  const out = await encode(
    input,
    dir,
    options("WEBP"),
    new AbortController().signal,
  );
  assert.equal((await sharp(await fs.readFile(out)).metadata()).width, 32);
  const plans = ["High quality", "Balanced", "Smaller file"].map(
    (q) => exportPlan(input, options("JPG", "Original", q)).image,
  );
  assert.ok(
    plans[0].quality > plans[1].quality && plans[1].quality > plans[2].quality,
  );
  assert.throws(() => exportPlan("sound.wav", options("PNG")), /image/);
  assert.throws(() => exportPlan("input.png", options("MP4")), /Unsupported/);
});

test("corrupt image and cancellation during verification leave no partial exports", async (t) => {
  const dir = await fixture(t);
  const input = path.join(dir, "input.png");
  await fs.writeFile(input, "invalid");
  await assert.rejects(
    encode(input, dir, options("JPG"), new AbortController().signal),
    /image|corrupt|unsupported/i,
  );
  await sharp({
    create: { width: 400, height: 400, channels: 3, background: "blue" },
  })
    .png()
    .toFile(input);
  const controller = new AbortController();
  await assert.rejects(
    encode(input, dir, options("JPG"), controller.signal, (e) => {
      if (e.status === "verifying") controller.abort();
    }),
    /abort/i,
  );
  assert.deepEqual(await fs.readdir(dir), ["input.png"]);
});
