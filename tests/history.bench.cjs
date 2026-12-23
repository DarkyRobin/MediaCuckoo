const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { History } = require("../desktop/history.cjs");

const h = new History(":memory:");
try {
  h.db.exec("BEGIN");
  for (let n = 0; n < 10000; n++) {
    const id = String(n);
    h.put(
      {
        id,
        operation: "Conversion",
        name: "clip-" + id + ".wav",
        output: "C:\\Media\\clip-" + id + ".mp3",
        inputFormat: "WAV",
        format: "MP3",
        quality: "Balanced",
        resolution: "Original",
        size: 1234567,
        completedAt: n,
      },
      n < 10,
    );
  }
  h.db.exec("COMMIT");
  function measure(label, fn, expected) {
    const times = [];
    let bytes;
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      const result = fn();
      const payload = JSON.stringify(result);
      times.push(performance.now() - start);
      assert.equal(result.records.length, expected);
      bytes = Buffer.byteLength(payload);
    }
    console.log(label, {
      rows: expected,
      bytes,
      medianMs: Number(times.sort((a, b) => a - b)[4].toFixed(2)),
    });
  }
  measure("Full list", () => h.list(), 10000);
  measure("Visible completions at startup", () => h.list(true), 10);
  measure("History page", () => h.page(), 25);
  measure("History search", () => h.page({ term: "clip-42" }), 25);
} finally {
  h.db.close();
}
