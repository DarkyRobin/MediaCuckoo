const { test } = require("node:test");
const assert = require("node:assert/strict");
const { plan, outputName } = require("../mobile/src/image.ts");
const options = {
  format: "WEBP",
  quality: "Balanced",
  resolution: "854 × 480",
};
test("mobile sizing fits either orientation and never enlarges smaller photos", () => {
  assert.deepEqual(plan(1200, 1500, options), {
    w: 480,
    h: 600,
    type: "image/webp",
    quality: 0.82,
  });
  assert.equal(plan(1500, 1200, options).w, 600);
  assert.equal(plan(40, 20, options).w, 40);
  assert.equal(plan(3840, 1080, options).w, 854);
});
test("mobile exports reject unsupported types and oversized canvases", () => {
  assert.throws(() => plan(9000, 4000, options), /24 megapixels/);
  assert.throws(
    () => plan(4000, 3100, { ...options, resolution: "Original" }),
    /smaller resolution/,
  );
  assert.throws(
    () => plan(40, 20, { ...options, format: "MP3" }),
    /Unsupported/,
  );
  assert.throws(
    () => plan(40, 20, { ...options, quality: "missing" }),
    /Unsupported/,
  );
});
test("mobile output names are short and use a distinct suffix", () => {
  assert.equal(outputName("sunset.png", "PNG"), "sunset-converted.png");
  assert.equal(outputName("..//a.jpg", "WEBP"), "__a-converted.webp");
  assert.equal(outputName(".jpg", "JPG"), "image-converted.jpg");
  assert.ok(
    Buffer.byteLength(outputName("😁".repeat(100) + ".jpg", "WEBP")) < 255,
  );
});
const {
  mediaKind,
  bitrate,
  audioPlan,
  maxAudioBytes,
} = require("../mobile/src/audio.ts");
test("mobile audio recognizes local tracks and videos and names the result", () => {
  const kind = (name, type = "") => mediaKind({ name, type });
  assert.equal(kind("track.M4A"), "Audio");
  assert.equal(kind("track.webm", "audio/webm"), "Audio");
  assert.equal(kind("video.MP4"), "Video");
  assert.equal(kind("video.mkv"), "Video");
  assert.equal(kind("playlist.m3u8"), undefined);
  assert.equal(kind("unrelated.png"), undefined);
  assert.equal(outputName("movie.mp4", "MP3"), "movie-converted.mp3");
  assert.equal(outputName(".wav", "WAV"), "audio-converted.wav");
});
test("mobile bitrate presets and size checks apply before audio encoding", () => {
  const limit = maxAudioBytes;
  assert.deepEqual(
    ["Smaller file", "Balanced", "High quality"].map(bitrate),
    [128, 192, 320],
  );
  assert.equal(audioPlan("MP3", "Balanced", 1000, limit).bits, 192000);
  assert.equal(audioPlan("WAV", "Balanced", 60, limit).bits, 1411200);
  assert.throws(() => audioPlan("WAV", "Balanced", 300, limit), /48 MB/);
  assert.throws(() => audioPlan("MP3", "High quality", 1300, limit), /48 MB/);
  assert.throws(
    () => audioPlan("MP3", "Balanced", 120, 1024),
    /clear previous/,
  );
  assert.throws(
    () => audioPlan("MP3", "Balanced", Infinity, limit),
    /No readable/,
  );
  assert.throws(() => audioPlan("MP3", "invalid", 5, limit), /quality/);
  assert.throws(() => audioPlan("AAC", "Balanced", 10, limit), /MP3 or WAV/);
});
const {
  dimensions,
  budget,
  timeRange,
} = require("../mobile/src/processing.ts");
const { directLink, readMedia } = require("../mobile/src/download.ts");
test("video limits preserve orientation, avoid enlargement and validate crop", () => {
  const { width, height } = dimensions(1080, 1920, "1280 × 720");
  assert.deepEqual([width, height], [720, 1280]);
  assert.equal(dimensions(321, 241, "1280 × 720").width, 320);
  assert.equal(
    dimensions(160, 90, "Original", { top: 4, bottom: 4, left: 4, right: 4 })
      .height,
    82,
  );
  assert.throws(
    () =>
      dimensions(160, 90, "Original", {
        top: 49,
        bottom: 48,
        left: 0,
        right: 0,
      }),
    /Crop/,
  );
  assert.throws(() => dimensions(8000, 8000, "Original"), /4K/);
});
test("trim times respect track offsets and compression reserves space for sound", () => {
  assert.deepEqual(timeRange(0.1, 5.1, { mode: "edit", start: 1, end: 3 }), {
    start: 1.1,
    end: 3.1,
    duration: 2,
  });
  assert.throws(
    () => timeRange(0, 4, { mode: "edit", start: 2, end: 5 }),
    /clip/,
  );
  assert.throws(
    () => timeRange(0, 1, { mode: "edit", start: 1, end: null }),
    /clip/,
  );
  assert.equal(budget(500000, 5, false) - budget(500000, 5, true), 96000);
  assert.throws(() => budget(200, 1, true), /small/);
});
test("downloader accepts direct HTTPS without credentials or fragments", () => {
  assert.equal(
    directLink("https://example.com/movie.mp4#x"),
    "https://example.com/movie.mp4",
  );
  for (const bad of [
    "file:///tmp/a",
    "http://example.com",
    "https://user:pw@example.com",
    "https://127.0.0.1/x",
    "https://localhost",
    "https://[::1]/x",
    "https://example.com:8000",
    "invalid",
  ])
    assert.throws(() => directLink(bad));
});
test("streamed downloads reject oversized, incomplete and non-media responses", async () => {
  const body = (mime, length) =>
    new Response(new Uint8Array(5), {
      headers: {
        "Content-Type": mime,
        ...(length ? { "Content-Length": String(length) } : {}),
      },
    });
  const read = (r, limit = 10) => readMedia(r, limit, () => {});
  await assert.rejects(read(body("text/html")), /direct/);
  await assert.rejects(read(body("video/mp4", 20)), /exceeds/);
  await assert.rejects(read(body("video/webm"), 4), /exceeds/);
  await assert.rejects(read(body("video/mp4", 6)), /Incomplete/);
  assert.equal((await read(body("image/jpeg", 5))).format, "JPG");
});
const {
  siteFor,
  parseLinks,
  sharedLinks,
} = require("../mobile/src/download.ts");
test("Android recognizes website shares, batches and direct links without matching lookalikes", () => {
  for (const url of [
    "https://m.youtube.com/watch?v=abc",
    "https://youtu.be/abc?t=10",
    "https://www.youtube.com/shorts/abc",
  ])
    assert.equal(siteFor(parseLinks(url)[0]), "YouTube");
  for (const url of [
    "https://www.dailymotion.com/video/x12",
    "https://dai.ly/x12",
  ])
    assert.equal(siteFor(parseLinks(url)[0]), "Dailymotion");
  assert.equal(siteFor("https://youtube.com.example.org/video"), undefined);
  assert.equal(siteFor("https://notyoutube.com/"), undefined);
  assert.equal(siteFor("https://archive.org/download/foo/clip.MP4?x=1"), undefined);
  assert.equal(siteFor("https://i.redd.it/example.png"), undefined);
  assert.equal(siteFor("https://archive.org/details/foo"), "Internet Archive");
  const shared = sharedLinks(
    "Check out https://youtu.be/abc and https://dai.ly/x12.",
  );
  assert.equal(parseLinks(shared + "\n" + shared).length, 2);
  assert.throws(
    () => parseLinks("https://youtube.com/playlist?list=foo"),
    /single/,
  );
  assert.throws(
    () => parseLinks("https://www.dailymotion.com/explore"),
    /video/,
  );
  assert.throws(
    () => parseLinks("https://youtu.be/abc\n".repeat(9)),
    /8 links/,
  );
  assert.throws(
    () => parseLinks("https://x:pw@youtube.com/watch?v=abc"),
    /credentials/,
  );
});
