const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { exportPlan } = require("./formats.cjs");
const { encode } = require("./encode.cjs");
const { resolutions } = require("../shared/formats.json");

// Resolve an absolute executable before switching to the temporary working
// directory. Never search the chosen destination for programs.
async function findDownloader(env = process.env) {
  const dirs = (env.PATH || "").split(path.delimiter);
  if (env.LOCALAPPDATA)
    dirs.push(
      path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
    );
  const { tools } = require("./tools.cjs");
  if (tools) dirs.push(tools);
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(
      dir,
      process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp",
    );
    try {
      if ((await fs.stat(file)).isFile()) return file;
    } catch {
      // A PATH entry may be missing or inaccessible.
    }
  }
  return null;
}

function downloadURL(value) {
  if (
    typeof value === "string" &&
    /^https?:\/\//i.test(value) &&
    !/[\s\\\x00-\x1f]/.test(value)
  ) {
    const url = URL.parse(value);
    if (url && !url.username && !url.password) return url.href;
  }
  throw Error("Enter an HTTP or HTTPS link without sign-in details.");
}

function safeName(title) {
  const name = (typeof title === "string" ? title : "")
    .replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .replace(/^[. ]+|[. ]+$/g, "");
  if (!name || /^https? /i.test(name)) return "Download";
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(\.|$)/i.test(name)
    ? "_" + name
    : name;
}

function argsFor(url, options) {
  const audio = options.format === "MP3";
  const limit = resolutions[options.resolution];
  return [
    "--ignore-config",
    "--no-plugin-dirs",
    "--no-remote-components",
    "--no-cache-dir",
    "--no-playlist",
    "--playlist-items",
    "1",
    "--match-filters",
    "!is_live",
    "--socket-timeout",
    "20",
    "--retries",
    "2",
    "--fragment-retries",
    "2",
    "--abort-on-unavailable-fragments",
    "--no-overwrites",
    "--continue",
    "--ffmpeg-location",
    require("./tools.cjs").ffmpeg,
    "--format",
    audio ? "ba/b" : "bv*+ba/bv*/b",
    ...(!audio && limit ? ["--format-sort", "res:" + limit[1]] : []),
    "--merge-output-format",
    "mkv",
    "--output",
    "source.%(ext)s",
    "--quiet",
    "--no-warnings",
    "--no-simulate",
    "--newline",
    "--progress",
    "--progress-delta",
    "0.25",
    "--encoding",
    "utf-8",
    "--print",
    "before_dl:MC_TITLE %(title)j",
    "--print",
    "before_dl:MC_EXT %(ext)s",
    "--progress-template",
    "download:MC_BYTES %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s",
    "--",
    url,
  ];
}

function downloadError(stderr) {
  // Keep URLs, query tokens and external program diagnostics out of the UI.
  if (/unsupported url/i.test(stderr))
    return "This site or link is unsupported by yt-dlp.";
  if (/403|401|sign in|private video|login required/i.test(stderr))
    return "Access denied. Choose a publicly accessible media link.";
  if (/404|not found/i.test(stderr)) return "Media not found. Check the link.";
  if (/requested format is not available/i.test(stderr))
    return "The requested audio or video stream is unavailable.";
  if (/timed out|connection|resolve|network/i.test(stderr))
    return "Cannot reach the media server. Check your connection and retry.";
  return "Download failed. Check the link and your yt-dlp installation.";
}

function stopDownloader(child) {
  if (!child.pid || child.exitCode !== null) return;
  // The Windows standalone executable can have its own worker and FFmpeg.
  if (process.platform === "win32") {
    execFile(
      path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
      ["/PID", String(child.pid), "/T", "/F"],
      { windowsHide: true },
      (error) => {
        if (error && child.exitCode === null) child.kill();
      },
    );
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill();
    }
  }
}

function fetchMedia(executable, args, dir, signal, report, transfer) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: dir,
      windowsHide: true,
      detached: process.platform !== "win32",
      env: { ...process.env, TMP: dir, TEMP: dir, TMPDIR: dir },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let title = "Download";
    let errors = "";
    let pausing = false;
    const stop = () => {
      if (!pausing) stopDownloader(child);
    };
    transfer.pause = () => {
      if (signal.aborted || pausing || child.exitCode !== null) return false;
      pausing = true;
      stopDownloader(child);
      return true;
    };
    signal.addEventListener("abort", stop, { once: true });
    function line(text) {
      if (pausing) return;
      if (/^MC_EXT [a-z0-9]{1,10}$/i.test(text) && text !== "MC_EXT NA") {
        report({
          status: "downloading",
          title,
          bytes: 0,
          inputFormat: text.slice(7).toUpperCase(),
        });
      } else if (text.startsWith("MC_TITLE ")) {
        try {
          title = safeName(JSON.parse(text.slice(9)));
        } catch {
          title = "Download";
        }
        report({ status: "downloading", title, bytes: 0 });
      } else if (text.startsWith("MC_BYTES ")) {
        const [, done, size, estimate, speed, eta] = text.split(" ");
        report({
          status: "downloading",
          title,
          speed: Number(speed) || undefined,
          eta: Number.isFinite(Number(eta)) ? Number(eta) : undefined,
          bytes: Number(done) || 0,
          total: Number(size) || Number(estimate) || undefined,
        });
      } else {
        errors = (errors + text + "\n").slice(-3000);
      }
    }
    for (const input of [child.stdout, child.stderr])
      createInterface({ input, crlfDelay: Infinity }).on("line", line);
    child.on("error", () =>
      reject(Error("Cannot start yt-dlp. Check the installation.")),
    );
    child.on("close", (code) => {
      delete transfer.pause;
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(signal.reason);
      if (pausing && code !== 0) return resolve(null);
      if (code !== 0) return reject(Error(downloadError(errors)));
      resolve(title);
    });
  });
}

// Wait only after the worker has exited. Preserve its partial files until
// resume, or let the normal cancellation path clean the whole private folder.
function waitForResume(transfer, signal, report) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      delete transfer.resume;
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    transfer.resume = () => {
      delete transfer.resume;
      signal.removeEventListener("abort", abort);
      resolve();
      return true;
    };
    report({ status: "paused" });
  });
}

async function download(
  value,
  folder,
  options,
  signal,
  report = () => {},
  transfer = {},
) {
  signal.throwIfAborted();
  const url = downloadURL(value);
  if (
    typeof folder !== "string" ||
    !path.isAbsolute(folder) ||
    !["MP4", "MP3"].includes(options?.format)
  )
    throw Error("Choose a destination and MP4 or MP3.");
  // Validate all renderer choices before starting any network request.
  exportPlan("source.mp4", options);
  const executable = await findDownloader();
  if (!executable)
    throw Error("Install yt-dlp and restart MediaCuckoo to download media.");
  const dir = await fs.mkdtemp(path.join(folder, ".mediacuckoo-download-"));
  try {
    let title;
    do {
      report({ status: "resolving" });
      title = await fetchMedia(
        executable,
        argsFor(url, options),
        dir,
        signal,
        report,
        transfer,
      );
      if (title === null) await waitForResume(transfer, signal, report);
    } while (title === null);
    signal.throwIfAborted();
    const files = await fs.readdir(dir, { withFileTypes: true });
    const source = files.find(
      (f) =>
        f.isFile() &&
        /^source\.[a-z0-9]+$/i.test(f.name) &&
        !/\.(part|ytdl)$/i.test(f.name),
    );
    if (!source)
      throw Error(
        "No downloadable file found. Use a single, non-live media link.",
      );
    // Only a regular file from our private directory reaches the local encoder.
    const input = path.join(dir, source.name);
    const named = path.join(dir, title + path.extname(source.name));
    if (input !== named) await fs.rename(input, named);
    return await encode(named, folder, options, signal, report);
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

module.exports = { download, downloadURL, findDownloader, safeName };
