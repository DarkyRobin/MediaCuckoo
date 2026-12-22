import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRightLeft,
  Download,
  Shrink,
  Scissors,
  ListVideo,
  History,
  Settings,
  Plus,
  Upload,
  FolderOpen,
  SlidersHorizontal,
  X,
  ArrowRight,
  Music,
  Film,
  ImageIcon,
  RotateCcw,
  Info,
  ListFilter,
} from "lucide-react";
import { kind, kinds, inputs, outputs, size, time, type Kind } from "./media";
import "./style.css";
declare global {
  interface Window {
    desktop: {
      chooseFolder(): Promise<string | null>;
      identity(file: File): string;
      exportMP3(
        file: File,
        quality: string,
        report: (s: string) => void,
      ): Promise<string>;
      cancel(): Promise<void>;
    };
  }
}
type Item = {
  id: string;
  file: File;
  type: Kind;
  format: string;
  quality: string;
  resolution: string;
};
const nav = {
  Convert: ArrowRightLeft,
  Download,
  Compress: Shrink,
  Edit: Scissors,
  Queue: ListVideo,
  History,
  Settings,
};
type Page = keyof typeof nav;
const later = {
  Download: "Download permitted media from a link in Phase 4.",
  Compress: "Set compression targets in Phase 5.",
  Edit: "Trim, crop and merge files in Phase 5.",
  History:
    "Completed conversions will appear here when history is enabled in Phase 6.",
};
const initial = { Video: "MP3", Audio: "MP3", Image: "WEBP" };
const accept = Object.values(inputs)
  .join(" ")
  .split(" ")
  .map((e) => "." + e)
  .join(",");
function Media({ item }: { item: Item }) {
  const { file, type } = item;
  const [meta, setMeta] = useState("Reading metadata…");
  const [url, setUrl] = useState("");
  const Icon = { Audio: Music, Video: Film, Image: ImageIcon }[type];
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  const fail = () => setMeta("Preview unavailable");
  return (
    <>
      <div className="thumb">
        <Icon size={25} />
        {url &&
          (type === "Image" ? (
            <img
              src={url}
              alt=""
              onError={fail}
              onLoad={({ currentTarget: i }) =>
                setMeta(i.naturalWidth + " × " + i.naturalHeight)
              }
            />
          ) : type === "Video" ? (
            <video
              muted
              preload="metadata"
              src={url}
              onError={fail}
              onLoadedMetadata={({ currentTarget: v }) =>
                setMeta(
                  v.videoWidth +
                    " × " +
                    v.videoHeight +
                    " · " +
                    time(v.duration),
                )
              }
            />
          ) : (
            <audio
              preload="metadata"
              src={url}
              onError={fail}
              onLoadedMetadata={(e) =>
                setMeta(
                  time(e.currentTarget.duration) || "Duration unavailable",
                )
              }
            />
          ))}
      </div>
      <div className="flex-1 min-w-0">
        <strong className="block truncate" title={file.name}>
          {file.name}
        </strong>
        <p>
          {size(file.size)} · {meta}
        </p>
        <div className="flex items-center gap-2">
          <small>{file.name.split(".").pop()?.toUpperCase()}</small>
          <ArrowRight size={13} />
          <small className="target">{item.format}</small>
        </div>
      </div>
    </>
  );
}
function Field({
  name,
  value,
  options,
  change,
}: {
  name: string;
  value: string;
  options: string[];
  change: (v: string) => void;
}) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function App() {
  const [page, go] = useState<Page>("Convert");
  const [files, setFiles] = useState<Item[]>([]);
  const [filter, setFilter] = useState("All");
  const [selected, select] = useState("");
  const [folder, setFolder] = useState("");
  const [notice, say] = useState("Local workspace");
  const [drag, setDrag] = useState(false);
  const [match, setMatch] = useState(false);
  const [prefs, setPrefs] = useState<typeof initial>(
    () => JSON.parse(localStorage.getItem("formats") || "null") || initial,
  );
  const picker = useRef<HTMLInputElement>(null);
  const visible = files.filter((f) => filter === "All" || filter === f.type);
  const current = visible.find((f) => f.id === selected) || visible[0];
  const total = size(files.reduce((n, f) => n + f.file.size, 0));
  function add(list: FileList | null) {
    if (!list?.length) return;
    const map = new Map(files.map((f) => [f.id, f]));
    for (const file of Array.from(list)) {
      const type = kind(file.name);
      const id = window.desktop.identity(file);
      if (type && id && !map.has(id) && file.size > 0)
        map.set(id, {
          file,
          type,
          id,
          format: prefs[type],
          quality: "High quality",
          resolution: "Original",
        });
    }
    const count = map.size - files.length;
    say(
      count +
        " added · " +
        (list.length - count) +
        " skipped (duplicate, empty or unsupported)",
    );
    if (count) {
      setFiles([...map.values()]);
      select([...map.keys()].at(-1)!);
      setFilter("All");
      go("Convert");
    }
  }
  function update(
    patch: Partial<Pick<Item, "format" | "quality" | "resolution">>,
  ) {
    setFiles(
      files.map((f) =>
        f === current || (match && f.type === current.type)
          ? { ...f, ...patch }
          : f,
      ),
    );
  }
  async function choose() {
    try {
      const path = await window.desktop.chooseFolder();
      if (path) setFolder(path);
    } catch {
      say("Could not open the folder picker. Try again.");
    }
  }
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const popup = useRef<HTMLDialogElement>(null);
  async function exportMP3() {
    if (!current || busy || !folder || current.format !== "MP3") return;
    setBusy(true);
    setResult("Preparing " + current.file.name);
    popup.current?.showModal();
    try {
      const output = await window.desktop.exportMP3(
        current.file,
        current.quality,
        setResult,
      );
      setResult("Saved and verified · " + output);
    } catch (e) {
      setResult(
        String(e)
          .replace(/^.*?audio:export.*?Error: /, "")
          .slice(-600),
      );
    } finally {
      setBusy(false);
    }
  }
  const queue = page === "Queue";
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!busy) add(e.dataTransfer.files);
      }}
    >
      <header>
        <svg viewBox="0 0 44 44" width="34" height="34" aria-hidden="true">
          <path
            fill="#9366f8"
            d="M5 8L16 14C19 4 32 3 36 12L43 15L36 18C34 29 25 34 15 32L4 41L8 29C3 24 1 15 5 8Z"
          />
          <path fill="#c1a8ff" d="M5 8L22 20L8 29Z" />
          <path fill="#100c19" d="M17 15L29 22L17 29Z" />
          <circle cx="29" cy="12" r="2" fill="white" />
        </svg>
        <b>
          Media<span>Cuckoo</span>
        </b>
        <small className="target">V2</small>
        <p className="ml-auto">Phase 3 &nbsp; / &nbsp; Desktop workspace</p>
      </header>
      <nav>
        {(Object.keys(nav) as Page[]).map((n) => {
          const Icon = nav[n];
          return (
            <button
              key={n}
              className={page === n ? "active" : ""}
              onClick={() => go(n)}
            >
              <Icon size={21} />
              {n}
              {n === "Queue" && files.length > 0 && <em>{files.length}</em>}
            </button>
          );
        })}
      </nav>
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={accept}
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      {page === "Convert" || queue ? (
        <>
          <main>
            <div className="flex items-center justify-between">
              <div>
                <h1>{queue ? "Queue review" : "Converter"}</h1>
                <p>
                  {queue
                    ? "Review the full batch before encoding."
                    : "Prepare video, audio and images in one place."}
                </p>
              </div>
              <button
                className="primary"
                onClick={() => picker.current?.click()}
              >
                <Plus /> Add files
              </button>
            </div>
            {!queue && (
              <>
                <section className="tabs">
                  {["All", ...kinds].map((t) => (
                    <button
                      key={t}
                      className={filter === t ? "chosen" : ""}
                      onClick={() => setFilter(t)}
                    >
                      {t === "All" ? "All files" : t}{" "}
                      <small>
                        {
                          files.filter((f) => t === "All" || t === f.type)
                            .length
                        }
                      </small>
                    </button>
                  ))}
                  <button
                    className="ml-auto"
                    onClick={() => {
                      setFiles([]);
                      setFilter("All");
                    }}
                  >
                    Clear all
                  </button>
                </section>
                <button
                  className={"drop " + (drag ? "over" : "")}
                  onDragOver={() => setDrag(true)}
                  onDragLeave={() => setDrag(false)}
                  onClick={() => picker.current?.click()}
                >
                  <Upload size={46} />
                  <div>
                    Drop files here or <span>browse</span>
                    <p>MP4, MOV, MKV, MP3, WAV, PNG and more</p>
                  </div>
                </button>
              </>
            )}
            <div className="flex justify-between items-center my-5 text-xs text-zinc-400">
              {queue ? files.length : visible.length}{" "}
              {(queue ? files : visible).length === 1 ? "file" : "files"} ·{" "}
              {size(
                (queue ? files : visible).reduce((n, f) => n + f.file.size, 0),
              )}
              <button
                onClick={() =>
                  setFiles(
                    [...files].sort((a, b) =>
                      a.file.name.localeCompare(b.file.name),
                    ),
                  )
                }
              >
                <ListFilter />
                Sort by name
              </button>
            </div>
            {(queue ? files : visible).map((f) => (
              <article
                key={f.id}
                className={f === current && !queue ? "selected" : ""}
              >
                <button
                  className="item"
                  onClick={() => {
                    select(f.id);
                    setFilter("All");
                    go("Convert");
                  }}
                >
                  <Media item={f} />
                  {queue && (
                    <p>
                      {f.quality}
                      <br />
                      {f.resolution}
                    </p>
                  )}
                </button>
                <button
                  aria-label={"Remove " + f.file.name}
                  onClick={() => setFiles(files.filter((x) => x !== f))}
                >
                  <X />
                </button>
              </article>
            ))}
            <p className="flex items-center gap-2 mt-5">
              <Info size={15} />
              {!files.length
                ? "Files stay on this device. Originals are never changed."
                : queue
                  ? "Select a file to edit its output settings."
                  : visible.length
                    ? "Select a file to configure its output."
                    : "No matching media. Choose All files to see the batch."}
            </p>
          </main>
          <aside>
            <div className="flex items-center gap-3">
              <SlidersHorizontal color="#aa8aff" size={19} />
              <h2>{queue ? "Batch summary" : "Output settings"}</h2>
              {current && !queue && (
                <button
                  className="ml-auto"
                  title="Reset output"
                  onClick={() =>
                    update({
                      format: prefs[current.type],
                      resolution: "Original",
                      quality: "High quality",
                    })
                  }
                >
                  <RotateCcw />
                </button>
              )}
            </div>
            <hr />
            {queue ? (
              <p>
                Select a file to open its settings. Export one MP3 at a time
                from the converter.
              </p>
            ) : current ? (
              <div key={current.id}>
                <p className="truncate">{current.file.name}</p>
                <Field
                  name="Output format"
                  value={current.format}
                  options={outputs[current.type]}
                  change={(format) =>
                    update({ format, resolution: "Original" })
                  }
                />
                <Field
                  name="Quality"
                  value={current.quality}
                  options={["High quality", "Balanced", "Smaller file"]}
                  change={(quality) => update({ quality })}
                />
                {!outputs.Audio.includes(current.format) && (
                  <Field
                    name="Resolution"
                    value={current.resolution}
                    options={[
                      "Original",
                      "1920 × 1080",
                      "1280 × 720",
                      "854 × 480",
                    ]}
                    change={(resolution) => update({ resolution })}
                  />
                )}
                <label className="flex gap-2 items-center">
                  <input
                    type="checkbox"
                    checked={match}
                    onChange={(e) => setMatch(e.target.checked)}
                  />
                  Apply changes to all {current.type.toLowerCase()} files
                </label>
              </div>
            ) : (
              <p>
                Add a file or select a different filter to see its format and
                quality options.
              </p>
            )}
            <hr />
            <h3>Destination</h3>
            <button className="folder" onClick={choose} title={folder}>
              <FolderOpen />
              <div className="truncate">{folder || "Choose output folder"}</div>
            </button>
            <div className="mt-auto pt-6">
              {!queue && current && (
                <div className="mb-4">
                  {current.format === "MP3" ? (
                    <>
                      <p className="mb-2">
                        {current.quality === "High quality"
                          ? 320
                          : current.quality === "Balanced"
                            ? 192
                            : 128}{" "}
                        kbps · First audio track
                      </p>
                      <button
                        className="primary w-full"
                        disabled={busy || !folder}
                        onClick={exportMP3}
                      >
                        Export selected MP3
                      </button>
                      {!folder && <p>Choose a folder to enable export.</p>}
                    </>
                  ) : (
                    <p>Choose MP3 for audio or video to export.</p>
                  )}
                </div>
              )}
              <p className="flex justify-between mb-3">
                {files.length} files in batch <strong>{total}</strong>
              </p>
              <button
                className="folder justify-center"
                disabled={!queue && !files.length}
                onClick={() => go(queue ? "Convert" : "Queue")}
              >
                {queue ? "Back to converter" : "Review queue"}
                <ArrowRight />
              </button>
              <p className="text-center mt-3">
                {queue
                  ? "Queue review only"
                  : "Other formats are planning only"}
              </p>
            </div>
          </aside>
        </>
      ) : (
        <main className="wide">
          <h1>{page}</h1>
          {page === "Settings" ? (
            <div className="max-w-md">
              <p>Default formats for newly added files</p>
              {kinds.map((k) => (
                <Field
                  key={k}
                  name={k}
                  value={prefs[k]}
                  options={outputs[k]}
                  change={(v) => {
                    const next = { ...prefs, [k]: v };
                    setPrefs(next);
                    localStorage.setItem("formats", JSON.stringify(next));
                  }}
                />
              ))}
            </div>
          ) : (
            <p>{later[page]}</p>
          )}
          <button className="primary mt-8" onClick={() => go("Convert")}>
            Back to converter
          </button>
        </main>
      )}
      <dialog
        ref={popup}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2>MP3 export</h2>
        <p role="status">{result}</p>
        {busy ? (
          <button className="folder" onClick={() => window.desktop.cancel()}>
            Cancel export
          </button>
        ) : (
          <button className="primary" onClick={() => popup.current?.close()}>
            Close
          </button>
        )}
      </dialog>
      <footer role="status">
        <i />
        {notice}
        <div className="ml-auto">MediaCuckoo &nbsp; 0.3.0</div>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
