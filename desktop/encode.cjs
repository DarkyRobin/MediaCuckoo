const { createInterface } = require("node:readline");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { COPYFILE_EXCL } = require("node:fs").constants;
const { exportPlan } = require("./formats.cjs");
const {
  prepare,
  compressionSettings,
  tooSmall,
  maxAttempts,
} = require("./operations.cjs");
const { convertImage } = require("./image.cjs");

function run(args, signal, video, report = () => {}) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(
      require("./tools.cjs").ffmpeg,
      [
        "-hide_banner",
        "-nostdin",
        "-v",
        "level+info",
        "-xerror",
        "-abort_on",
        "empty_output_stream",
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
      seconds,
      duration,
      hasOutput = false;
    child.stdout.on("data", (chunk) => {
      const lines = (buffer + chunk).split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        if (video && line.startsWith("frame=") && Number(line.slice(6)) > 0)
          hasOutput = true;
        if (line.startsWith("out_time_us=")) {
          const us = Number(line.slice(12));
          if (us > 0) {
            if (!video) hasOutput = true;
            seconds = us / 1e6;
          }
        }
        if (line.startsWith("speed=") && seconds !== undefined) {
          const speed = parseFloat(line.slice(6));
          report(
            seconds,
            duration,
            Number.isFinite(speed) && speed > 0 ? speed : undefined,
          );
        }
      }
    });
    createInterface({ input: child.stderr }).on("line", (line) => {
      const match = line.match(/^\[info\]\s+Duration: (\d+):(\d+):([\d.]+)/);
      if (match && !duration)
        duration =
          Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      if (/\[(error|fatal|panic)\]/.test(line))
        error = (error + line + "\n").slice(-1800);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      signal.removeEventListener("abort", kill);
      if (signal.aborted) return reject(signal.reason);
      if (code !== 0 || !hasOutput) {
        const track = video ? "video" : "audio";
        const message = /matches no streams|does not contain any stream/i.test(
          error,
        )
          ? `No ${track} track found.`
          : error.trim() || `No playable ${track} was produced.`;
        return reject(Error(message));
      }
      resolve();
    });
  });
}
async function encode(
  input,
  folder,
  options,
  signal,
  notify = () => {},
  extra = [],
) {
  signal.throwIfAborted();
  if (
    typeof input !== "string" ||
    typeof folder !== "string" ||
    !path.isAbsolute(input) ||
    !path.isAbsolute(folder)
  )
    throw Error("Choose a local file and destination.");
  const basePlan = exportPlan(input, options);
  if (!(await fs.stat(input)).isFile())
    throw Error("Choose a regular media file.");
  const plan = await prepare(input, options, extra, basePlan, signal);
  const { extension, image, streams, codecs, target } = plan;
  const dir = await fs.mkdtemp(path.join(folder, ".mediacuckoo-"));
  const temp = path.join(dir, "export." + extension);
  try {
    let source = input;
    if (image) {
      notify({ status: target ? "compressing" : "converting" });
      if (image.bmp) {
        // The bundled Sharp build does not have a BMP loader.
        source = path.join(dir, "decoded.png");
        await run(
          [
            "-f",
            "image2",
            "-pattern_type",
            "none",
            "-c:v",
            "bmp",
            "-i",
            input,
            "-frames:v",
            "1",
            "-update",
            "1",
            "-n",
            source,
          ],
          signal,
          true,
        );
      }
    }
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      if (target) {
        compressionSettings(plan, attempt);
        notify({ status: "compressing", attempt: attempt + 1 });
      }
      if (image) {
        await convertImage(source, temp, image, signal, notify);
      } else {
        const video = extension !== "mp3";
        notify({ status: "encoding", seconds: 0 });
        await run(
          [
            ...plan.inputs,
            ...plan.maps,
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            ...codecs,
            "-n",
            temp,
          ],
          signal,
          video,
          (seconds, duration, speed) =>
            notify({
              status: "encoding",
              seconds,
              duration: plan.duration ?? duration,
              speed,
            }),
        );
      }
      if (!target || (await fs.stat(temp)).size <= target) break;
      if (attempt + 1 >= maxAttempts) throw Error(tooSmall);
      await fs.unlink(temp);
    }
    if (!image) {
      notify({ status: "verifying" });
      await run(
        ["-i", temp, ...streams, "-f", "null", "-"],
        signal,
        extension !== "mp3",
      );
    }
    signal.throwIfAborted();
    notify({ status: "saving" });
    const base = path.parse(input).name + plan.suffix;
    for (let i = 0; i < 1000; i++) {
      signal.throwIfAborted();
      const target = path.join(
        folder,
        base + (i ? " (" + i + ")" : "") + "." + extension,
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
