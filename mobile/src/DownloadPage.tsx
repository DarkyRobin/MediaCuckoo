import { useEffect, useRef, useState } from "react";
import {
  Download,
  Link2,
  Plus,
  X,
  Film,
  Music2,
  Eye,
  ChevronDown,
} from "lucide-react";
import type { LinkItem } from "../../src/jobs";
import { time } from "../../src/media";
import { siteFor, parseLinks, sharedLinks } from "./download";
import { android, preview, type Details } from "./sites";

type Props = {
  text: string;
  change: (text: string) => void;
  disabled: boolean;
  start: (items: LinkItem[]) => void;
  say: (s: string) => void;
};
export function DownloadPage({ text, change, disabled, start, say }: Props) {
  const [audio, setAudio] = useState(false);
  const [resolution, setResolution] = useState("720p");
  const [details, show] = useState<Details>();
  const [checking, check] = useState(false);
  const [error, fail] = useState("");
  const pending = useRef<AbortController | undefined>(undefined);
  const rows = text.split("\n");
  let links: string[] = [];
  let issue = "";
  try {
    links = parseLinks(text);
  } catch (e) {
    issue = (e as Error).message;
  }
  const names = [...new Set(links.map(siteFor).filter(Boolean))];
  const hasSites = names.length > 0;
  const unavailable = hasSites && !android;
  const single = links.length === 1 && hasSites;
  const options = {
    format: audio ? "MP3" : "Video",
    resolution,
    quality: "Balanced",
  };
  useEffect(() => {
    show(undefined);
    fail("");
    check(false);
    return () => pending.current?.abort();
  }, [text]);
  function update(i: number, value: string) {
    const next = rows.slice();
    next[i] = value;
    change(next.join("\n"));
    say("");
  }
  async function inspect() {
    const controller = new AbortController();
    pending.current = controller;
    check(true);
    fail("");
    show(undefined);
    try {
      const info = await preview(links[0], options, controller.signal);
      if (!controller.signal.aborted) show(info);
    } catch (e) {
      if (!controller.signal.aborted) fail((e as Error).message);
    } finally {
      if (pending.current === controller) {
        pending.current = undefined;
        check(false);
      }
    }
  }
  return (
    <>
      <h1>Download media</h1>
      <p>
        {android
          ? "Paste a link or share it from Chrome. Only download media you have permission to save."
          : "Paste a direct media link. Website downloads and sharing are available in the Android app."}
      </p>
      <section>
        {rows.map((row, index) => (
          <div className="link row" key={index}>
            <Link2 size={18} />
            <input
              type="url"
              aria-label={index ? "Link " + (index + 1) : "Media URL"}
              placeholder={
                android
                  ? "YouTube, Dailymotion or file URL"
                  : "https://example.com/clip.mp4"
              }
              spellCheck={false}
              autoComplete="off"
              value={row}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData("text");
                if (!/\s/.test(pasted.trim())) return;
                const found = sharedLinks(pasted);
                if (found) {
                  event.preventDefault();
                  if (rows.length - 1 + found.split("\n").length > 8) {
                    say("Use up to 8 links.");
                    return;
                  }
                  update(index, found);
                }
              }}
              onChange={(e) => update(index, e.target.value)}
            />
            {(rows.length > 1 || row) && (
              <button
                className="erase"
                aria-label={"Remove link " + (index + 1)}
                onClick={() =>
                  change(rows.filter((_, n) => n !== index).join("\n"))
                }
              >
                <X />
              </button>
            )}
          </div>
        ))}
      </section>
      <div className="link-actions row">
        {rows.length < 8 && (
          <button
            onClick={() => change(text + "\n")}
            disabled={!rows.at(-1)?.trim()}
          >
            <Plus />
            Add link
          </button>
        )}
        {single && android && (
          <button
            disabled={disabled}
            onClick={() =>
              checking ? pending.current?.abort() : void inspect()
            }
          >
            <Eye />
            {checking ? "Cancel preview" : "Preview"}
          </button>
        )}
      </div>
      {issue && <p role="alert">{issue}</p>}
      {hasSites && <p className="sites">{names.join(" · ")}</p>}
      {unavailable && (
        <p role="alert">
          Open the Android app to download from {names.join(", ")}.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {details && (
        <article className="row">
          {details.thumbnail && (
            <img className="cover" src={details.thumbnail} alt="" />
          )}
          <div className="info">
            <strong>{details.title}</strong>
            <small>
              {names[0]}{" "}
              {details.duration ? " · " + time(details.duration) : ""}
            </small>
          </div>
        </article>
      )}
      {hasSites && android && (
        <>
          <h2>Website settings</h2>
          <section>
            <div className="formats">
              <button aria-pressed={!audio} onClick={() => setAudio(false)}>
                <Film />
                Video
              </button>
              <button aria-pressed={audio} onClick={() => setAudio(true)}>
                <Music2 />
                MP3
              </button>
            </div>
            {audio ? (
              <div className="sampling">Audio only · 192 kbps · Stereo</div>
            ) : (
              <label>
                Maximum height
                <span>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                  >
                    {["360p", "480p", "720p", "1080p"].map((q) => (
                      <option key={q}>{q}</option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </span>
              </label>
            )}
          </section>
        </>
      )}
      <p className="hint">
        {hasSites
          ? "Single public videos only. Site restrictions can limit availability."
          : "Direct files keep their original format and must allow cross-origin requests."}{" "}
        Up to 48 MB per clip or 12 MB per image.
      </p>
      <button
        className="primary"
        disabled={disabled || checking || !links.length || unavailable}
        onClick={() => {
          start(
            links.map((url) => ({
              id: crypto.randomUUID(),
              url,
              ...(siteFor(url)
                ? options
                : {
                    format: "Original",
                    resolution: "Original",
                    quality: "Balanced",
                  }),
            })),
          );
        }}
      >
        <Download />
        {disabled
          ? "Queue busy"
          : links.length > 1
            ? "Download " + links.length + " files"
            : hasSites && audio
              ? "Download MP3"
              : "Download"}
      </button>
      <p className="hint">
        Links stay out of History. Save completed files from Queue.
      </p>
    </>
  );
}
