import spec from "../../shared/formats.json" with { type: "json" };
import type { ExportOptions } from "../../src/media";

export const mime = { WEBP: "image/webp", PNG: "image/png", JPG: "image/jpeg" };
export function outputName(name: string, format: string) {
  const stem = name
    .replace(/\.[^.]*$/, "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .trim();
  return (
    (Array.from(stem.replace(/^\.+/, "")).slice(0, 55).join("") ||
      (format in mime
        ? "image"
        : ["MP4", "WEBM"].includes(format)
          ? "video"
          : "audio")) +
    "-converted." +
    format.toLowerCase()
  );
}
export function plan(width: number, height: number, options: ExportOptions) {
  const type = mime[options.format as keyof typeof mime];
  const quality =
    spec.qualities[options.quality as keyof typeof spec.qualities];
  const limit =
    spec.resolutions[options.resolution as keyof typeof spec.resolutions];
  if (typeof type !== "string" || !quality?.imageQuality || limit === undefined)
    throw Error("Unsupported output settings.");
  if (!width || !height || width * height > 24000000)
    throw Error("Choose an image up to 24 megapixels.");
  const scale = limit
    ? Math.min(
        1,
        limit[0] / Math.max(width, height),
        limit[1] / Math.min(width, height),
      )
    : 1;
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  if (w * h > 12000000 || Math.max(w, h) > 8192)
    throw Error("Choose a smaller resolution for this image.");
  return { w, h, type, quality: quality.imageQuality / 100 };
}
