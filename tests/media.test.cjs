const { test } = require("node:test");
const assert = require("node:assert/strict");
const { kind, size, time } = require("../src/media.ts");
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
