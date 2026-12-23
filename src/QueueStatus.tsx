import { useEffect, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  ImageIcon,
  Music,
  Pause,
  Play,
  RefreshCcw,
  Square,
  X,
} from "lucide-react";
import { size, time, kind, exportDetails } from "./media";
import {
  categories,
  filters,
  restored,
  statusOf,
  type HistoryPage,
  type Filter,
  type Job,
  type Item,
  type Saved,
  type Stage,
} from "./jobs";
import type { JobManager } from "./useExportQueue";

function liveDetails(state: Stage, format: string) {
  if (state.status === "downloading") {
    return [
      size(state.bytes) + (state.total ? " of " + size(state.total) : ""),
      state.speed && size(Math.round(state.speed)) + "/s",
      state.eta !== undefined && time(state.eta) + " left",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (state.status === "encoding") {
    const eta =
      state.speed && state.duration
        ? Math.ceil((state.duration - state.seconds) / state.speed)
        : undefined;
    return [
      "Encoding " + format,
      time(state.seconds) + " encoded",
      state.speed && state.speed + "×",
      eta !== undefined && eta > 0 && time(eta) + " left",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (state.status === "compressing" && state.attempt)
    return "Compressing · Attempt " + state.attempt;
  const labels = {
    preparing: "Preparing",
    resolving: "Checking link",
    verifying: "Verifying",
    saving: "Saving",
    cancelling: "Cancelling",
    converting: "Processing image",
    compressing: "Compressing",
    paused: "Transfer paused",
  };
  return state.status in labels
    ? labels[state.status as keyof typeof labels]
    : "";
}

type Actions = {
  manager: JobManager;
  folder: string;
  review: () => void;
  edit: (id: string) => void;
  output: (record: Saved, action: "open" | "reveal" | "convert") => void;
  local: Map<string, Item>;
};

function JobRow({
  job,
  actions,
  history = false,
  archive,
  archived,
}: {
  job: Job;
  actions: Actions;
  history?: boolean;
  archive?: (ids: string[]) => void;
  archived?: boolean;
}) {
  const { manager, folder, output, local, edit } = actions;
  const { run, locked, start, cancel, control } = manager;
  const {
    id,
    state,
    operation,
    name,
    format,
    quality,
    resolution,
    inputFormat,
    percent,
  } = job;
  const item = local.get(id);
  const source = item ?? job.source;
  function startOne() {
    if (!source) return;
    actions.review();
    void start([source], folder);
  }
  const remote = operation === "Download";
  const status = statusOf(job);
  const active = categories[status] === "Active";
  const paused = status === "Paused";
  const settings =
    (job.target ? "Limit " + size(job.target) : quality) +
    (format === "MP3" ? "" : " · " + resolution);
  const savings =
    job.originalSize && job.size && state.status === "completed"
      ? Math.floor(100 * (1 - job.size / job.originalSize))
      : undefined;
  const Icon = remote
    ? Download
    : { Video: Film, Audio: Music, Image: ImageIcon }[kind(name) ?? "Video"];
  const supported = !item || !!exportDetails(item.type, item);
  const [details, show] = useState(false);
  const row = useRef<HTMLElement>(null);
  const current = active || paused;
  useEffect(() => {
    if (current) row.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  const title = (
    <>
      <div className="job-icon">
        <Icon size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <strong className="block truncate" title={name}>
          {name}
        </strong>
        <p>
          {operation}
          {job.clipCount ? " · " + job.clipCount + " clips" : ""} ·{" "}
          {inputFormat} → {format}
          {job.size !== undefined && " · " + size(job.size)}
          {savings !== undefined &&
            " · " +
              (savings < 1 ? "<1" : savings) +
              "% smaller than " +
              size(job.originalSize!)}
        </p>
      </div>
    </>
  );
  const pending = locked.has(id) && state.status === "queued";
  return (
    <article
      ref={row}
      className={"job-card" + (remote ? " download-row" : "")}
      data-status={status}
    >
      <div className="flex items-center gap-3">
        {item ? (
          <button
            className="item"
            title="Edit in Converter"
            onClick={() => edit(id)}
          >
            {title}
          </button>
        ) : (
          <div className="item flex items-center">{title}</div>
        )}
        <b className="job-status">
          {status}
          {percent !== undefined && " · " + percent + "%"}
        </b>
      </div>
      <div className={"job " + (active ? "running" : status.toLowerCase())}>
        {current && (
          <>
            <strong>{liveDetails(state, format)}</strong>
            <progress
              aria-label={status}
              max={100}
              value={paused ? (percent ?? 0) : percent}
            />
            <p>
              {settings} · {job.folder}
            </p>
          </>
        )}
        {state.status === "queued" && (
          <>
            {settings}
            {job.folder && " · " + job.folder}
            {!supported && (
              <p className="batch-warning">
                Skipped in batches · Choose a supported format in Converter.
              </p>
            )}
          </>
        )}
        {state.status === "completed" && (
          <>
            <strong>
              {format} saved and verified · {settings}
            </strong>
            <p>{state.output}</p>
            {history && (
              <p>{new Date(state.record.completedAt).toLocaleString()}</p>
            )}
          </>
        )}
        {state.status === "failed" && (
          <>
            <strong>
              {format} {remote ? "download" : "export"} failed
            </strong>
            {details && <p className="error-details">{state.message}</p>}
          </>
        )}
        {state.status === "cancelled" && <p>{state.message}</p>}
      </div>
      <div className="job-actions">
        {state.status === "queued" && source && (
          <button
            disabled={
              pending ? run.stopping : run.busy || !folder || !supported
            }
            title={
              pending
                ? "Move to front of waiting jobs"
                : !folder
                  ? "Choose an output folder"
                  : undefined
            }
            onClick={() => (pending ? void control(job, "next") : startOne())}
          >
            <Play />
            {pending ? "Start next" : "Start"}
          </button>
        )}
        {state.status === "downloading" && (
          <button
            className="pause"
            disabled={run.stopping}
            onClick={() => void control(job, "pause")}
          >
            <Pause />
            Pause
          </button>
        )}
        {paused && (
          <button
            className="resume"
            disabled={run.stopping}
            onClick={() => void control(job, "resume")}
          >
            <Play />
            Resume
          </button>
        )}
        {current && (
          <button
            className="cancel"
            disabled={
              run.stopping ||
              state.status === "saving" ||
              state.status === "cancelling"
            }
            onClick={() => void cancel()}
          >
            <Square />
            Cancel
          </button>
        )}
        {state.status === "completed" && (
          <>
            <button onClick={() => output(state.record, "open")}>
              <ExternalLink />
              Open file
            </button>
            <button onClick={() => output(state.record, "reveal")}>
              <FolderOpen />
              Open containing folder
            </button>
            <button
              className="again"
              onClick={() => output(state.record, "convert")}
            >
              <ArrowRightLeft />
              Convert again
            </button>
          </>
        )}
        {(state.status === "failed" || state.status === "cancelled") &&
          source && (
            <button
              className="retry"
              disabled={run.busy || !folder || !supported}
              onClick={startOne}
            >
              <RefreshCcw />
              Retry
            </button>
          )}
        {state.status === "failed" && (
          <button aria-expanded={details} onClick={() => show(!details)}>
            {details ? "Close" : "View error details"}
          </button>
        )}
        {history && archive && (
          <button className="archive" onClick={() => archive([job.id])}>
            {archived ? "Restore" : "Archive"}
          </button>
        )}
        {!history && !current && (
          <button
            className="remove"
            disabled={pending && run.stopping}
            aria-label={"Remove " + name}
            onClick={() => void manager.remove([job])}
          >
            <X />
            Remove
          </button>
        )}
      </div>
    </article>
  );
}

export function QueueList({
  actions,
  filter,
  select,
  sort,
}: {
  actions: Actions;
  filter: Filter;
  select: (filter: Filter) => void;
  sort: () => void;
}) {
  const { counts, jobs, run, remove, active } = actions.manager;
  const [index, setIndex] = useState(0);
  const all = [...jobs.values()];
  const completed = all.filter((job) => job.state.status === "completed");
  const visible = all.filter(
    (job) => filter === "All" || categories[statusOf(job)] === filter,
  );
  const limit = 25;
  const page = Math.min(
    index,
    Math.max(0, Math.ceil(visible.length / limit) - 1),
  );
  const current = active ? visible.indexOf(active) : -1;
  useEffect(() => {
    if (current >= 0) setIndex(Math.floor(current / limit));
  }, [active?.id, filter, current]);
  return (
    <>
      <section className="queue-tabs" aria-label="Filter jobs">
        {filters.map((f) => (
          <button
            key={f}
            data-filter={f}
            aria-pressed={filter === f}
            onClick={() => {
              setIndex(0);
              select(f);
            }}
          >
            {f} <small>{counts[f]}</small>
          </button>
        ))}
      </section>
      <div className="queue-tools">
        <button onClick={sort} disabled={run.busy || all.length < 2}>
          Sort by name
        </button>
        <button
          className="clear-queue"
          disabled={run.busy || !all.length}
          onClick={() => void remove(all)}
        >
          Clear Queue
        </button>
        <button
          className="clear-completed"
          disabled={!completed.length}
          onClick={() => void remove(completed)}
        >
          Clear Completed
        </button>
      </div>
      <Pages
        page={page}
        limit={limit}
        total={visible.length}
        change={setIndex}
      />
      {visible.slice(page * limit, (page + 1) * limit).map((job) => (
        <JobRow key={job.id} job={job} actions={actions} />
      ))}
      {!visible.length && (
        <p className="empty-list">
          {filter === "All"
            ? "Add files or download a link to start."
            : "No jobs in this view."}
        </p>
      )}
      <p>Removing jobs keeps Converter inputs, saved files and History.</p>
    </>
  );
}

export function Pages({
  page,
  total,
  limit,
  change,
}: {
  page: number;
  total: number;
  limit: number;
  change: (n: number) => void;
}) {
  if (total <= limit) return null;
  return (
    <div className="pager">
      <button disabled={!page} onClick={() => change(page - 1)}>
        Previous
      </button>
      <p>
        {page * limit + 1}–{Math.min(total, (page + 1) * limit)} of {total}
      </p>
      <button
        disabled={(page + 1) * limit >= total}
        onClick={() => change(page + 1)}
      >
        Next
      </button>
    </div>
  );
}

export function HistoryList({ actions }: { actions: Actions }) {
  const { revision } = actions.manager;
  const [term, setTerm] = useState("");
  const [operation, filter] = useState("All");
  const [archived, showArchived] = useState(false);
  const [oldest, sort] = useState(false);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<HistoryPage>();
  const [change, refresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let ignore = false;
    setBusy(true);
    const timer = setTimeout(
      () => {
        window.desktop
          .history({ term, operation, archived, oldest, page })
          .then((rows) => {
            if (!ignore) {
              setResult(rows);
              setError("");
            }
          })
          .catch(() => {
            if (!ignore) setError("Could not load History.");
          })
          .finally(() => {
            if (!ignore) setBusy(false);
          });
      },
      term ? 140 : 0,
    );
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [term, operation, archived, oldest, page, revision, change]);
  async function archive(ids: string[]) {
    if (busy) return;
    setBusy(true);
    try {
      await window.desktop.archive(ids, !archived);
      refresh((value) => value + 1);
    } catch {
      setBusy(false);
      setError("Could not update History. Please retry.");
    }
  }
  return (
    <>
      <p>
        Verified outputs on this device · {result?.total ?? 0}{" "}
        {archived ? "archived" : "in History"}
      </p>
      <section className="history-tools" aria-label="History controls">
        <input
          type="search"
          placeholder="Search files, formats or folders"
          aria-label="Search history"
          value={term}
          maxLength={200}
          onChange={(event) => {
            setTerm(event.target.value);
            setPage(0);
          }}
        />
        <select
          aria-label="Operation"
          value={operation}
          onChange={(event) => {
            filter(event.target.value);
            setPage(0);
          }}
        >
          {["All", "Conversion", "Download", "Compression", "Editing"].map(
            (op) => (
              <option key={op} value={op}>
                {op === "All" ? "All operations" : op}
              </option>
            ),
          )}
        </select>
        <select
          aria-label="Sort by completion"
          value={oldest ? "oldest" : "newest"}
          onChange={(event) => {
            sort(event.target.value === "oldest");
            setPage(0);
          }}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </section>
      <div className="history-actions">
        <button
          aria-pressed={!archived}
          onClick={() => {
            showArchived(false);
            setPage(0);
          }}
        >
          History
        </button>
        <button
          aria-pressed={archived}
          onClick={() => {
            showArchived(true);
            setPage(0);
          }}
        >
          Archived
        </button>
        <button
          className="ml-auto"
          disabled={busy || !result?.records.length}
          onClick={() =>
            result && archive(result.records.map((record) => record.id))
          }
        >
          {archived ? "Restore" : "Archive"} this page
        </button>
      </div>
      {error && (
        <p role="alert" className="batch-warning">
          {error}
        </p>
      )}
      {result && (
        <>
          <Pages {...result} change={setPage} />
          <div aria-busy={busy} inert={busy}>
            {result.records.map((record) => (
              <JobRow
                key={record.id}
                job={restored(record)}
                actions={actions}
                history
                archived={archived}
                archive={archive}
              />
            ))}
            {!result.total && !busy && (
              <p className="empty-list">
                {term || operation !== "All"
                  ? "No matching files."
                  : archived
                    ? "No archived records."
                    : "Completed jobs will appear here."}
              </p>
            )}
          </div>
        </>
      )}
      <p>Archiving is reversible and keeps Queue entries and saved files.</p>
    </>
  );
}

export function QueueIndicator({
  job,
  review,
}: {
  job: Job;
  review: () => void;
}) {
  const status = statusOf(job);
  return (
    <button className="queue-indicator" title="Review queue" onClick={review}>
      <span className="truncate">
        {status} · {job.name}
      </span>
      <progress
        max={100}
        value={status === "Paused" ? (job.percent ?? 0) : job.percent}
        aria-label={status}
      />
      {job.percent !== undefined && job.percent + "%"}
    </button>
  );
}
