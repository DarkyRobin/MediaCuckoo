const { test } = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const { downloadURL, safeName, download } = require("../desktop/download.cjs");

test("download links require HTTP or HTTPS without credentials or embedded commands", () => {
  assert.equal(
    downloadURL("https://Example.com/media?a=1&b=2"),
    "https://example.com/media?a=1&b=2",
  );
  for (const value of [
    "file:///C:/movie.mp4",
    "ftp://example.com/audio",
    "javascript:alert(1)",
    "https://user:pw@example.com/video",
    "--exec",
    "https://x/\n--exec",
    "https://example.com/a b",
    "https://",
    123,
    null,
  ])
    assert.throws(() => downloadURL(value), /HTTP/);
});

test("remote titles become short Windows-safe basenames", () => {
  assert.equal(safeName("Cebu & Bay 🎵"), "Cebu & Bay 🎵");
  assert.equal(safeName("../..\\COM1.test"), "_COM1.test");
  assert.equal(safeName(" ... "), "Download");
  assert.equal(
    safeName("https://example.com/secret?token=private"),
    "Download",
  );
  assert.equal(safeName("NUL."), "_NUL");
  assert.doesNotMatch(safeName("a:b|c?d<e>f*g"), /[<>:"/\\|?*]/);
  assert.ok(safeName("x".repeat(500)).length <= 100);
});

test("invalid downloader settings fail before contacting the source", async () => {
  const options = {
    format: "MP4",
    quality: "Balanced",
    resolution: "Original",
  };
  for (const patch of [
    { format: "WEBP" },
    { format: "MKV" },
    { quality: "--exec" },
    { resolution: "../other" },
  ]) {
    await assert.rejects(
      download(
        "https://example.invalid/file",
        os.tmpdir(),
        { ...options, ...patch },
        new AbortController().signal,
      ),
      /destination|Unsupported/,
    );
  }
});
