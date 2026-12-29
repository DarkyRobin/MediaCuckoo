import { useEffect, useRef, useState } from "react";
import {
  advance,
  categories,
  countsFor,
  queued,
  restored,
  statusOf,
  type ExportRun,
  type Job,
  type Source,
  type Item,
  type Stage,
  localEntry,
  type Control,
} from "./jobs";

function archive(map: Map<string, Job>, id: string) {
  const job = map.get(id);
  if (job?.state.status === "completed") {
    const { record } = job.state;
    map.set(record.id, restored(record));
  }
}

// Mobile needs the run IDs to associate direct downloads with stored Queue results.
type Bridge = Window["desktop"];
export type QueueBackend = Pick<Bridge, "cancel" | "control" | "dismiss"> & {
  exportMedia: (
    ...args: [...Parameters<Bridge["exportMedia"]>, string[]]
  ) => ReturnType<Bridge["exportMedia"]>;
} & Partial<
    Pick<Bridge, "restore" | "onStorageWarning" | "remember" | "forget">
  >;

// Converter inputs remain editable outside the snapshot held by a run.
// Queue rows, filter counts and the footer all read the same job map.
export function useExportQueue(
  say: (message: string) => void,
  recover: (items: Item[], folder?: string) => void,
  backend: QueueBackend = window.desktop,
) {
  const [stored, setJobs] = useState(new Map<string, Job>());
  const [revision, refresh] = useState(0);
  const [storageWarning, warn] = useState(false);
  const [run, setRun] = useState<ExportRun>({
    ids: [],
    busy: false,
    stopping: false,
  });
  const running = useRef(false);
  useEffect(() => {
    if (!backend.restore) return;
    const unsubscribe = backend.onStorageWarning?.(() => warn(true));
    backend
      .restore()
      .then(({ available, records, pending, folder }) => {
        if (!available) warn(true);
        recover(
          pending.map((row) => row.item).filter((item) => !item.task),
          folder,
        );
        setJobs((previous) => {
          const next = new Map(previous);
          for (const { item, state } of pending)
            next.set(item.id, advance(queued(item), state));
          for (const record of records) next.set(record.id, restored(record));
          return next;
        });
      })
      .catch(() => warn(true));
    return unsubscribe;
  }, []);
  function remember(items: Item[]) {
    if (items.length && backend.remember)
      void backend
        .remember(items.map(localEntry))
        .then((ok) => {
          if (!ok) warn(true);
        })
        .catch(() => warn(true));
  }
  function forget(ids: string[]) {
    if (ids.length && backend.forget)
      void backend
        .forget(ids)
        .then((ok) => {
          if (!ok) warn(true);
        })
        .catch(() => warn(true));
  }
  const locked = new Set(run.busy ? run.ids : []);
  const jobs = stored;
  const counts = countsFor(jobs.values());
  const active = Array.from(jobs.values()).find((job) =>
    ["Active", "Paused"].includes(categories[statusOf(job)]),
  );

  function updateOptions(items: Item[]) {
    const changed = items.filter(
      (item) =>
        !locked.has(item.id) &&
        jobs.get(item.id)?.state.status === "queued" &&
        jobs.get(item.id)?.source !== item,
    );
    if (!changed.length) return;
    remember(changed);
    setJobs((previous) => {
      const next = new Map(previous);
      for (const item of changed) next.set(item.id, queued(item));
      return next;
    });
  }
  function stage(items: Item[]) {
    remember(items);
    setJobs((previous) => {
      const next = new Map(previous);
      for (const item of items) {
        archive(next, item.id);
        next.set(item.id, queued(item));
      }
      return next;
    });
  }
  function detach(ids: string[]) {
    forget(ids);
    setJobs((previous) => {
      const next = new Map(previous);
      for (const id of ids) {
        archive(next, id);
        next.delete(id);
      }
      return next;
    });
    if (!run.busy && ids.some((id) => run.ids.includes(id)))
      setRun({ ...run, ids: [] });
  }

  function report(id: string, state: Stage) {
    if (state.status === "completed") {
      const { record } = state;
      if (record.temporary) warn(true);
      refresh((value) => value + 1);
    }
    setJobs((previous) => {
      const job = previous.get(id);
      if (!job) return previous;
      const next = advance(job, state);
      return next === job ? previous : new Map(previous).set(id, next);
    });
  }

  async function start(items: Source[], folder: string) {
    if (running.current || !folder || !items.length) return;
    running.current = true;
    const ids = items.map((item) => item.id);
    setRun({ ids, busy: true, stopping: false });
    setJobs((previous) => {
      const next = new Map(previous);
      for (const item of items) {
        archive(next, item.id);
        next.set(item.id, queued(item, folder));
      }
      return next;
    });
    try {
      const entries = items.map((item) => {
        const { format, quality, resolution } = item;
        const options = { format, quality, resolution };
        return "url" in item ? { url: item.url, options } : localEntry(item);
      });
      const results = await backend.exportMedia(
        entries,
        (index, state) => report(ids[index], state),
        ids,
      );
      // The final reply also covers missed progress events. Never recreate a dismissed job.
      setJobs((previous) => {
        let next = previous;
        results.forEach((state, index) => {
          const job = previous.get(ids[index]);
          if (!job || state.status === "removed") return;
          const final = advance(job, state);
          if (final === job) return;
          if (next === previous) next = new Map(previous);
          next.set(job.id, final);
        });
        return next;
      });
      if (results.some((result) => result.status === "completed"))
        refresh((value) => value + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const id of ids) report(id, { status: "failed", message });
    } finally {
      running.current = false;
      setRun({ ids, busy: false, stopping: false });
      say("Run finished · Review results in Queue");
    }
  }

  async function cancel(all = false) {
    if (!run.busy || run.stopping) return;
    if (
      !all &&
      (!active || ["saving", "cancelling"].includes(active.state.status))
    )
      return;
    if (all) setRun({ ...run, stopping: true });
    else if (active) report(active.id, { status: "cancelling" });
    try {
      await backend.cancel(all ? null : run.ids.indexOf(active!.id));
    } catch {
      setRun((previous) => ({ ...previous, stopping: false }));
      if (active)
        setJobs((previous) =>
          previous.get(active.id)?.state.status === "cancelling"
            ? new Map(previous).set(active.id, active)
            : previous,
        );
      say("Could not cancel. Try again.");
    }
  }
  async function control(job: Job, action: Control) {
    try {
      if (await backend.control(run.ids.indexOf(job.id), action)) {
        if (action === "next") say(job.name + " will start next.");
        return true;
      }
    } catch {
      /* The worker may already have finished. */
    }
    say("This action is no longer available.");
    return false;
  }

  async function remove(rows: Job[]) {
    const saved = rows.flatMap((job) =>
      job.state.status === "completed" ? [job.state.record.id] : [],
    );
    if (saved.length) {
      try {
        await backend.dismiss(saved);
      } catch {
        say("Could not update the saved queue.");
        return false;
      }
    }
    if (
      rows.length === 1 &&
      rows[0].state.status === "queued" &&
      locked.has(rows[0].id) &&
      !(await control(rows[0], "remove"))
    )
      return false;
    forget(
      rows
        .filter(
          (row) =>
            row.operation !== "Download" && row.state.status !== "completed",
        )
        .map((row) => row.id),
    );
    setJobs((previous) => {
      const next = new Map(previous);
      for (const row of rows) {
        if (row.state.status === "completed") {
          const id = row.state.record.id;
          next.delete(id);
          const current = next.get(row.id);
          if (
            current?.state.status !== "completed" ||
            current.state.record.id !== id
          )
            continue;
        }
        next.delete(row.id);
      }
      return next;
    });
    return true;
  }
  function sort() {
    setJobs(
      (previous) =>
        new Map(
          [...previous].sort(([, a], [, b]) => a.name.localeCompare(b.name)),
        ),
    );
  }
  return {
    sort,
    jobs,
    counts,
    revision,
    updateOptions,
    storageWarning,
    run,
    locked,
    active,
    stage,
    detach,
    start,
    cancel,
    control,
    remove,
  };
}
export type JobManager = ReturnType<typeof useExportQueue>;
