import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

// The Android wrapper ships an older raw resource. Override it with a pinned
// zipapp that contains the same yt-dlp release as the desktop installer.
const version = "2026.12.12";
const digest =
  "64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf";
const destination = fileURLToPath(
  new URL("./android/app/extractor/raw/ytdlp", import.meta.url),
);
const valid = (bytes) =>
  bytes && createHash("sha256").update(bytes).digest("hex") === digest;
if (!valid(await readFile(destination).catch(() => null))) {
  let bytes = await readFile(
    new URL("../release/android-tools/extractor/yt-dlp", import.meta.url),
  ).catch(() => null);
  if (!valid(bytes)) {
    const response = await fetch(
      "https://github.com/yt-dlp/yt-dlp/releases/download/" +
        version +
        "/yt-dlp",
      { signal: AbortSignal.timeout(90000) },
    );
    if (!response.ok)
      throw Error("Failed fetching yt-dlp (" + response.status + ")");
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (!valid(bytes)) throw Error("Android yt-dlp checksum mismatch");
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
}
await mkdir(dirname(destination), { recursive: true });
await writeFile(
  new URL("./android/app/extractor/raw/sites.json", import.meta.url),
  await readFile(new URL("./sites.json", import.meta.url)),
);
console.log("Verified Android yt-dlp " + version);
