export const inputs = {
  Video: "mp4 m4v mkv mov avi webm mpg mpeg wmv flv ts",
  Audio: "wav mp3 aac flac m4a ogg opus wma",
  Image: "png jpg jpeg webp avif gif bmp tif tiff heic",
};
export type Kind = keyof typeof inputs;
export const kinds = Object.keys(inputs) as Kind[];
export const outputs = {
  Video: ["MP4", "MKV", "MOV", "WEBM", "MP3", "WAV"],
  Audio: ["MP3", "WAV", "FLAC", "AAC", "OGG"],
  Image: ["WEBP", "PNG", "JPG", "AVIF"],
};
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
