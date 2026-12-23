const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  kind,
  size,
  time,
  defaultFormats,
  exportDetails,
  videoFormats,
  imageFormats,
} = require("../src/media.ts");
test("video settings keep valid preferences and recover from invalid data", () => {
  assert.equal(defaultFormats("{").Video, "MP3");
  assert.deepEqual(defaultFormats('{"Video":"MOV","Audio":"WEBM"}'), {
    Video: "MOV",
    Audio: "MP3",
    Image: "WEBP",
  });
  for (const format of videoFormats) {
    const settings = { format, quality: "Balanced", resolution: "Original" };
    assert.ok(exportDetails("Video", settings));
    assert.equal(exportDetails("Audio", settings), undefined);
  }
});
test("only supported formats enter a batch for their matching media kind", () => {
  const settings = { quality: "High quality", resolution: "Original" };
  for (const format of imageFormats) {
    assert.ok(exportDetails("Image", { ...settings, format }));
    assert.equal(exportDetails("Video", { ...settings, format }), undefined);
  }
  for (const format of ["FLAC", "WAV", "AAC", "OGG"])
    assert.equal(exportDetails("Audio", { ...settings, format }), undefined);
});
test("identifies mixed case media", () => {
  assert.equal(kind("Cebu.V2.MOV"), "Video");
  assert.equal(kind("Track.FLAC"), "Audio");
  assert.equal(kind("sea.jpeg"), "Image");
});
test("rejects unknown extensions and misleading names", () => {
  for (const n of ["MP4", "file.png.exe", "work.pdf", ""])
    assert.equal(kind(n), undefined);
});
test("sizes and durations", () => {
  assert.equal(size(0), "0 B");
  assert.equal(size(1048576), "1.0 MB");
  assert.equal(time(61.8), "1:01");
  assert.equal(time(Infinity), "");
});
