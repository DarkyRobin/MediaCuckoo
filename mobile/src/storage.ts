import type { Item, LocalEntry, Result, Saved, Stage } from "../../src/jobs";
import { mediaKind } from "./audio";

type Pending = { id: string; item: Item; state: Stage };
type Finished = { id: string; record: Saved; blob: Blob };
type Row = Pending | Finished;
export const outputs = new Map<string, Blob>();
let db: IDBDatabase | undefined;
const maxHistory = 250;
export const available = () => !!db;
const maxRecoveryBytes = 128 * 1024 ** 2;

function commit(
  action: (queue: IDBObjectStore, history: IDBObjectStore) => void,
) {
  return new Promise<void>((resolve, reject) => {
    if (!db) return reject(Error("Storage unavailable."));
    const tx = db.transaction(["queue", "history"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    try {
      action(tx.objectStore("queue"), tx.objectStore("history"));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

function all<T>(store: string) {
  return new Promise<T[]>((resolve, reject) => {
    if (!db) return reject(Error("Storage unavailable."));
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function restore() {
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("media-cuckoo-mobile", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("queue", { keyPath: "id" });
      request.result
        .createObjectStore("history", { keyPath: "id" })
        .createIndex("time", "completedAt");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const records: Saved[] = [];
  const pending: Pending[] = [];
  for (const row of await all<Row>("queue")) {
    if ("record" in row) {
      outputs.set(row.id, row.blob);
      records.push(row.record);
    } else pending.push(row);
  }
  return { available: true, records, pending };
}

export function remember(entries: LocalEntry[]) {
  // Avoid copying a large video library into IndexedDB just to process it once.
  const recoverable = entries.filter(
    ({ file }) => file.size <= maxRecoveryBytes,
  );
  return commit((queue) => {
    // Never persist links. Interrupted local jobs require an explicit retry.
    for (const { id, file, options } of recoverable) {
      if (!(file instanceof File)) continue;
      const item: Item = {
        ...options,
        id,
        file,
        type: mediaKind(file) ?? "Image",
      };
      const row: Pending = {
        id,
        item,
        state: {
          status: "failed",
          message: "Interrupted. Retry to start again.",
        },
      };
      queue.put(row);
    }
  });
}

export function finish(id: string, result: Result) {
  return commit((queue, history) => {
    if (result.status === "completed") {
      const blob = outputs.get(id);
      if (!blob) throw Error("Missing output.");
      const record = result.record;
      queue.put({ id, record, blob });
      history.put(record);
      const cursor = history.index("time").openCursor(null, "prev");
      let skipped = false;
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (!skipped) {
          skipped = true;
          row.advance(maxHistory);
          return;
        }
        row.delete();
        row.continue();
      };
    } else {
      const read = queue.get(id);
      read.onsuccess = () => {
        if (read.result?.item) queue.put({ ...read.result, state: result });
      };
    }
  });
}

export const forget = (ids: string[]) =>
  commit((queue) => ids.forEach((id) => queue.delete(id)));
export async function history() {
  return (await all<Saved>("history")).sort(
    (a, b) => b.completedAt - a.completedAt,
  );
}
export const clearHistory = () => commit((_, history) => history.clear());
