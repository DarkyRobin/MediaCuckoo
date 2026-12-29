import { useState, useEffect } from "react";
import { Trash2 } from "lucide-react";
import type { Task, Saved } from "../../src/jobs";
import { size } from "../../src/media";

import { history, clearHistory } from "./storage";

export const defaults = {
  mode: "Convert",
  percent: "75",
  start: "0",
  end: "",
  crop: "0",
  mute: false,
};
type Settings = typeof defaults;
export function taskFor(
  tool: Settings,
  file: File,
  video: boolean,
): Task | undefined {
  if (tool.mode === "Compress") {
    const target = Math.floor((file.size * Number(tool.percent)) / 100);
    if (!Number.isSafeInteger(target) || target < 1 || target >= file.size)
      throw Error("Choose a target from 1 to 99 percent.");
    return { mode: "compress", target };
  }
  if (tool.mode !== "Edit") return;
  const start = Number(tool.start),
    end = tool.end.trim() ? Number(tool.end) : null;
  const edge = video ? Number(tool.crop) : 0;
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    (end !== null && (!Number.isFinite(end) || end <= start))
  )
    throw Error("End must be later than start.");
  if (!Number.isSafeInteger(edge) || edge < 0)
    throw Error("Use a whole number of pixels.");
  if (!start && !end && !edge && !(video && tool.mute))
    throw Error("Choose an edit first.");
  return {
    mode: "edit",
    start,
    end,
    mute: video && tool.mute,
    crop: edge
      ? { left: edge, right: edge, top: edge, bottom: edge }
      : undefined,
  };
}
export function Tools({
  tool,
  set,
  kind,
  format,
}: {
  tool: Settings;
  set: (s: Settings) => void;
  kind: string;
  format: string;
}) {
  const video = kind === "Video";
  const modes =
    kind === "Images"
      ? ["Convert", "Compress"]
      : ["Convert", "Compress", "Edit"];
  const number = (
    field: "start" | "end" | "crop" | "percent",
    title: string,
  ) => (
    <label>
      {title}
      <input
        className="number"
        type="number"
        min={field === "percent" ? 1 : 0}
        max={field === "percent" ? 99 : undefined}
        step={field === "end" || field === "start" ? 0.1 : 1}
        value={tool[field]}
        placeholder={field === "end" ? "Full clip" : "0"}
        onChange={(e) => set({ ...tool, [field]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="tools">
      <div className="formats">
        {modes.map((mode) => (
          <button
            key={mode}
            aria-pressed={tool.mode === mode}
            onClick={() => set({ ...tool, mode })}
          >
            {mode}
          </button>
        ))}
      </div>
      {tool.mode === "Compress" && (
        <>
          {number("percent", "Maximum % of original")}
          <p className="hint">
            {format === "WAV"
              ? "Use MP3 for audio compression."
              : format === "PNG"
                ? "Use WebP or JPG for compression."
                : "Results above this limit will be rejected."}
          </p>
        </>
      )}
      {tool.mode === "Edit" && (
        <>
          {number("start", "Start (seconds)")}
          {number("end", "End (seconds)")}
          {video && (
            <>
              {number("crop", "Crop each edge (px)")}
              <label>
                Mute soundtrack
                <input
                  type="checkbox"
                  checked={tool.mute}
                  onChange={(e) => set({ ...tool, mute: e.target.checked })}
                />
              </label>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function HistoryPage({ revision }: { revision: number }) {
  const [items, set] = useState<Saved[]>([]),
    [error, fail] = useState(false),
    [more, show] = useState(20),
    [confirm, ask] = useState(false);
  useEffect(() => {
    let current = true;
    history()
      .then((rows) => {
        if (current) {
          set(rows);
          fail(false);
        }
      })
      .catch(() => fail(true));
    return () => {
      current = false;
    };
  }, [revision]);
  return (
    <>
      <div className="title">
        <h1>History</h1>
        {!!items.length && (
          <button className="clear" onClick={() => ask(!confirm)}>
            {confirm ? "Keep history" : "Clear history"}
          </button>
        )}
      </div>
      <p>
        {error
          ? "History storage is unavailable."
          : "Last 250 completed jobs on this device. Clearing records leaves Queue and saved files alone."}
      </p>
      {confirm && (
        <button
          className="primary"
          onClick={async () => {
            try {
              await clearHistory();
              set([]);
              ask(false);
            } catch {
              fail(true);
            }
          }}
        >
          <Trash2 />
          Delete history records
        </button>
      )}
      {!items.length && !error && <small>No completed jobs yet.</small>}
      {items.slice(0, more).map((row) => (
        <article key={row.id}>
          <strong>{row.name}</strong>
          <small>
            {row.operation} · {row.inputFormat} → {row.format} ·{" "}
            {size(row.size ?? 0)}
            <br />
            {new Date(row.completedAt).toLocaleString()}
          </small>
        </article>
      ))}
      {items.length > more && (
        <button className="primary" onClick={() => show(more + 20)}>
          Show more
        </button>
      )}
    </>
  );
}
