import type { ExportOptions, Kind } from "./media";

export type Crop = { left: number; right: number; top: number; bottom: number };
export type Task =
  | { mode: "compress"; target: number }
  | {
      mode: "edit";
      start: number;
      end: number | null;
      crop?: Crop;
      mute?: boolean;
    }
  | { mode: "merge" };
export type Item = ExportOptions & {
  id: string;
  file:
    | File
    | { outputId: string; name: string; size: number }
    | { sourceId: string; name: string; size: number };
  clipCount?: number;
  type: Kind;
  task?: Task;
  additional?: File[];
};
export type LinkItem = ExportOptions & { id: string; url: string };
export type Source = Item | LinkItem;
export type Operation = "Download" | "Conversion" | "Compression" | "Editing";
export const filters = [
  "All",
  "Waiting",
  "Active",
  "Paused",
  "Completed",
  "Failed",
  "Cancelled",
] as const;
export type Filter = (typeof filters)[number];
export const categories = {
  Queued: "Waiting",
  Downloading: "Active",
  Converting: "Active",
  Compressing: "Active",
  Editing: "Active",
  Paused: "Paused",
  Completed: "Completed",
  Failed: "Failed",
  Cancelled: "Cancelled",
} as const;
export type Status = keyof typeof categories;

type OutputFacts = {
  originalSize?: number;
  target?: number;
  clipCount?: number;
};
export type Saved = ExportOptions &
  OutputFacts & {
    id: string;
    operation: Operation;
    name: string;
    output: string;
    inputFormat: string;
    size?: number;
    completedAt: number;
    temporary?: boolean;
    hidden?: boolean;
  };
export type Result =
  | { status: "completed"; output: string; record: Saved }
  | { status: "failed" | "cancelled"; message: string };
export type Progress =
  | {
      status: "downloading";
      title: string;
      bytes: number;
      total?: number;
      speed?: number;
      eta?: number;
      inputFormat?: string;
    }
  | { status: "encoding"; seconds: number; duration?: number; speed?: number }
  | {
      status:
        | "resolving"
        | "preparing"
        | "converting"
        | "verifying"
        | "saving"
        | "paused"
        | "compressing";
      attempt?: number;
    };
export type Stage = Progress | Result | { status: "queued" | "cancelling" };
export type Job = ExportOptions &
  OutputFacts & {
    id: string;
    operation: Operation;
    source?: Source;
    folder: string;
    name: string;
    inputFormat: string;
    size?: number;
    percent?: number;
    state: Stage;
  };
export type ExportRun = { ids: string[]; busy: boolean; stopping: boolean };
export type Control = "pause" | "resume" | "remove" | "next";
export type Access = "open" | "reveal" | "check";

export type LocalEntry = {
  id: string;
  file: Item["file"];
  options: ExportOptions & { task?: Task };
  additional?: File[];
};
export type HistoryQuery = {
  term: string;
  operation: string;
  archived: boolean;
  oldest: boolean;
  page: number;
};
export type HistoryPage = {
  records: Saved[];
  total: number;
  limit: number;
  page: number;
};
export function localEntry(item: Item): LocalEntry {
  const { format, quality, resolution, task, id, file, additional } = item;
  return {
    id,
    file,
    additional,
    options: { format, quality, resolution, task },
  };
}

declare global {
  interface Window {
    desktop: {
      chooseFolder(): Promise<string | null>;
      identity(file: File): string;
      downloaderAvailable(): Promise<boolean>;
      restore(): Promise<{
        available: boolean;
        records: Saved[];
        folder?: string;
        pending: { item: Item; state: Stage }[];
      }>;
      remember(entries: LocalEntry[]): Promise<boolean>;
      forget(ids: string[]): Promise<boolean>;
      onStorageWarning(callback: () => void): () => void;
      history(query: HistoryQuery): Promise<HistoryPage>;
      archive(ids: string[], value: boolean): Promise<void>;
      dismiss(ids: string[]): Promise<void>;
      access(id: string, action: Access): Promise<void>;
      control(index: number, action: Control): Promise<boolean>;
      exportMedia(
        items: (LocalEntry | { url: string; options: ExportOptions })[],
        report: (index: number, state: Progress | Result) => void,
      ): Promise<(Result | { status: "removed" })[]>;
      cancel(index: number | null): Promise<void>;
    };
  }
}

export function statusOf({ state, operation }: Job): Status {
  switch (state.status) {
    case "queued":
      return "Queued";
    case "paused":
      return "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "downloading":
    case "resolving":
      return "Downloading";
    case "compressing":
      return "Compressing";
    default:
      if (operation === "Editing") return "Editing";
      return operation === "Compression"
        ? "Compressing"
        : operation === "Download" &&
            (state.status === "preparing" || state.status === "cancelling")
          ? "Downloading"
          : "Converting";
  }
}
export function countsFor(jobs: Iterable<Job>) {
  const counts: Record<Filter, number> = {
    All: 0,
    Waiting: 0,
    Active: 0,
    Paused: 0,
    Completed: 0,
    Failed: 0,
    Cancelled: 0,
  };
  for (const job of jobs) {
    counts.All++;
    counts[categories[statusOf(job)]]++;
  }
  return { ...counts, badge: counts.Waiting + counts.Active };
}
export function queued(source: Source, folder = ""): Job {
  const { id, format, quality, resolution } = source;
  const remote = "url" in source;
  return {
    id,
    format,
    quality,
    resolution,
    source,
    folder,
    operation: remote
      ? "Download"
      : !source.task
        ? "Conversion"
        : source.task.mode === "compress"
          ? "Compression"
          : "Editing",
    target:
      !remote && source.task?.mode === "compress"
        ? source.task.target
        : undefined,
    clipCount: !remote
      ? (source.clipCount ??
        (source.additional ? 1 + source.additional.length : undefined))
      : undefined,
    name: remote ? new URL(source.url).hostname : source.file.name,
    inputFormat: remote
      ? "Web"
      : source.file.name.split(".").pop()!.toUpperCase(),
    size: remote ? undefined : source.file.size,
    percent: 0,
    state: { status: "queued" },
  };
}
export function restored(record: Saved): Job {
  return {
    ...record,
    folder: "",
    percent: 100,
    state: { status: "completed", output: record.output, record },
  };
}
export function advance(job: Job, state: Stage): Job {
  const current = job.state.status;
  if (
    current === "completed" ||
    current === "failed" ||
    current === "cancelled"
  )
    return job;
  if (
    current === "cancelling" &&
    !["completed", "cancelled", "failed"].includes(state.status)
  )
    return job;
  const next = { ...job, state };
  switch (state.status) {
    case "downloading":
      next.name = state.title;
      next.inputFormat = state.inputFormat ?? job.inputFormat;
      next.size = state.total ?? job.size;
      next.percent = state.total
        ? Math.min(100, Math.floor((state.bytes / state.total) * 100))
        : undefined;
      break;
    case "encoding":
      next.percent = state.duration
        ? Math.min(99, Math.floor((state.seconds / state.duration) * 100))
        : undefined;
      break;
    case "resolving":
    case "preparing":
    case "converting":
    case "compressing":
      next.percent = undefined;
      break;
    case "completed":
      next.percent = 100;
      next.originalSize = state.record.originalSize;
      next.size = state.record.size;
      next.name = state.record.name;
      next.inputFormat = state.record.inputFormat;
      break;
  }
  return next;
}
