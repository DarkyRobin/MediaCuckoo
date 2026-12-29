import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import type { Progress } from "../../src/jobs";
import type { ExportOptions } from "../../src/media";
import { siteFor, sharedLinks } from "./download";
export type Details = { title: string; duration?: number; thumbnail?: string };
type Request = {
  token: string;
  url: string;
  audio: boolean;
  height: number;
  limit: number;
};
type Info = Details & { length: number; extension: string };
type Event = {
  token: string;
  bytes: number;
  total?: number;
  speed?: number;
  eta?: number;
  title: string;
};
const extractor = registerPlugin<{
  preview(data: Request): Promise<Details>;
  begin(data: Request): Promise<Info>;
  read(data: { token: string }): Promise<{ chunk: string }>;
  release(data: { token: string }): Promise<void>;
  addListener(
    name: "shared",
    handler: (event: { text: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    name: "transfer",
    handler: (event: Event) => void,
  ): Promise<PluginListenerHandle>;
}>("SiteDownloader");
export const android = Capacitor.getPlatform() === "android";
export function listenForShare(receive: (links: string) => void) {
  if (!android) return;
  const listener = extractor.addListener("shared", ({ text }) =>
    receive(sharedLinks(text)),
  );
  return () => {
    void listener.then((x) => x.remove());
  };
}
function request(url: string, options: ExportOptions, limit: number): Request {
  if (!android)
    throw Error(
      "Website links require the Android app. The browser preview accepts direct files only.",
    );
  return {
    url,
    token: crypto.randomUUID(),
    audio: options.format === "MP3",
    height: Number.parseInt(options.resolution),
    limit,
  };
}
export async function preview(
  url: string,
  options: ExportOptions,
  signal: AbortSignal,
) {
  const data = request(url, options, 48 * 1024 ** 2);
  const cancel = () => {
    void extractor.release({ token: data.token }).catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  try {
    return await extractor.preview(data);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
export async function fromSite(
  url: string,
  options: ExportOptions,
  limit: number,
  report: (progress: Progress) => void,
  signal: AbortSignal,
) {
  const data = request(url, options, limit);
  const token = data.token;
  const stop = () => {
    void extractor.release({ token }).catch(() => {});
  };
  const listener = await extractor.addListener("transfer", (event) => {
    if (!signal.aborted && event.token === token) {
      const { bytes, total, speed, eta, title } = event;
      report({
        status: "downloading",
        bytes,
        total,
        speed,
        eta,
        title,
        inputFormat: siteFor(url),
      });
    }
  });
  signal.addEventListener("abort", stop);
  try {
    signal.throwIfAborted();
    const { title, length, extension } = await extractor.begin(data);
    if (length < 1 || length > limit)
      throw Error("This result exceeds the available Queue space.");
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (size < length) {
      signal.throwIfAborted();
      const { chunk } = await extractor.read({ token });
      const bytes = Uint8Array.from(atob(chunk), (c) => c.charCodeAt(0));
      if (!bytes.length || size + bytes.length > length)
        throw Error("The downloaded file is incomplete.");
      parts.push(bytes);
      size += bytes.length;
    }
    const ext = extension.toLowerCase();
    const type =
      ext === "mp4"
        ? "video/mp4"
        : ext === "webm"
          ? "video/webm"
          : ext === "mp3"
            ? "audio/mpeg"
            : "audio/" + ext;
    return {
      file: new File(parts, title + "." + ext, { type }),
      format: data.audio ? "MP3" : ext.toUpperCase(),
      encode: data.audio,
    };
  } finally {
    signal.removeEventListener("abort", stop);
    await listener.remove();
    await extractor.release({ token }).catch(() => {});
  }
}
