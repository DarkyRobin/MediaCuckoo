import sites from "../sites.json" with { type: "json" };
import type { Progress } from "../../src/jobs";
const types = new Map([
  ["image/png", "PNG"],
  ["image/jpeg", "JPG"],
  ["image/webp", "WEBP"],
  ["video/mp4", "MP4"],
  ["video/webm", "WEBM"],
  ["audio/mpeg", "MP3"],
  ["audio/wav", "WAV"],
  ["audio/x-wav", "WAV"],
]);

export function directLink(raw: string) {
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw Error("Paste a complete HTTPS link.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname === "localhost" ||
    url.hostname.endsWith(".local") ||
    url.hostname.includes(":") ||
    /^[0-9.]+$/.test(url.hostname)
  )
    throw Error("Use a public HTTPS link without credentials.");
  url.hash = "";
  return url.href;
}

export function siteFor(link: string) {
  const { hostname: host, pathname } = new URL(link);
  // A file on an enabled website can still be a direct A4 media link.
  if (/\.(?:mp4|webm|mp3|wav|jpe?g|png|webp)$/i.test(pathname)) return;
  const pair = Object.entries(sites).find(
    ([domain]) => host === domain || host.endsWith("." + domain),
  );
  return pair?.[1];
}
export function parseLinks(text: string) {
  const rows = text.split(/\s+/).filter(Boolean);
  if (rows.length > 8) throw Error("Use up to 8 links per batch.");
  return [
    ...new Set(
      rows.map((raw) => {
        const link = directLink(raw);
        const url = new URL(link);
        const site = siteFor(link);
        if (
          site === "YouTube" &&
          !url.searchParams.get("v") &&
          !/^\/(shorts|live|embed)\/[\w-]+/.test(url.pathname) &&
          !(url.hostname.endsWith("youtu.be") && url.pathname.length > 1)
        )
          throw Error("Paste a single YouTube video or Shorts link.");
        if (
          site === "Dailymotion" &&
          !url.pathname.includes("/video/") &&
          !url.searchParams.has("video") &&
          !(url.hostname.endsWith("dai.ly") && url.pathname.length > 1)
        )
          throw Error("Paste a Dailymotion video link or a dai.ly share link.");
        return link;
      }),
    ),
  ];
}
export function sharedLinks(text: string) {
  return (text.match(/https:\/\/[^\s<>"']+/gi) ?? [])
    .map((link) => link.replace(/[.,;!)\]]+$/, ""))
    .join("\n");
}
export async function readMedia(
  response: Response,
  limit: number,
  report: (state: Progress) => void,
) {
  if (response.status !== 200 || !response.body)
    throw Error("Could not download the file (HTTP " + response.status + ").");
  const mime =
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ??
    "";
  const format = types.get(mime);
  if (!format)
    throw Error(
      "This address returned a page or unsupported media type. Use a supported website or a direct media link.",
    );
  if (mime.startsWith("image/")) limit = Math.min(limit, 12 * 1024 ** 2);
  const total = response.headers.has("content-encoding")
    ? undefined
    : Number(response.headers.get("content-length")) || undefined;
  if (total && total > limit)
    throw Error("Download exceeds available space or the file limit.");
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let bytes = 0,
    last = -1;
  const start = performance.now();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit)
        throw Error("Download exceeds available space or the file limit.");
      chunks.push(value);
      const elapsed = performance.now() - start;
      if (elapsed - last > 200 || bytes === total) {
        last = elapsed;
        const speed = elapsed > 250 ? (bytes * 1000) / elapsed : undefined;
        report({
          status: "downloading",
          title: "Media download",
          inputFormat: format,
          total,
          bytes,
          speed,
          eta: total && speed ? (total - bytes) / speed : undefined,
        });
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!bytes || (total && bytes !== total)) throw Error("Incomplete download.");
  const type = format === "WAV" ? "audio/wav" : mime;
  return {
    file: new File(
      chunks,
      "media-" +
        new Date()
          .toISOString()
          .slice(0, 19)
          .replace("T", "-")
          .replaceAll(":", "") +
        "." +
        format.toLowerCase(),
      {
        type,
      },
    ),
    format,
  };
}
export async function download(
  url: string,
  limit: number,
  report: (state: Progress) => void,
  signal: AbortSignal,
) {
  const response = await fetch(directLink(url), {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  }).catch(() => {
    throw Error(
      "This host could not serve a direct file. Check for redirects, page links or blocked cross-origin requests.",
    );
  });
  return readMedia(response, limit, report);
}
