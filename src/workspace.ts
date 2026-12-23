import spec from "../shared/formats.json" with { type: "json" };
import type { Crop, Item, Task } from "./jobs";
import type { Kind } from "./media";

export type Workspace = "Compress" | "Edit";
export type Clip = {
  file: File;
  id: string;
  type: Kind;
  start: string;
  end: string;
  crop: Crop;
  duration?: number;
};
export type Draft = {
  clips: Clip[];
  selected: string;
  merge: boolean;
  quality: string;
  resolution: string;
  canvas: string;
  imageFormat: string;
  targetMode: string;
  percent: number;
  limit: string;
};
export function newDraft(): Draft {
  return {
    clips: [],
    selected: "",
    merge: false,
    quality: "Balanced",
    resolution: "Original",
    canvas: "1280 × 720",
    imageFormat: "PNG",
    targetMode: "Percentage",
    percent: 70,
    limit: "5",
  };
}
export function resetEdits() {
  return {
    start: "0",
    end: "",
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  };
}
export function targetBytes(draft: Draft, clip: Clip) {
  return Math.floor(
    draft.targetMode === "Percentage"
      ? (clip.file.size * draft.percent) / 100
      : Number(draft.limit) * 1024 ** 2,
  );
}
export function outputFormat(type: Kind, draft: Draft, compress: boolean) {
  return type === "Video"
    ? "MP4"
    : type === "Audio"
      ? "MP3"
      : compress
        ? "WEBP"
        : draft.imageFormat;
}
export function hasCrop({ crop }: Clip) {
  return Object.values(crop).some((value) => value !== 0);
}
export function validate(
  draft: Draft,
  selected: Clip | undefined,
  compress: boolean,
) {
  if (!selected) return "Add a file to get started.";
  if (compress) {
    for (const clip of draft.clips) {
      const target = targetBytes(draft, clip);
      if (!Number.isSafeInteger(target) || target <= 0)
        return "Enter a positive file size.";
      if (target >= clip.file.size)
        return "Choose a limit smaller than " + clip.file.name + ".";
    }
  } else if (draft.merge) {
    if (draft.clips.length < 2 || draft.clips.length > spec.maxClips)
      return "Choose 2 to " + spec.maxClips + " clips.";
    if (
      selected.type === "Image" ||
      draft.clips.some((c) => c.type !== selected.type)
    )
      return "Merge only audio clips or only video clips.";
  } else {
    const { start, end, duration, crop } = selected;
    if (
      !start.trim() ||
      !Number.isFinite(Number(start)) ||
      Number(start) < 0 ||
      (end !== "" &&
        (!Number.isFinite(Number(end)) || Number(end) <= Number(start)))
    )
      return "Enter a start time and a later end time.";
    if (
      duration &&
      Number.isFinite(duration) &&
      (Number(start) >= duration || Number(end) > duration + 0.05)
    )
      return "Keep the trim range within the clip.";
    if (crop.left + crop.right > 90 || crop.top + crop.bottom > 90)
      return "Keep at least 10% of each dimension.";
    if (!Number(start) && !end && !hasCrop(selected))
      return selected.type === "Image"
        ? "Move a crop edge to edit this image."
        : "Choose a trim range" +
            (selected.type === "Video" ? " or crop" : "") +
            ".";
  }
}

export function tasksFor(
  draft: Draft,
  selected: Clip,
  compress: boolean,
): Item[] {
  const clips = compress
    ? draft.clips
    : draft.merge
      ? [draft.clips[0]]
      : [selected];
  return clips.map((clip) => {
    const { file, type, start, end, crop } = clip;
    const task: Task = compress
      ? { mode: "compress", target: targetBytes(draft, clip) }
      : draft.merge
        ? { mode: "merge" }
        : {
            mode: "edit",
            start: Number(start),
            end: end === "" ? null : Number(end),
            crop: hasCrop(clip) ? crop : undefined,
          };
    return {
      file,
      type,
      id: crypto.randomUUID(),
      task,
      additional:
        task.mode === "merge"
          ? draft.clips.slice(1).map((c) => c.file)
          : undefined,
      format: outputFormat(type, draft, compress),
      quality: draft.quality,
      resolution:
        type === "Audio"
          ? "Original"
          : task.mode === "merge"
            ? draft.canvas
            : draft.resolution,
    };
  });
}
