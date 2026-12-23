const path = require("node:path");
const {
  inputs,
  videoFormats,
  imageFormats,
  qualities,
  resolutions,
} = require("../shared/formats.json");

function videoScale(limit) {
  // Fit the long and short edges independently. FFmpeg preserves display
  // aspect ratio and rounds down to dimensions compatible with 4:2:0.
  let bounds = "iw:ih";
  if (limit) {
    const [long, short] = limit;
    bounds = `'min(iw,if(gte(iw,ih),${long},${short}))':'min(ih,if(gte(iw,ih),${short},${long}))'`;
  }
  return `scale=${bounds}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

function exportPlan(input, options) {
  const { format, quality, resolution } = options || {};
  const ext = path.extname(input).slice(1).toLowerCase();
  const video = inputs.Video.split(" ").includes(ext);
  if (
    typeof quality !== "string" ||
    !Object.hasOwn(qualities, quality) ||
    typeof resolution !== "string" ||
    !Object.hasOwn(resolutions, resolution)
  )
    throw Error("Unsupported quality or resolution.");

  const preset = qualities[quality];
  if (imageFormats.includes(format)) {
    if (!inputs.Image.split(" ").includes(ext))
      throw Error("Choose an image file for image export.");
    return {
      extension: format.toLowerCase(),
      image: {
        format,
        limit: resolutions[resolution],
        quality: preset.imageQuality,
        compressionLevel: preset.pngCompression,
        bmp: ext === "bmp",
      },
    };
  }
  if (format === "MP3") {
    if (
      (!video && !inputs.Audio.split(" ").includes(ext)) ||
      resolution !== "Original"
    )
      throw Error("Choose an audio or video file for MP3 export.");
    return {
      extension: "mp3",
      streams: ["-map", "0:a:0"],
      codecs: [
        "-vn",
        "-ac",
        "2",
        "-ar",
        "44100",
        "-c:a",
        "libmp3lame",
        "-b:a",
        preset.mp3Kbps + "k",
      ],
    };
  }
  if (!video || !videoFormats.includes(format))
    throw Error("Unsupported video input or output format.");

  const webm = format === "WEBM";
  const encoder = webm
    ? [
        "-c:v",
        "libvpx-vp9",
        "-crf",
        String(preset.vp9Crf),
        "-b:v",
        "0",
        "-cpu-used",
        "4",
        "-row-mt",
        "1",
      ]
    : [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        String(preset.h264Crf),
      ];
  return {
    extension: format.toLowerCase(),
    // Uppercase V skips attached artwork. A missing audio track is valid.
    streams: ["-map", "0:V:0", "-map", "0:a:0?"],
    codecs: [
      "-vf",
      videoScale(resolutions[resolution]),
      ...encoder,
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      webm ? "libopus" : "aac",
      "-ac",
      "2",
      "-ar",
      "48000",
      "-b:a",
      preset.audioKbps + "k",
      ...(["MP4", "MOV"].includes(format) ? ["-movflags", "+faststart"] : []),
    ],
  };
}

module.exports = { exportPlan };
