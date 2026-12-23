const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const fs = require("node:fs/promises");
const path = require("node:path");
const { inputs, resolutions, maxClips } = require("../shared/formats.json");

function mediaType(input) {
  if (typeof input !== "string" || !path.isAbsolute(input))
    throw Error("Choose a local file.");
  const ext = path.extname(input).slice(1).toLowerCase();
  return Object.keys(inputs).find((type) =>
    inputs[type].split(" ").includes(ext),
  );
}

// Read stream headers without depending on a separate ffprobe installation.
// Every input is local and every option comes from validated numeric settings.
function inspect(input, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(
      require("./tools.cjs").ffmpeg,
      [
        "-nostdin",
        "-hide_banner",
        "-protocol_whitelist",
        "file",
        "-i",
        input,
        "-map",
        "0:V:0?",
        "-map",
        "0:a:0?",
        "-t",
        "0",
        "-c",
        "copy",
        "-f",
        "null",
        "-",
      ],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
    );
    const stop = () => child.kill("SIGKILL");
    signal.addEventListener("abort", stop, { once: true });
    let duration = 0,
      audio = false,
      video = false,
      output = false;
    createInterface({ input: child.stderr }).on("line", (line) => {
      const match = line.match(/^\s*Duration: (\d+):(\d+):([\d.]+)/);
      if (match)
        duration =
          Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      if (line.startsWith("Output #")) output = true;
      if (output && /^\s*Stream #0:\d+/.test(line)) {
        if (line.includes("Audio:")) audio = true;
        if (line.includes("Video:")) video = true;
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(signal.reason);
      if (code !== 0 || !duration || !(audio || video))
        return reject(
          Error(
            "Cannot read media tracks or duration for " + path.basename(input),
          ),
        );
      resolve({ duration, audio, video });
    });
  });
}

function validateCrop(crop) {
  if (!crop || typeof crop !== "object") throw Error("Invalid crop.");
  const { left, top, right, bottom } = crop;
  if (
    ![left, top, right, bottom].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 90,
    ) ||
    left + right > 90 ||
    top + bottom > 90 ||
    left + right + top + bottom === 0
  )
    throw Error("Choose a crop that retains at least 10% of each dimension.");
  return { left, top, right, bottom };
}

function editPlan(plan, task, meta, type) {
  const { start, end, crop } = task;
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    (end !== null && (!Number.isFinite(end) || end <= start)) ||
    (!start && end === null && !crop)
  )
    throw Error("Set a valid trim range or crop.");
  if (type === "Image") {
    if (start !== 0 || end !== null) throw Error("Images cannot be trimmed.");
    plan.image.crop = validateCrop(crop);
    return;
  }
  if (start >= meta.duration || (end !== null && end > meta.duration + 0.05))
    throw Error("The selected range extends past the end of the clip.");
  plan.duration = (end ?? meta.duration) - start;
  if (start) plan.inputs.unshift("-ss", String(start));
  if (end !== null) plan.maps.push("-t", String(plan.duration));
  if (crop) {
    if (type !== "Video") throw Error("Audio cannot be cropped.");
    const { left, top, right, bottom } = validateCrop(crop);
    const width = 100 - left - right;
    const height = 100 - top - bottom;
    const filter = `crop=trunc(iw*${width}/200)*2:trunc(ih*${height}/200)*2:iw*${left}/100:ih*${top}/100`;
    const scale = plan.codecs.indexOf("-vf") + 1;
    plan.codecs[scale] = filter + "," + plan.codecs[scale];
  }
}

function mergePlan(plan, files, metadata, type, resolution) {
  const video = type === "Video";
  const sound = metadata.some((m) => m.audio);
  const canvas = resolutions[resolution];
  if (video && !canvas)
    throw Error("Choose an output canvas for the merged video.");
  const filters = [],
    segments = [];
  plan.inputs = [];
  metadata.forEach(({ duration, audio }, i) => {
    if (i) plan.inputs.push("-protocol_whitelist", "file");
    plan.inputs.push("-i", files[i]);
    if (video) {
      const [width, height] = canvas;
      filters.push(
        [
          `[${i}:V:0]setpts=PTS-STARTPTS`,
          `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
          `setsar=1,fps=30,format=yuv420p[v${i}]`,
        ].join(","),
      );
      segments.push(`[v${i}]`);
    }
    if (sound) {
      const stream = audio
        ? `[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS`
        : "anullsrc=r=48000:cl=stereo";
      const align = video ? `,apad,atrim=duration=${duration}` : "";
      filters.push(`${stream}${align}[a${i}]`);
      segments.push(`[a${i}]`);
    }
  });
  const concat = `concat=n=${files.length}:v=${Number(video)}:a=${Number(sound)}`;
  filters.push(
    segments.join("") +
      concat +
      (video ? "[vout]" : "") +
      (sound ? "[aout]" : ""),
  );
  plan.maps = [
    "-filter_complex",
    filters.join(";"),
    ...(video ? ["-map", "[vout]"] : []),
    ...(sound ? ["-map", "[aout]"] : []),
  ];
  // The complex graph already scales each clip.
  if (video) plan.codecs.splice(plan.codecs.indexOf("-vf"), 2);
  plan.duration = metadata.reduce((n, m) => n + m.duration, 0);
}

async function prepare(input, options, extra, base, signal) {
  const plan = {
    ...base,
    inputs: ["-i", input],
    maps: [...(base.streams || [])],
    suffix: "",
  };
  const { task, format, resolution } = options;
  if (!Array.isArray(extra)) throw Error("Invalid clip list.");
  if (task === undefined && !extra.length) return plan;
  const type = mediaType(input);
  if (
    !type ||
    !task ||
    !["compress", "edit", "merge"].includes(task.mode) ||
    (task.mode !== "merge" && extra.length)
  )
    throw Error("Invalid processing request.");
  if (
    (type === "Video" && format !== "MP4") ||
    (type === "Audio" && format !== "MP3") ||
    (type === "Image" && task.mode === "compress" && format !== "WEBP")
  )
    throw Error("Unsupported output for this operation.");
  if (
    task.mode === "merge" &&
    (type === "Image" || extra.length < 1 || extra.length >= maxClips)
  )
    throw Error("Merge requires 2 to " + maxClips + " audio or video clips.");
  const files = [input, ...extra];
  const metadata = [];
  for (const file of files) {
    signal.throwIfAborted();
    if (mediaType(file) !== type || !(await fs.stat(file)).isFile())
      throw Error("Choose files of the same media type.");
    if (type !== "Image") {
      const info = await inspect(file, signal);
      if (type === "Video" ? !info.video : !info.audio)
        throw Error(
          "Missing " + type.toLowerCase() + " track in " + path.basename(file),
        );
      metadata.push(info);
    }
  }
  if (task.mode === "merge") {
    plan.suffix = " - merged";
    mergePlan(plan, files, metadata, type, resolution);
  } else if (task.mode === "edit") {
    plan.suffix = " - edited";
    editPlan(plan, task, metadata[0], type);
  } else {
    const { target } = task;
    if (
      !Number.isSafeInteger(target) ||
      target < 1 ||
      target >= (await fs.stat(input)).size
    )
      throw Error(
        "The compression target must be smaller than the original file.",
      );
    plan.suffix = " - compressed";
    plan.target = target;
    if (!plan.image) {
      plan.duration = metadata[0].duration;
      plan.sound = metadata[0].audio;
    }
  }
  return plan;
}

const budgets = [0.95, 0.8, 0.6, 0.4, 0.25];
const imageQualities = [88, 68, 45, 22, 5];
const tooSmall =
  "Could not fit this file within the target. Increase the limit or reduce the resolution.";
function compressionSettings(plan, attempt) {
  if (plan.image) {
    plan.image.quality = imageQualities[attempt];
    return;
  }
  // Reserve space for the container. If the encoder overshoots, retry with
  // successively smaller budgets and check the actual file before publishing.
  const kbps = Math.floor(
    ((plan.target * 8) / 1000 / plan.duration) * budgets[attempt],
  );
  const audioIndex = plan.codecs.indexOf("-b:a") + 1;
  if (plan.extension === "mp3") {
    const rate = [
      320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32,
    ].find((rate) => rate <= kbps);
    if (!rate) throw Error(tooSmall);
    plan.codecs[audioIndex] = rate + "k";
  } else {
    const audio = plan.sound
      ? Math.min(128, Math.max(32, Math.floor(kbps / 6)))
      : 0;
    if (kbps - audio < 40) throw Error(tooSmall);
    if (audio) plan.codecs[audioIndex] = audio + "k";
    const index = plan.codecs.indexOf("-crf");
    if (index >= 0) plan.codecs.splice(index, 2, "-b:v", "0");
    plan.codecs[plan.codecs.indexOf("-b:v") + 1] =
      Math.min(50000, kbps - audio) + "k";
  }
}
module.exports = {
  prepare,
  compressionSettings,
  tooSmall,
  maxAttempts: budgets.length,
};
