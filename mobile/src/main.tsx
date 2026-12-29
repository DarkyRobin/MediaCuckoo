import { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  History,
  Check,
  ChevronDown,
  Download,
  ImagePlus,
  Images,
  Music2,
  Film,
  ListVideo,
  MinusCircle,
  Repeat2,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import logo from "../../packaging/icon.svg";
import { qualities, resolutions, size } from "../../src/media";
import { statusOf, type Job, type Item } from "../../src/jobs";
import { useExportQueue } from "../../src/useExportQueue";
import { videoFormats } from "./processing";
import { DownloadPage } from "./DownloadPage";
import { listenForShare } from "./sites";
import { Tools, defaults, taskFor, HistoryPage } from "./tools";
import { backend, save, native, outputs, ready } from "./backend";
import { audioFormats, mediaKind, bitrate } from "./audio";
import { mime } from "./image";
import "./style.css";

type Mode = "Images" | "Audio" | "Video";
type Page = "convert" | "download" | "queue" | "history";
function Preview({ blob }: { blob: Blob }) {
  const [src, set] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    set(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  if (blob.type.startsWith("video/"))
    return (
      <video
        controls
        playsInline
        preload="none"
        aria-label="Preview video"
        src={src}
      />
    );
  if (blob.type.startsWith("audio/"))
    return (
      <audio aria-label="Preview audio" controls preload="none" src={src} />
    );
  return <img className="thumb" src={src} alt="" />;
}
function Choice({
  label,
  value,
  values,
  onChange,
}: {
  label: string;
  value: string;
  values: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {values.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <ChevronDown size={16} />
      </span>
    </label>
  );
}
function App() {
  const [page, setPage] = useState<Page>("convert");
  const previous = useRef<Page>("convert");
  const queue = page === "queue";
  const [mode, setMode] = useState<Mode>("Images");
  const audio = mode === "Audio",
    video = mode === "Video";
  const [drafts, setDrafts] = useState<Record<Mode, File[]>>({
    Images: [],
    Audio: [],
    Video: [],
  });
  const files = drafts[mode];
  const setFiles = (list: File[]) => setDrafts({ ...drafts, [mode]: list });
  const [tools, setTools] = useState({
    Images: defaults,
    Audio: defaults,
    Video: defaults,
  });
  const tool = tools[mode];
  const [videoFormat, setVideoFormat] = useState("MP4");
  const [videoSize, setVideoSize] = useState("Original");
  const [videoQuality, setVideoQuality] = useState("Balanced");
  const [audioFormat, setAudioFormat] = useState("MP3");
  const [audioQuality, setAudioQuality] = useState("Balanced");
  const [format, setFormat] = useState("WEBP");
  const [resolution, setResolution] = useState("Original");
  const [quality, setQuality] = useState("Balanced");
  const [message, say] = useState("");
  const [links, setLinks] = useState("");
  const [saving, setSaving] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  const q = useExportQueue(say, () => {}, backend);
  const jobs = [...q.jobs.values()];
  const completed = jobs.filter((j) => j.state.status === "completed");
  const busy = q.run.busy;
  const count =
    jobs.length + Object.values(drafts).reduce((n, list) => n + list.length, 0);
  const selected = video ? videoFormat : audio ? audioFormat : format;
  function go(next: boolean | Page) {
    const target =
      typeof next === "boolean" ? (next ? "queue" : "convert") : next;
    if (page !== target) previous.current = page;
    say("");
    setPage(target);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const back = (event: KeyboardEvent) => {
      if (event.key === "Escape") go(previous.current);
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [page]);
  useEffect(
    () =>
      listenForShare((text) => {
        if (!text) {
          say("Share a public HTTPS link.");
          return;
        }
        say("");
        setLinks(text);
        setPage("download");
        window.scrollTo(0, 0);
      }),
    [],
  );
  function add(chosen: File[]) {
    const next = [...files, ...chosen];
    if (!chosen.length) return;
    if (video && chosen.some((f) => !f.size || mediaKind(f) !== "Video")) {
      say("Choose MP4, MOV, M4V, MKV or WebM video.");
      return;
    }
    if (audio && chosen.some((f) => !mediaKind(f) || !f.size)) {
      say("Choose a supported audio file or video with sound.");
      return;
    }
    if (
      !audio &&
      !video &&
      chosen.some(
        (f) =>
          !Object.values(mime).includes(f.type) ||
          !f.size ||
          f.size > 16 * 1024 * 1024,
      )
    ) {
      say("Choose JPG, PNG or WebP images up to 16 MB each.");
      return;
    }
    if (
      count + chosen.length > 8 ||
      (!audio &&
        !video &&
        next.reduce((n, f) => n + f.size, 0) > 40 * 1024 * 1024)
    ) {
      say(
        "Keep up to 8 files across Convert and Queue. Image batches allow 40 MB.",
      );
      return;
    }
    say("");
    setFiles(next);
  }
  function run() {
    try {
      if (tool.mode === "Compress" && ["WAV", "PNG"].includes(selected))
        throw Error("Choose MP3, WebP or JPG for compression.");
      const batch: Item[] = files.map((file) => ({
        id: crypto.randomUUID(),
        type: video ? "Video" : audio ? mediaKind(file)! : "Image",
        file,
        format: selected,
        task: taskFor(tool, file, video),
        quality: video ? videoQuality : audio ? audioQuality : quality,
        resolution: video ? videoSize : audio ? "Original" : resolution,
      }));
      setFiles([]);
      go(true);
      void q.start(batch, "Queue");
    } catch (error) {
      say((error as Error).message);
    }
  }
  async function download(job: Job) {
    setSaving(job.id);
    try {
      say(await save(job.id, job.name));
    } catch {
      say("Could not save. Check available space and try again.");
    } finally {
      setSaving("");
    }
  }
  return (
    <>
      <header>
        <img src={logo} alt="" />
        <b>
          Media<span>Cuckoo</span>
        </b>
        <small>
          <i />
          {page === "download" || q.active?.operation === "Download"
            ? "HTTPS"
            : "On device"}
        </small>
      </header>
      <main>
        {q.storageWarning && (
          <p role="alert">
            Device storage is unavailable or full. Save results before closing.
            Some changes may not persist.
          </p>
        )}
        {!ready ? (
          <p>Restoring Queue…</p>
        ) : page === "history" ? (
          <HistoryPage revision={q.revision} />
        ) : page === "download" ? (
          <DownloadPage
            text={links}
            change={setLinks}
            disabled={busy || !ready}
            say={say}
            start={(items) => {
              if (count + items.length > 8) {
                say("Keep up to 8 items across Convert and Queue.");
                return;
              }
              go(true);
              setLinks("");
              void q.start(items, "Queue");
            }}
          />
        ) : queue ? (
          <>
            <div className="title">
              <h1>Review Queue</h1>
              {completed.length > 0 && (
                <button
                  className="clear"
                  disabled={!!saving}
                  onClick={() => {
                    say("");
                    void q.remove(completed);
                  }}
                >
                  Clear completed
                </button>
              )}
            </div>
            <p>
              {jobs.length
                ? "Save results before clearing. Pick inputs over 128 MB again if interrupted."
                : "Your conversions will appear here."}
            </p>
            {!jobs.length && (
              <button className="pick" onClick={() => go(false)}>
                {video ? <Film /> : audio ? <Music2 /> : <Images />}
                {video
                  ? "Choose videos"
                  : audio
                    ? "Choose media"
                    : "Choose images"}
              </button>
            )}
            {jobs.map((job) => {
              const status = statusOf(job);
              const done = status === "Completed";
              const active = q.active?.id === job.id;
              const source = job.source;
              const preview = outputs.get(job.id);
              const out =
                job.state.status === "completed"
                  ? job.state.record.format
                  : job.format;
              const sound = audioFormats.includes(out),
                movie = videoFormats.includes(out);
              const progress =
                job.state.status === "downloading" ? job.state : undefined;
              return (
                <article key={job.id} data-status={status}>
                  <div className="row">
                    {movie ? (
                      <Film />
                    ) : sound ? (
                      <Music2 />
                    ) : preview ? (
                      <Preview blob={preview} />
                    ) : (
                      <Images />
                    )}
                    <div className="info">
                      <strong>{job.name}</strong>
                      <small>
                        {job.operation} · {job.inputFormat} → {out} ·{" "}
                        {size(progress?.bytes ?? job.size ?? 0)}
                        {job.format === "MP3" &&
                          job.operation !== "Download" &&
                          " · " + bitrate(job.quality) + " kbps"}
                      </small>
                    </div>
                    <em>
                      {done && <Check size={14} />}
                      {active && job.state.status === "saving"
                        ? "Saving"
                        : active && job.state.status === "cancelling"
                          ? "Cancelling"
                          : active && job.state.status === "verifying"
                            ? "Verifying"
                            : status}
                      {active &&
                        (job.state.status === "encoding" || !!progress) &&
                        job.percent !== undefined &&
                        " " + job.percent + "%"}
                    </em>
                  </div>
                  {active && (
                    <progress
                      max={100}
                      value={
                        job.state.status === "encoding" || !!progress
                          ? job.percent
                          : undefined
                      }
                      aria-label="Converting"
                    />
                  )}
                  {(sound || movie) && preview && <Preview blob={preview} />}
                  {progress?.speed && (
                    <small>
                      {size(progress.speed)}/s{" "}
                      {progress.eta !== undefined
                        ? " · " + Math.ceil(progress.eta) + "s left"
                        : ""}
                    </small>
                  )}
                  {job.target && <small>Target {size(job.target)}</small>}
                  {job.state.status === "failed" && (
                    <p role="alert">{job.state.message}</p>
                  )}
                  <div className="actions">
                    {done && (
                      <button
                        className="accent"
                        disabled={!!saving}
                        onClick={() => download(job)}
                      >
                        <Download />
                        {saving === job.id
                          ? "Saving…"
                          : native
                            ? movie
                              ? "Save to Movies"
                              : sound
                                ? "Save to Music"
                                : "Save to Pictures"
                            : "Download"}
                      </button>
                    )}
                    {source &&
                      (status === "Failed" || status === "Cancelled") && (
                        <button
                          disabled={busy}
                          onClick={() => q.start([source], "Queue")}
                        >
                          <RotateCcw />
                          Retry
                        </button>
                      )}
                    {status === "Queued" && (
                      <button onClick={() => q.control(job, "next")}>
                        Run next
                      </button>
                    )}
                    {active ? (
                      <button
                        disabled={
                          job.state.status === "saving" ||
                          job.state.status === "cancelling"
                        }
                        onClick={() => q.cancel()}
                      >
                        <MinusCircle />
                        Cancel
                      </button>
                    ) : (
                      <button
                        disabled={!!saving}
                        onClick={() => {
                          say("");
                          void q.remove([job]);
                        }}
                      >
                        <Trash2 />
                        Remove
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </>
        ) : (
          <>
            <div className="modes" role="group" aria-label="Conversion type">
              <button
                aria-pressed={mode === "Images"}
                onClick={() => {
                  say("");
                  setMode("Images");
                }}
              >
                <Images />
                Images
              </button>
              <button
                aria-pressed={video}
                onClick={() => {
                  say("");
                  setMode("Video");
                }}
              >
                <Film />
                Video
              </button>
              <button
                aria-pressed={audio}
                onClick={() => {
                  say("");
                  setMode("Audio");
                }}
              >
                <Music2 />
                Audio
              </button>
            </div>
            <h1>
              {video
                ? "Convert video"
                : audio
                  ? "Convert audio"
                  : "Convert images"}
            </h1>
            <p>
              {video
                ? "Resize, trim or compress a local clip."
                : audio
                  ? "Convert a recording or extract sound from video."
                  : "Change format or resize photos offline."}
            </p>
            {audio && (
              <input
                hidden
                ref={videoPicker}
                type="file"
                accept="video/*"
                multiple
                onChange={(e) => {
                  add(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            )}

            <input
              hidden
              ref={picker}
              type="file"
              accept={
                video
                  ? "video/*"
                  : audio
                    ? "audio/*"
                    : "image/jpeg,image/png,image/webp"
              }
              multiple
              onChange={(e) => {
                add(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            {files.map((f, i) => (
              <div className="file row" key={i}>
                {audio || video ? (
                  mediaKind(f) === "Video" ? (
                    <Film />
                  ) : (
                    <Music2 />
                  )
                ) : (
                  <Preview blob={f} />
                )}
                <div className="info">
                  <strong>{f.name}</strong>
                  <small>{size(f.size)}</small>
                </div>
                <button
                  aria-label={"Remove " + f.name}
                  onClick={() => {
                    say("");
                    setFiles(files.filter((_, index) => index !== i));
                  }}
                >
                  <X />
                </button>
              </div>
            ))}
            {video ? (
              <button
                className={"pick " + (files.length ? "compact" : "")}
                onClick={() => picker.current?.click()}
              >
                <Film />
                {files.length ? "Add videos" : "Choose videos"}
                {!files.length && <small>MP4, MOV, M4V, MKV or WebM</small>}
              </button>
            ) : audio ? (
              <div className="audio-pickers">
                <button
                  className="pick"
                  onClick={() => picker.current?.click()}
                >
                  <Music2 />
                  Add audio
                </button>
                <button
                  className="pick"
                  onClick={() => videoPicker.current?.click()}
                >
                  <Film />
                  Add video
                </button>
              </div>
            ) : (
              <button
                className={"pick " + (files.length ? "compact" : "")}
                onClick={() => picker.current?.click()}
              >
                <ImagePlus />
                {files.length ? "Add images" : "Choose images"}
                {!files.length && (
                  <small>JPG, PNG or WebP · Up to 8 images</small>
                )}
              </button>
            )}
            <h2>Output settings</h2>
            <section>
              <div className="formats">
                {(video
                  ? videoFormats
                  : audio
                    ? audioFormats
                    : Object.keys(mime)
                ).map((f) => (
                  <button
                    key={f}
                    aria-pressed={selected === f}
                    onClick={() =>
                      video
                        ? setVideoFormat(f)
                        : audio
                          ? setAudioFormat(f)
                          : setFormat(f)
                    }
                  >
                    {f === "WEBP" ? "WebP" : f === "WEBM" ? "WebM" : f}
                  </button>
                ))}
              </div>
              {audio ? (
                <>
                  {audioFormat === "MP3" && (
                    <Choice
                      label="Bitrate"
                      value={bitrate(audioQuality) + " kbps"}
                      values={qualities.map((q) => bitrate(q) + " kbps")}
                      onChange={(v) =>
                        setAudioQuality(
                          qualities.find((q) => bitrate(q) + " kbps" === v)!,
                        )
                      }
                    />
                  )}
                  <div className="sampling">
                    Stereo · 44.1 kHz ·{" "}
                    {audioFormat === "MP3" ? "MP3" : "16-bit PCM"}
                  </div>
                </>
              ) : (
                <>
                  {((video && tool.mode !== "Compress") ||
                    (!video && format !== "PNG")) && (
                    <Choice
                      label="Quality"
                      value={video ? videoQuality : quality}
                      values={qualities}
                      onChange={video ? setVideoQuality : setQuality}
                    />
                  )}
                  <Choice
                    label="Resolution"
                    value={video ? videoSize : resolution}
                    values={resolutions}
                    onChange={video ? setVideoSize : setResolution}
                  />
                </>
              )}
            </section>
            <Tools
              tool={tool}
              kind={mode}
              format={selected}
              set={(value) => setTools({ ...tools, [mode]: value })}
            />
            <p className="hint">
              {video
                ? (selected === "MP4" ? "H.264 · AAC" : "VP8 · Opus") +
                  " · Up to 48 MB. Codec support varies."
                : audio
                  ? "Primary audio track only. Up to 48 MB per result."
                  : format === "JPG"
                    ? "Transparent areas become white."
                    : format === "PNG"
                      ? "Lossless image with transparency."
                      : "Keeps transparency. Quality affects file size."}
            </p>
            <button
              className="primary"
              disabled={busy || !ready || !files.length}
              onClick={run}
            >
              {busy
                ? "Processing…"
                : tool.mode +
                  " " +
                  (files.length
                    ? files.length + " file" + (files.length > 1 ? "s" : "")
                    : mode.toLowerCase())}
              <ArrowRight />
            </button>
          </>
        )}
      </main>
      <footer>
        {message && (
          <div role="status">
            {message}
            <button aria-label="Dismiss" onClick={() => say("")}>
              <X />
            </button>
          </div>
        )}
        {busy && (
          <button className="live" onClick={() => go(true)}>
            <progress />
            Processing · {q.counts.badge} left
          </button>
        )}
        <nav>
          <button aria-pressed={page === "convert"} onClick={() => go(false)}>
            <Repeat2 />
            Convert
          </button>
          <button
            aria-pressed={page === "download"}
            onClick={() => go("download")}
          >
            <Download />
            Download
          </button>
          <button
            aria-pressed={page === "history"}
            onClick={() => go("history")}
          >
            <History />
            History
          </button>
          <button aria-pressed={queue} onClick={() => go(true)}>
            <ListVideo />
            Queue {!!q.counts.badge && <b>{q.counts.badge}</b>}
          </button>
        </nav>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
