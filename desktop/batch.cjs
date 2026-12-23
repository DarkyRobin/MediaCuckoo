const fs = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { encode } = require("./encode.cjs");
const { download } = require("./download.cjs");

// One run owns its destination and order. Cancellation identifies the row
// by its index in this snapshot, even if the visible selection changes.
class ExportBatch {
  constructor(entries, folder, report, history) {
    if (!Array.isArray(entries) || !entries.length)
      throw Error("Choose at least one file.");
    this.entries = entries;
    this.history = history;
    this.pending = [...entries.keys()];
    this.folder = folder;
    this.report = report;
    this.current = null;
    this.stopped = null;
  }

  control(index, action) {
    if (this.stopped) return false;
    if (action === "pause" || action === "resume") {
      if (this.current?.index !== index) return false;
      return this.current.transfer[action]?.() ?? false;
    }
    const position = this.pending.indexOf(index);
    if (position < 0 || !["next", "remove"].includes(action)) return false;
    this.pending.splice(position, 1);
    if (action === "next") this.pending.unshift(index);
    return true;
  }

  cancel(index) {
    if (this.current && this.current.index === index) {
      const action = Object.hasOwn(this.entries[index], "url")
        ? "Download"
        : "Export";
      this.current.controller.abort(Error(action + " cancelled."));
    }
  }

  stop(message = "Batch cancelled.") {
    this.stopped = Error(message);
    this.current?.controller.abort(this.stopped);
  }

  async run() {
    const results = this.entries.map(() => ({ status: "removed" }));
    while (this.pending.length) {
      const index = this.pending.shift();
      const entry = this.entries[index];
      const result = this.stopped
        ? { status: "cancelled", message: "Cancelled before starting." }
        : await this.exportOne(entry, index);
      results[index] = result;
      this.report(index, result);
    }
    return results;
  }

  async exportOne(entry, index) {
    const controller = new AbortController();
    const transfer = {};
    this.current = { index, controller, transfer };
    const { signal } = controller;
    try {
      this.report(index, { status: "preparing" });
      const remote = Object.hasOwn(entry, "url");
      if (remote && entry.options?.task !== undefined)
        throw Error("Editing requires local media.");
      const processMedia = remote ? download : encode;
      let inputFormat;
      const input = entry.outputId
        ? await this.history.resolve(entry.outputId)
        : entry.input;
      const originalSize =
        entry.options?.task?.mode === "compress"
          ? (await fs.stat(input)).size
          : undefined;
      const output = await processMedia(
        remote ? entry.url : input,
        this.folder,
        entry.options,
        signal,
        (state) => {
          if (state.inputFormat) inputFormat = state.inputFormat;
          this.report(index, state);
        },
        remote ? transfer : entry.extra,
      );
      const record = await this.history?.save(
        randomUUID(),
        { ...entry, input, originalSize },
        output,
        inputFormat,
      );
      return { status: "completed", output, record };
    } catch (error) {
      if (signal.aborted && error === signal.reason)
        return { status: "cancelled", message: error.message };
      return { status: "failed", message: error.message.slice(-600) };
    } finally {
      this.current = null;
    }
  }
}

module.exports = { ExportBatch };
