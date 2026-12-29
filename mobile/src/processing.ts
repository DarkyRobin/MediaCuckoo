import spec from "../../shared/formats.json" with { type: "json" };
import type { Task } from "../../src/jobs";
export const videoFormats = ["MP4", "WEBM"];
export const maxResult = 48 * 1024 ** 2;

export function timeRange(first: number, last: number, task?: Task) {
  const origin = Math.max(0, first);
  const edit = task?.mode === "edit" ? task : null;
  const start = origin + (edit?.start ?? 0);
  const end = edit?.end == null ? last : origin + edit.end;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < origin ||
    start >= last ||
    end <= start ||
    end > last + 0.05
  )
    throw Error("Choose a start and end within the clip.");
  return {
    start,
    end: Math.min(last, end),
    duration: Math.min(last, end) - start,
  };
}

export function dimensions(
  w: number,
  h: number,
  resolution: string,
  crop?: { top: number; bottom: number; left: number; right: number },
) {
  const limit = spec.resolutions[resolution as keyof typeof spec.resolutions];
  if (limit === undefined || w * h > 4096 * 2160 || !w || !h)
    throw Error("Choose a video up to 4K.");
  const area = crop
    ? {
        left: crop.left,
        top: crop.top,
        width: w - crop.left - crop.right,
        height: h - crop.top - crop.bottom,
      }
    : undefined;
  if (area) {
    if (!Object.values(crop!).every((v) => Number.isSafeInteger(v) && v >= 0))
      throw Error("Use whole pixels for crop.");
    w = area.width;
    h = area.height;
  }
  if (w < 16 || h < 16) throw Error("Crop leaves too little video.");
  const ratio = limit
    ? Math.min(1, limit[0] / Math.max(w, h), limit[1] / Math.min(w, h))
    : 1;
  const even = (value: number) =>
    Math.max(2, Math.floor((value * ratio) / 2) * 2);
  return { width: even(w), height: even(h), crop: area };
}
export function budget(target: number, seconds: number, sound: boolean) {
  const rate =
    Math.floor(((target - 4096) * 8 * 0.86) / seconds) - (sound ? 96000 : 0);
  if (!Number.isSafeInteger(rate) || rate < 45000)
    throw Error(
      "Target too small. Choose a larger percentage or a shorter clip.",
    );
  return Math.min(rate, 12000000);
}
