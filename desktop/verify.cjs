// Extra checks for --smoke-test on a packaged installation. Only use generated files.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { ffmpeg, tools } = require("./tools.cjs");
const { findDownloader } = require("./download.cjs");
const { ExportBatch } = require("./batch.cjs");
const { History } = require("./history.cjs");

async function verify() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "MediaCuckoo verify "));
  const history = new History(path.join(dir, "test.sqlite"));
  try {
    const downloader = await findDownloader({});
    assert.equal(downloader, path.join(tools, "yt-dlp.exe"));
    const options = { windowsHide: true, timeout: 30000 };
    const { stdout } = await run(
      downloader,
      ["--ignore-config", "--no-plugin-dirs", "--version"],
      options,
    );
    assert.match(stdout, /^\d{4}\.\d{2}\.\d{2}/);
    const video = path.join(dir, "sample.mp4");
    const image = path.join(dir, "sample.png");
    await run(
      ffmpeg,
      [
        "-v",
        "error",
        "-nostdin",
        "-n",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=160x90:duration=1",
        "-f",
        "lavfi",
        "-i",
        "sine=duration=1",
        "-c:v",
        "libx264",
        "-c:a",
        "aac",
        video,
        "-frames:v",
        "1",
        image,
      ],
      options,
    );
    const jobs = ["MP3", "MKV", "WEBP", "MP3"].map((format) => ({
      input: format === "WEBP" ? image : video,
      options: { format, quality: "Balanced", resolution: "Original" },
    }));
    const results = await new ExportBatch(jobs, dir, () => {}, history).run();
    for (const result of results) {
      assert.equal(result.status, "completed", result.message);
      assert.ok(result.record.size > 0 && !result.record.temporary);
    }
    assert.equal(new Set(results.map((r) => r.output)).size, jobs.length);
    console.log(
      "Packaged FFmpeg, Sharp, History and yt-dlp",
      stdout.trim(),
      "passed",
    );
  } finally {
    history.db?.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
module.exports = { verify };
