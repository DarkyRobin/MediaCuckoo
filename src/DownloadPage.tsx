import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FolderOpen,
  Link2,
  RefreshCcw,
  SlidersHorizontal,
} from "lucide-react";
import { Field } from "./Field";

import {
  exportDetails,
  qualities,
  resolutions,
  type ExportOptions,
} from "./media";
import type { LinkItem } from "./jobs";

export const initialDraft = {
  text: "",
  format: "MP4",
  quality: "Balanced",
  resolution: "Original",
};
type Draft = ExportOptions & { text: string };

function parseLinks(text: string) {
  const unique = new Set<string>();
  const invalid: number[] = [];
  let repeated = 0;
  text.split(/\r?\n/).forEach((line, index) => {
    const value = line.trim();
    if (!value) return;
    try {
      const url = new URL(value);
      if (
        !/^https?:\/\//i.test(value) ||
        /[\s\\\x00-\x1f]/.test(value) ||
        url.username ||
        url.password
      )
        throw Error();
      if (unique.has(url.href)) repeated++;
      unique.add(url.href);
    } catch {
      invalid.push(index + 1);
    }
  });
  return { urls: [...unique], invalid, repeated };
}

export function DownloadPage({
  draft,
  setDraft,
  folder,
  choose,
  busy,
  start,
  review,
}: {
  draft: Draft;
  setDraft: (next: Draft) => void;
  folder: string;
  choose: () => void;
  busy: boolean;
  start: (items: LinkItem[]) => void;
  review: () => void;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const { urls, invalid, repeated } = parseLinks(draft.text);
  const check = () => {
    setAvailable(null);
    window.desktop
      .downloaderAvailable()
      .then(setAvailable)
      .catch(() => setAvailable(false));
  };
  useEffect(check, []);
  const { format, quality, resolution } = draft;
  const enabled =
    available && !busy && !!folder && !!urls.length && !invalid.length;
  return (
    <>
      <main className="download-page">
        <h1>Download</h1>
        <p>Save video or audio from links you have permission to download.</p>
        <section className="link-editor">
          <div className="flex items-center gap-2">
            <Link2 size={18} />
            <label htmlFor="links">Media links</label>
            <button
              className="ml-auto"
              disabled={!draft.text}
              onClick={() => setDraft({ ...draft, text: "" })}
            >
              Clear
            </button>
          </div>
          <textarea
            id="links"
            spellCheck={false}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            placeholder="Paste one HTTP or HTTPS link per line"
            aria-invalid={!!invalid.length}
          />
          <p aria-live="polite">
            {invalid.length ? (
              <span className="link-error">
                Check line{invalid.length > 1 ? "s" : ""} {invalid.join(", ")}.
                Use a full link without sign-in details.
              </span>
            ) : urls.length ? (
              urls.length + (urls.length === 1 ? " link ready" : " links ready")
            ) : (
              "One video or audio item per link"
            )}
            {repeated > 0 &&
              " · " +
                repeated +
                " duplicate" +
                (repeated === 1 ? "" : "s") +
                " ignored"}
          </p>
        </section>
        <div className="link-help">
          <p>
            Links are contacted only when you start a download. Live streams and
            full playlists are excluded.
          </p>
          {available === false ? (
            <>
              <p className="link-error">
                yt-dlp was not found. Install yt-dlp with WinGet or add it to
                PATH and restart MediaCuckoo.
              </p>
              <button onClick={check}>
                <RefreshCcw /> Check again
              </button>
            </>
          ) : (
            <p className="flex items-center gap-2">
              {available && <CheckCircle2 size={15} />}
              {available ? "yt-dlp detected" : "Checking for yt-dlp…"}
            </p>
          )}
        </div>
      </main>
      <aside className="sized-settings">
        <div className="flex items-center gap-3">
          <SlidersHorizontal color="#aa8aff" size={19} />
          <h2>Download settings</h2>
        </div>
        <hr />
        <fieldset>
          <Field
            name="Output format"
            options={["MP4", "MP3"]}
            value={format}
            change={(format) =>
              setDraft({ ...draft, format, resolution: "Original" })
            }
          />
          <Field
            name="Quality"
            options={qualities}
            value={quality}
            change={(quality) => setDraft({ ...draft, quality })}
          />
          {format === "MP4" && (
            <Field
              name="Resolution limit"
              options={resolutions}
              value={resolution}
              change={(resolution) => setDraft({ ...draft, resolution })}
            />
          )}
        </fieldset>
        <hr />
        <h3>Destination</h3>
        <button className="folder" title={folder} onClick={choose}>
          <FolderOpen />
          <div className="truncate">{folder || "Choose output folder"}</div>
        </button>
        <div className="mt-auto pt-6">
          <p className="mb-2">{exportDetails("Video", draft)}</p>
          <button
            className="primary w-full"
            disabled={!enabled}
            onClick={() =>
              start(
                urls.map((url) => ({
                  url,
                  id: crypto.randomUUID(),
                  format,
                  quality,
                  resolution,
                })),
              )
            }
          >
            <Download /> Download {format}
            {urls.length > 1 && " (" + urls.length + ")"}
          </button>
          {busy ? (
            <p>Wait for the current run to finish.</p>
          ) : (
            !folder && <p>Choose a folder to enable downloads.</p>
          )}
          <button className="folder" onClick={review}>
            Review queue <ArrowRight />
          </button>
        </div>
      </aside>
    </>
  );
}
