import { Capacitor, registerPlugin } from "@capacitor/core";
import type { QueueBackend } from "../../src/useExportQueue";
import type { LocalEntry, Progress, Result } from "../../src/jobs";
import MediaWorker from "./media.worker?worker&inline";
import { audioFormats, maxSessionBytes } from "./audio";
import ImageWorker from "./convert.worker?worker&inline";
import { fromSite } from "./sites";
import { download, siteFor } from "./download";
import { videoFormats, maxResult } from "./processing";
import * as storage from "./storage";
import { outputName } from "./image";

const gallery = registerPlugin<{
  save(data: { name: string; type: string; base64: string }): Promise<void>;
}>("ImageGallery");
const library = registerPlugin<{
  begin(data: { name: string; type: string; size: number }): Promise<void>;
  append(data: { base64: string }): Promise<void>;
  finish(): Promise<void>;
  abort(): Promise<void>;
}>("MediaLibrary");

function base64Of(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read the result."));
    reader.readAsDataURL(blob);
  });
}

export const native = Capacitor.getPlatform() === "android";
export const outputs = storage.outputs;

// Queue results are downloadable in the preview and saved by MediaStore in Android.
export async function save(id: string, name: string) {
  const blob = outputs.get(id);
  if (!blob) throw Error("Result unavailable. Convert the file again.");
  if (native) {
    if (!blob.type.startsWith("image/")) {
      await library.begin({ name, type: blob.type, size: blob.size });
      try {
        // Keep bridge messages small even for a long recording.
        const step = 384 * 1024;
        for (let pos = 0; pos < blob.size; pos += step) {
          await library.append({
            base64: await base64Of(blob.slice(pos, pos + step)),
          });
        }
        await library.finish();
        return blob.type.startsWith("video/")
          ? "Saved to Movies/MediaCuckoo"
          : "Saved to Music/MediaCuckoo";
      } catch (error) {
        await library.abort().catch(() => {});
        throw error;
      }
    }
    await gallery.save({ name, type: blob.type, base64: await base64Of(blob) });
    return "Saved to Pictures/MediaCuckoo";
  }
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return "Download requested";
}

let active: { index: number; abort: AbortController } | undefined;
let waiting: number[] = [];
let stopped = false;
let warning = () => {};
export let ready = false;
const availableBytes = () =>
  maxSessionBytes - [...outputs.values()].reduce((n, b) => n + b.size, 0);

async function processFile(
  entry: LocalEntry,
  report: (event: Progress) => void,
  signal: AbortSignal,
  inspect = false,
  remote = inspect,
): Promise<Result> {
  const { file, id, options } = entry;
  if (!(file instanceof File)) throw Error("Select a local file.");
  const limit = availableBytes();
  if (limit <= 0)
    throw Error("Save and clear completed results to free space.");
  const media =
    audioFormats.includes(options.format) ||
    videoFormats.includes(options.format);
  const worker = media ? new MediaWorker() : new ImageWorker();
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      signal.onabort = () => reject(Error("Cancelled."));
      worker.onerror = () =>
        reject(
          Error("Worker unavailable. Try a current Android WebView or Chrome."),
        );
      worker.onmessage = ({ data }) => {
        if (data.progress) return report(data.progress);
        if (data.verifying) return report({ status: "verifying" });
        if (data.error) return reject(Error(data.error));
        resolve(data.blob);
      };
      worker.postMessage({ file, options, limit, inspect });
    });
    if (signal.aborted) throw Error("Cancelled.");
    if (!blob?.size || blob.size > limit)
      throw Error("Save and clear previous results to free space.");
    const { task, ...settings } = options;
    const target = task?.mode === "compress" ? task.target : undefined;
    if (
      target !== undefined &&
      (!Number.isSafeInteger(target) ||
        target >= file.size ||
        blob.size > target)
    )
      throw Error(
        "Cannot meet the size target. Try a smaller resolution or a larger percentage.",
      );
    const name = inspect ? file.name : outputName(file.name, settings.format);
    outputs.set(id, blob);
    return {
      status: "completed",
      output: name,
      record: {
        ...settings,
        id,
        output: name,
        name,
        target,
        operation: remote
          ? "Download"
          : target
            ? "Compression"
            : task
              ? "Editing"
              : "Conversion",
        size: blob.size,
        inputFormat: remote ? "Web" : file.name.split(".").pop()!.toUpperCase(),
        originalSize: remote ? undefined : file.size,
        completedAt: Date.now(),
      },
    };
  } finally {
    signal.onabort = null;
    worker.terminate();
  }
}

export const backend: QueueBackend = {
  onStorageWarning(callback) {
    warning = callback;
    return () => {
      warning = () => {};
    };
  },
  async restore() {
    try {
      return await storage.restore();
    } finally {
      ready = true;
    }
  },
  async exportMedia(entries, report, ids) {
    const results: Awaited<ReturnType<QueueBackend["exportMedia"]>> =
      entries.map(() => ({ status: "removed" }));
    waiting = [...entries.keys()];
    stopped = false;
    // A single transaction records the waiting batch before processing starts.
    const local = entries.filter(
      (item): item is LocalEntry => !("url" in item),
    );
    if (local.length) await storage.remember(local).catch(warning);
    while (waiting.length) {
      const index = waiting.shift()!;
      const entry = entries[index],
        id = ids[index];
      const abort = new AbortController();
      active = { index, abort };
      const progress = (event: Progress) => report(index, event);
      let result: Result;
      try {
        if (stopped) abort.abort();
        if (abort.signal.aborted) throw Error("Cancelled.");
        if ("url" in entry) {
          progress({ status: "resolving" });
          const site = siteFor(entry.url);
          const limit = Math.min(maxResult, availableBytes());
          if (limit <= 0)
            throw Error("Save and clear previous results to free space.");
          const timer = setTimeout(
            () => abort.abort("timeout"),
            site ? 620000 : 120000,
          );
          let media;
          try {
            media = site
              ? await fromSite(
                  entry.url,
                  entry.options,
                  limit,
                  progress,
                  abort.signal,
                )
              : await download(
                  entry.url,
                  Math.min(maxResult, availableBytes()),
                  progress,
                  abort.signal,
                );
          } finally {
            clearTimeout(timer);
          }
          progress({ status: "verifying" });
          if (abort.signal.aborted) throw Error("Cancelled.");
          result = await processFile(
            {
              id,
              file: media.file,
              options: { ...entry.options, format: media.format },
            },
            progress,
            abort.signal,
            !("encode" in media && media.encode),
            true,
          );
        } else {
          progress({
            status:
              entry.options.task?.mode === "compress"
                ? "compressing"
                : "converting",
          });
          result = await processFile(entry, progress, abort.signal);
        }
      } catch (error) {
        result =
          active.abort.signal.reason === "timeout"
            ? { status: "failed", message: "Download timed out." }
            : active.abort.signal.aborted
              ? { status: "cancelled", message: "Job cancelled." }
              : {
                  status: "failed",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Conversion failed.",
                };
      }
      abort.abort();
      active = undefined;
      if (result.status === "completed") progress({ status: "saving" });
      await storage.finish(id, result).catch(async () => {
        warning();
        await storage.forget([id]).catch(() => {});
      });
      results[index] = result;
      report(index, result);
    }
    return results;
  },
  async cancel(index) {
    if (index === null) stopped = true;
    if (index === null || active?.index === index) active?.abort.abort();
  },
  async control(index, action) {
    const position = waiting.indexOf(index);
    if (position < 0 || !["next", "remove"].includes(action)) return false;
    waiting.splice(position, 1);
    if (action === "next") waiting.unshift(index);
    return true;
  },
  async forget(ids) {
    try {
      await storage.forget(ids);
      return true;
    } catch {
      return false;
    }
  },
  async dismiss(ids) {
    if (!storage.available()) warning();
    else await storage.forget(ids);
    for (const id of ids) outputs.delete(id);
  },
};
