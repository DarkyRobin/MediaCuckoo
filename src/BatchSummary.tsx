import { Layers, Square } from "lucide-react";
import type { Item, Job, ExportRun } from "./jobs";

export function BatchSummary({
  downloadsOnly,
  run,
  jobs,
  ready,
  skipped,
  folder,
  start,
  stop,
}: {
  downloadsOnly: boolean;
  run: ExportRun;
  jobs: Map<string, Job>;
  ready: Item[];
  skipped: number;
  folder: string;
  start: (items: Item[], folder: string) => void;
  stop: () => void;
}) {
  const states = run.ids
    .map((id) => jobs.get(id)?.state.status)
    .filter(Boolean);
  const operation = run.ids.map((id) => jobs.get(id)?.operation).find(Boolean);
  const label = operation === "Conversion" || !operation ? "Export" : operation;
  const tool =
    operation === "Compression"
      ? "Compress"
      : operation === "Editing"
        ? "Edit"
        : null;
  const saved = states.filter((s) => s === "completed").length;
  const failed = states.filter((s) => s === "failed").length;
  const cancelled = states.filter((s) => s === "cancelled").length;
  const done = saved + failed + cancelled;
  const retry = ready.filter(
    (item) => jobs.get(item.id)?.state.status === "failed",
  );
  return (
    <section className="batch">
      {states.length > 0 && (
        <div role="status" className="batch-tally">
          <strong className="flex justify-between">
            {run.busy ? label + " progress" : "Last " + label.toLowerCase()}
            <b>
              {done} / {states.length}
            </b>
          </strong>
          <progress
            aria-label="Files processed"
            value={done}
            max={states.length}
          />
          <p>
            {saved} saved · {failed} failed · {cancelled} cancelled
          </p>
        </div>
      )}
      {run.busy ? (
        run.ids.length > 1 && (
          <button
            className="folder stop-batch"
            onClick={stop}
            disabled={run.stopping}
          >
            <Square /> {run.stopping ? "Stopping batch…" : "Cancel batch"}
          </button>
        )
      ) : tool && !ready.length && !skipped ? (
        <p>
          Use {tool} to change settings or start another job. Verified outputs
          also appear in History.
        </p>
      ) : downloadsOnly ? (
        <p>Add more links from Download. Saved files also appear in History.</p>
      ) : (
        <>
          <p>
            {ready.length
              ? "Export supported local files in Converter order. Existing files get numbered copies."
              : "Add files with supported output formats to start a batch."}
          </p>
          {skipped > 0 && (
            <p className="batch-warning">
              {skipped} skipped · Choose a supported output format.
            </p>
          )}
          <button
            className="primary w-full start-batch"
            disabled={!folder || !ready.length}
            onClick={() => start(ready, folder)}
          >
            <Layers /> Export batch ({ready.length})
          </button>
          {retry.length > 0 && (
            <button
              className="folder retry"
              disabled={!folder}
              onClick={() => start(retry, folder)}
            >
              Retry failed ({retry.length})
            </button>
          )}
          {!folder && !!ready.length && (
            <p>Choose a folder to enable export.</p>
          )}
        </>
      )}
    </section>
  );
}
