import spec from "../shared/formats.json" with { type: "json" };

export const { inputs, videoFormats, imageFormats } = spec;
export const qualities = Object.keys(spec.qualities);
export const resolutions = Object.keys(spec.resolutions);
export type ExportOptions = {
  format: string;
  quality: string;
  resolution: string;
};
export type Kind = keyof typeof inputs;
export const kinds = Object.keys(inputs) as Kind[];
export const outputs = {
  Video: [...videoFormats, "MP3", "WAV"],
  Audio: ["MP3", "WAV", "FLAC", "AAC", "OGG"],
  Image: imageFormats,
};
export function exportDetails(
  type: Kind,
  { format, quality, resolution }: ExportOptions,
) {
  if (!qualities.includes(quality) || !resolutions.includes(resolution)) return;
  if (type === "Image" && imageFormats.includes(format)) {
    if (format === "PNG") return "Lossless PNG · Keeps transparency";
    if (format === "JPG") return "JPG · White background";
    return format + " · Keeps transparency";
  }
  if (format === "MP3" && type !== "Image" && resolution === "Original") {
    const preset = spec.qualities[quality as keyof typeof spec.qualities];
    return preset.mp3Kbps + " kbps · First audio track";
  }
  if (type === "Video" && videoFormats.includes(format))
    return format === "WEBM" ? "VP9 · Opus for audio" : "H.264 · AAC for audio";
}

export function defaultFormats(saved: string | null): Record<Kind, string> {
  const defaults = { Video: "MP3", Audio: "MP3", Image: "WEBP" };
  if (!saved) return defaults;
  try {
    const parsed = JSON.parse(saved);
    for (const type of kinds)
      if (outputs[type].includes(parsed?.[type])) defaults[type] = parsed[type];
  } catch {
    // A malformed preference must not prevent the workspace from opening.
  }
  return defaults;
}
export function kind(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  return name.includes(".") && ext
    ? kinds.find((k) => inputs[k].split(" ").includes(ext))
    : undefined;
}
export function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const i = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / 1024 ** i).toFixed(1) + " " + ["B", "KB", "MB", "GB"][i];
}
export function time(seconds: number) {
  if (!Number.isFinite(seconds)) return "";
  const s = Math.floor(seconds);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
