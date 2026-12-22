const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { COPYFILE_EXCL } = require("node:fs").constants;
const rates = new Map([
  ["High quality", "320k"],
  ["Balanced", "192k"],
  ["Smaller file", "128k"],
]);

function run(args, signal, report) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(
      require("ffmpeg-static"),
      [
        "-hide_banner",
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-progress",
        "pipe:1",
        "-nostats",
        "-protocol_whitelist",
        "file",
        ...args,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    const kill = () => child.kill("SIGKILL");
    signal.addEventListener("abort", kill, { once: true });
    let error = "",
      buffer = "",
      hasAudio = false;
    child.stdout.on("data", (chunk) => {
      const lines = (buffer + chunk).split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines)
        if (line.startsWith("out_time_us=")) {
          const us = Number(line.slice(12));
          if (us > 0) {
            hasAudio = true;
            report(Math.floor(us / 1e6));
          }
        }
    });
    child.stderr.on("data", (chunk) => {
      error = (error + chunk).slice(-1800);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      signal.removeEventListener("abort", kill);
      if (signal.aborted) return reject(signal.reason);
      if (code !== 0 || !hasAudio)
        return reject(
          Error(
            /matches no streams|does not contain any stream/i.test(error)
              ? "No audio track found."
              : error.trim() || "No playable audio was produced.",
          ),
        );
      resolve();
    });
  });
}
async function encode(input, folder, quality, signal, notify = () => {}) {
  signal.throwIfAborted();
  if (
    !rates.has(quality) ||
    !path.isAbsolute(input) ||
    !path.isAbsolute(folder) ||
    !/\.(mp4|mov|m4v|webm|mkv|flv|ts|avi|wmv|mpe?g|wav|mp3|aac|flac|m4a|ogg|opus|wma)$/i.test(
      input,
    )
  )
    throw Error("Unsupported file or quality.");
  if (!(await fs.stat(input)).isFile())
    throw Error("Choose a regular media file.");
  const dir = await fs.mkdtemp(path.join(folder, ".mediacuckoo-"));
  const temp = path.join(dir, "audio.mp3");
  try {
    notify("Encoding…");
    await run(
      [
        "-i",
        input,
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-vn",
        "-ac",
        "2",
        "-ar",
        "44100",
        "-c:a",
        "libmp3lame",
        "-b:a",
        rates.get(quality),
        "-n",
        temp,
      ],
      signal,
      (s) => notify("Encoded " + s + " s"),
    );
    notify("Checking MP3…");
    await run(
      ["-f", "mp3", "-i", temp, "-map", "0:a:0", "-f", "null", "-"],
      signal,
      () => {},
    );
    const base = path.parse(input).name;
    for (let i = 0; i < 1000; i++) {
      signal.throwIfAborted();
      const target = path.join(
        folder,
        base + (i ? " (" + i + ")" : "") + ".mp3",
      );
      try {
        await fs.copyFile(temp, target, COPYFILE_EXCL);
        return target;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
    throw Error("Choose another folder. Too many files share this name.");
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
module.exports = { encode };
