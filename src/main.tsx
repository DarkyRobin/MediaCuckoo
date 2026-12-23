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
  ArrowRight,
  RotateCcw,
  Info,
  ListFilter,
} from "lucide-react";
import {
  kind,
  kinds,
  inputs,
  outputs,
  size,
  defaultFormats,
  exportDetails,
  qualities,
  resolutions,
} from "./media";
import { BatchSummary } from "./BatchSummary";
import { FileRow } from "./FileRow";
import type { Item, LinkItem, Saved, Filter } from "./jobs";
import { HistoryList, QueueList, QueueIndicator, Pages } from "./QueueStatus";
import { useExportQueue } from "./useExportQueue";
import { DownloadPage, initialDraft } from "./DownloadPage";
import { Field } from "./Field";
import { MediaWorkspace } from "./MediaWorkspace";
import { newDraft, resetEdits, type Draft } from "./workspace";
import "./style.css";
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
const accept = Object.values(inputs)
  .join(" ")
  .split(" ")
  .map((e) => "." + e)
  .join(",");
function App() {
  const [page, setPage] = useState<Page>("Convert");
  const [focusQueue, focus] = useState(0);
  const [queueFilter, setQueueFilter] = useState<Filter>("All");
  const previous = useRef<Page[]>([]);
  function go(next: Page) {
    if (next === "Queue") setQueueFilter("All");
    if (page === next) return;
    previous.current.push(page);
    setPage(next);
  }
  useEffect(() => {
    function back(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat || event.defaultPrevented)
        return;
      const last = previous.current.pop();
      if (last) setPage(last);
    }
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, []);
  const [compression, setCompression] = useState(newDraft);
  const [editing, setEditing] = useState(newDraft);
  const workspace = page === "Compress" ? compression : editing;
  const setWorkspace = page === "Compress" ? setCompression : setEditing;
  const [files, setFiles] = useState<Item[]>([]);
  const [draft, setDraft] = useState(initialDraft);
  const [filter, setFilter] = useState("All");
  const [selected, select] = useState("");
  const [folder, setFolder] = useState("");
  const [notice, say] = useState("Local workspace");
  const [drag, setDrag] = useState(false);
  const [match, setMatch] = useState(false);
  const [prefs, setPrefs] = useState(() =>
    defaultFormats(localStorage.getItem("formats")),
  );
  const picker = useRef<HTMLInputElement>(null);
  const manager = useExportQueue(say, (items, destination) => {
    if (destination) setFolder((previous) => previous || destination);
    if (items.length) setFiles((previous) => [...items, ...previous]);
  });
  const { jobs, counts, run, locked, active, start, cancel, detach, stage } =
    manager;
  const queueCount = counts.badge;
  const local = new Map(files.map((item) => [item.id, item]));
  const participants = files.filter((item) => jobs.has(item.id));
  const hasDownloads = Array.from(jobs.values()).some(
    (job) => job.operation === "Download",
  );
  function edit(id: string) {
    select(id);
    setFilter("All");
    go("Convert");
  }
  async function output(record: Saved, action: "open" | "reveal" | "convert") {
    try {
      await window.desktop.access(
        record.id,
        action === "convert" ? "check" : action,
      );
      if (action !== "convert") return;
      const name = record.output.split(/[\\/]/).pop()!;
      const type = kind(name);
      if (!type) throw Error();
      const id = "output-" + record.id;
      const item = local.get(id) ?? {
        id,
        file: { outputId: record.id, name, size: record.size ?? 0 },
        type,
        format: prefs[type],
        quality: "High quality",
        resolution: "Original",
      };
      if (!local.has(id))
        setFiles((previous) =>
          previous.some((f) => f.id === id) ? previous : [...previous, item],
        );
      if (!jobs.has(id)) stage([item]);
      edit(id);
    } catch {
      say(
        "Cannot access this output. Check that it still exists and has an associated app.",
      );
    }
  }
  function sort() {
    setFiles([...files].sort((a, b) => a.file.name.localeCompare(b.file.name)));
    manager.sort();
  }
  const actions = {
    manager,
    local,
    folder,
    edit,
    output,
    review: () => go("Queue"),
  };
  const visible = files.filter((f) => filter === "All" || filter === f.type);
  const current = visible.find((f) => f.id === selected) || visible[0];
  const perPage = 25;
  const filePage = current ? Math.floor(visible.indexOf(current) / perPage) : 0;
  const details = current && exportDetails(current.type, current);
  const sizedOutput = current && !outputs.Audio.includes(current.format);
  const ready = participants.filter((f) => !!exportDetails(f.type, f));
  const summaryFiles = page === "Queue" ? participants : files;
  const total = size(summaryFiles.reduce((n, f) => n + f.file.size, 0));
  function addClips(list: File[], draft: Draft) {
    const clips = new Map(draft.clips.map((c) => [c.id, c]));
    for (const file of list) {
      const id = window.desktop.identity(file);
      const type = kind(file.name);
      if (id && type && file.size && !clips.has(id))
        clips.set(id, { id, file, type, ...resetEdits() });
    }
    const count = clips.size - draft.clips.length;
    say(
      count +
        " added · " +
        (list.length - count) +
        " skipped (duplicate, empty or unsupported)",
    );
    if (count)
      setWorkspace({
        ...draft,
        clips: [...clips.values()],
        selected: draft.selected || [...clips.keys()][0],
      });
  }
  const imports = files.flatMap((item) =>
    item.file instanceof File ? [item.file] : [],
  );
  function add(list: FileList | null) {
    if (!list?.length) return;
    if (page === "Compress" || page === "Edit")
      return addClips(Array.from(list), workspace);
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
      stage([...map.values()].slice(files.length));
      setFiles([...map.values()]);
      select([...map.keys()].at(-1)!);
      setFilter("All");
      go("Convert");
    }
  }
  function update(
    patch: Partial<Pick<Item, "format" | "quality" | "resolution">>,
  ) {
    const updated = files.map((f) =>
      !locked.has(f.id) && (f === current || (match && f.type === current.type))
        ? { ...f, ...patch }
        : f,
    );
    manager.updateOptions(updated);
    setFiles(updated);
  }
  async function choose() {
    try {
      const path = await window.desktop.chooseFolder();
      if (path) setFolder(path);
    } catch {
      say("Could not open the folder picker. Try again.");
    }
  }
  function exportSelected() {
    if (!current || run.busy || !folder || !details) return;
    void start([current], folder);
    go("Queue");
  }
  function startDownloads(items: LinkItem[]) {
    if (run.busy || !folder || !items.length) return;
    setDraft({ ...draft, text: "" });
    void start(items, folder);
    go("Queue");
  }
  const queue = page === "Queue";
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        add(e.dataTransfer.files);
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
        <p className="ml-auto">Local processing &nbsp; / &nbsp; Desktop workspace</p>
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
              {n === "Queue" && queueCount > 0 && <em>{queueCount}</em>}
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
      {page === "Compress" || page === "Edit" ? (
        <MediaWorkspace
          key={page}
          page={page}
          draft={workspace}
          setDraft={setWorkspace}
          busy={run.busy}
          folder={folder}
          choose={choose}
          browse={() => picker.current?.click()}
          fromConverter={
            imports.length ? () => addClips(imports, workspace) : undefined
          }
          start={(items) => {
            void start(items, folder);
            go("Queue");
          }}
        />
      ) : page === "Download" ? (
        <DownloadPage
          draft={draft}
          setDraft={setDraft}
          folder={folder}
          choose={choose}
          busy={run.busy}
          start={startDownloads}
          review={() => go("Queue")}
        />
      ) : page === "Convert" || queue ? (
        <>
          <main>
            <div className="flex items-center justify-between">
              <div>
                <h1>{queue ? "Review queue" : "Converter"}</h1>
                <p>
                  {queue
                    ? "Track downloads and review local exports."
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
                    disabled={run.busy}
                    onClick={() => {
                      detach(files.map((f) => f.id));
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
            {queue ? (
              <QueueList
                key={focusQueue}
                actions={actions}
                filter={queueFilter}
                select={setQueueFilter}
                sort={sort}
              />
            ) : (
              <>
                <div className="flex justify-between items-center my-5 text-xs text-zinc-400">
                  {visible.length} {visible.length === 1 ? "file" : "files"} ·{" "}
                  {size(visible.reduce((n, f) => n + f.file.size, 0))}
                  <button
                    disabled={run.busy && run.ids.length > 1}
                    onClick={sort}
                  >
                    <ListFilter />
                    Sort by name
                  </button>
                </div>
                <Pages
                  page={filePage}
                  limit={perPage}
                  total={visible.length}
                  change={(p) => select(visible[p * perPage].id)}
                />
                {visible
                  .slice(filePage * perPage, (filePage + 1) * perPage)
                  .map((f) => (
                    <FileRow
                      key={f.id}
                      item={f}
                      selected={f === current}
                      locked={locked.has(f.id)}
                      edit={() => edit(f.id)}
                      remove={() => {
                        detach([f.id]);
                        setFiles(files.filter((x) => x !== f));
                      }}
                    />
                  ))}
                <p className="flex items-center gap-2 mt-5">
                  <Info size={15} />
                  {!files.length
                    ? "Files stay on this device. Originals are never changed."
                    : visible.length
                      ? "Select a file to configure its output."
                      : "No matching media. Choose All files to see the batch."}
                </p>
              </>
            )}
          </main>
          <aside
            className={
              queue ? "queue-summary" : sizedOutput ? "sized-settings" : ""
            }
          >
            <div className="flex items-center gap-3">
              <SlidersHorizontal color="#aa8aff" size={19} />
              <h2>{queue ? "Batch summary" : "Output settings"}</h2>
              {current && !queue && (
                <button
                  className="ml-auto"
                  title="Reset output"
                  disabled={locked.has(current.id)}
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
              <BatchSummary
                downloadsOnly={hasDownloads && !participants.length}
                run={run}
                jobs={jobs}
                ready={ready}
                skipped={participants.length - ready.length}
                folder={folder}
                start={(items, folder) => {
                  setQueueFilter("All");
                  void start(items, folder);
                }}
                stop={() => void cancel(true)}
              />
            ) : current ? (
              <fieldset key={current.id} disabled={locked.has(current.id)}>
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
                  options={qualities}
                  change={(quality) => update({ quality })}
                />
                {!outputs.Audio.includes(current.format) && (
                  <Field
                    name="Resolution limit"
                    value={current.resolution}
                    options={resolutions}
                    change={(resolution) => update({ resolution })}
                  />
                )}
                <label className="flex gap-2 items-center">
                  <input
                    type="checkbox"
                    checked={match}
                    onChange={(e) => setMatch(e.target.checked)}
                  />
                  Apply to all {current.type.toLowerCase()} files
                  {run.busy && " outside the current run"}
                </label>
              </fieldset>
            ) : (
              <p>
                Add a file or select a different filter to see its format and
                quality options.
              </p>
            )}
            <hr />
            <h3>{run.busy ? "Next export destination" : "Destination"}</h3>
            <button className="folder" onClick={choose} title={folder}>
              <FolderOpen />
              <div className="truncate">{folder || "Choose output folder"}</div>
            </button>
            <div className="mt-auto pt-6">
              {!queue && current && (
                <div className="mb-4">
                  {details ? (
                    <>
                      <p className="mb-2">
                        {details}
                        {current.type === "Image" &&
                          /\.(gif|webp|tiff?|avif|png)$/i.test(
                            current.file.name,
                          ) &&
                          " · First frame"}
                      </p>
                      <button
                        className="primary w-full"
                        disabled={run.busy || !folder}
                        onClick={exportSelected}
                      >
                        Export selected {current.format}
                      </button>
                      {!folder && <p>Choose a folder to enable export.</p>}
                    </>
                  ) : (
                    <p>
                      {current.type === "Video"
                        ? "Choose MP4, MKV, MOV, WEBM or MP3 to export."
                        : current.type === "Audio"
                          ? "Choose MP3 to export audio."
                          : "Choose a supported image format."}
                    </p>
                  )}
                </div>
              )}
              {!!summaryFiles.length && (
                <p className="flex justify-between mb-3">
                  {summaryFiles.length} local{" "}
                  {summaryFiles.length === 1 ? "file" : "files"}{" "}
                  <strong>{total}</strong>
                </p>
              )}
              {queue && hasDownloads && (
                <button className="folder" onClick={() => go("Download")}>
                  <Download /> Add more links
                </button>
              )}
              {!queue && files.length > participants.length && (
                <button
                  className="folder justify-center"
                  onClick={() => {
                    stage(files.filter((item) => !jobs.has(item.id)));
                    go("Queue");
                  }}
                >
                  <Plus /> Add back to queue (
                  {files.length - participants.length})
                </button>
              )}
              <button
                className="folder justify-center"
                disabled={!queue && !counts.All}
                onClick={() => go(queue ? "Convert" : "Queue")}
              >
                {queue ? "Back to converter" : "Review queue"}
                <ArrowRight />
              </button>
              {!queue && run.busy && (
                <p className="text-center mt-3">
                  Manage the active export in Queue
                </p>
              )}
            </div>
          </aside>
        </>
      ) : (
        <main className="wide">
          <h1>{page}</h1>
          {page === "History" ? (
            <HistoryList actions={actions} />
          ) : (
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
          )}
          <button className="primary mt-8" onClick={() => go("Convert")}>
            Back to converter
          </button>
        </main>
      )}
      <footer role="status">
        <i />
        <div className="truncate">
          {manager.storageWarning
            ? "Storage issue · Queue or History changes may be session-only"
            : notice}
        </div>
        {active && (
          <QueueIndicator
            job={active}
            review={() => {
              go("Queue");
              if (page === "Queue") focus((n) => n + 1);
            }}
          />
        )}
        <div className="ml-auto shrink-0">MediaCuckoo &nbsp; 0.3.0</div>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
