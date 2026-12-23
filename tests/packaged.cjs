const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");

const exe = path.resolve(
  process.argv[2] || "release/win-unpacked/MediaCuckoo.exe",
);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "MediaCuckoo packaged "));
try {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_PATH;
  execFileSync(exe, ["--user-data-dir=" + dir, "--smoke-test"], {
    cwd: dir,
    env,
    stdio: "inherit",
    timeout: 90000,
    windowsHide: true,
  });
  assert.ok(fs.statSync(path.join(dir, "history.sqlite")).size > 0);
  console.log("Packaged startup and isolated profile passed", exe);
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
