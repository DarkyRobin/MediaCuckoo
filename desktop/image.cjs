const { fork } = require("node:child_process");
const path = require("node:path");

function convertImage(input, temp, options, signal, notify) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = fork(
      path.join(__dirname, "image-worker.cjs"),
      [input, temp, JSON.stringify(options)],
      {
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      },
    );
    const kill = () => child.kill("SIGKILL");
    signal.addEventListener("abort", kill, { once: true });
    let verified = false;
    let error = "";
    child.stderr.on("data", (chunk) => {
      error = (error + chunk).slice(-600);
    });
    child.on("message", (message) => {
      if (message.status === "verifying") notify({ status: "verifying" });
      if (message.status === "verified") verified = true;
      if (message.error) error = message.error;
    });
    child.on("error", (e) => {
      error = e.message;
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", kill);
      if (signal.aborted) return reject(signal.reason);
      if (code !== 0 || !verified)
        return reject(Error(error || "Image conversion failed."));
      resolve();
    });
  });
}
module.exports = { convertImage };
