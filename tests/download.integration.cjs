const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { serveMedia } = require("./download-fixture.cjs");
const { download } = require("../desktop/download.cjs");
const { ExportBatch } = require("../desktop/batch.cjs");

const options = (format) => ({
  format,
  quality: "Balanced",
  resolution: "Original",
});

test("real yt-dlp downloads through the local encoder and cleans up after failure and cancellation", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "Cuckoo download "));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const server = await serveMedia(dir);
  t.after(() => server.close());
  const url = server.url + "/demo.mp4?token=private";
  const out = path.join(dir, "output");
  await fs.mkdir(out);
  await fs.writeFile(path.join(out, "demo.mp4"), "original");
  const progress = [];
  const batch = new ExportBatch(
    [
      { url, options: options("MP4") },
      {
        url: server.url + "/missing.mp4?secret=value",
        options: options("MP3"),
      },
      { url, options: options("MP3") },
    ],
    out,
    (index, e) => progress.push([index, e]),
  );
  const results = await batch.run();
  assert.deepEqual(
    results.map((r) => r.status),
    ["completed", "failed", "completed"],
    JSON.stringify(results),
  );
  assert.ok(
    progress.some(([, e]) => e.status === "downloading" && e.bytes > 0),
  );
  assert.ok(progress.some(([, e]) => e.status === "verifying"));
  assert.doesNotMatch(JSON.stringify(progress), /secret=value|token=private/);
  assert.equal(
    await fs.readFile(path.join(out, "demo.mp4"), "utf8"),
    "original",
  );
  assert.equal(path.basename(results[0].output), "demo (1).mp4");
  assert.equal(path.basename(results[2].output), "demo.mp3");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(Error("Timeout")), 20000);
  t.after(() => clearTimeout(timer));
  await assert.rejects(
    download(
      server.url + "/slow.mp4",
      out,
      options("MP4"),
      controller.signal,
      (e) => {
        if (e.status === "downloading" && e.bytes > 0) controller.abort();
      },
    ),
    /abort/i,
  );
  const paused = new ExportBatch(
    [{ url: server.url + "/slow.mp4", options: options("MP4") }],
    out,
    (index, event) => {
      if (event.status === "downloading" && event.bytes > 0)
        paused.control(index, "pause");
      if (event.status === "paused") paused.cancel(index);
    },
  );
  const timeout = setTimeout(() => paused.stop(), 20000);
  t.after(() => clearTimeout(timeout));
  const [cancelled] = await paused.run();
  clearTimeout(timeout);
  assert.deepEqual(cancelled, {
    status: "cancelled",
    message: "Download cancelled.",
  });
  assert.deepEqual((await fs.readdir(out)).sort(), [
    "demo (1).mp4",
    "demo.mp3",
    "demo.mp4",
  ]);
});
