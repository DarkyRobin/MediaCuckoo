const { execFileSync } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");

async function serveMedia(dir) {
  const file = path.join(dir, "fixture.mp4");
  execFileSync(require("ffmpeg-static"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=160x90:duration=2",
    "-f",
    "lavfi",
    "-i",
    "sine=duration=2",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    file,
  ]);
  const data = fs.readFileSync(file);
  // yt-dlp can probe the resource with an extra GET before the transfer.
  // Keep every request partial until the UI has acknowledged the pause.
  let allowResume = false;
  let recovered = false;
  const server = http.createServer((req, res) => {
    if (
      req.url.startsWith("/missing") ||
      (!recovered && req.url.startsWith("/retry"))
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (req.url.startsWith("/resume") && allowResume && req.headers.range) {
      const offset = Number(req.headers.range.match(/bytes=(\d+)-/)?.[1]) || 0;
      res.writeHead(206, {
        "Content-Type": "video/mp4",
        "Content-Length": data.length - offset,
        "Content-Range":
          "bytes " + offset + "-" + (data.length - 1) + "/" + data.length,
      });
      res.end(data.subarray(offset));
      return;
    }
    res.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": data.length,
    });
    if (req.method === "HEAD") res.end();
    else if (req.url.startsWith("/resume") && !allowResume) {
      res.write(data.subarray(0, 16384));
    } else if (req.url.startsWith("/slow")) res.write(data.subarray(0, 4096));
    else res.end(data);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    resume() {
      allowResume = true;
    },
    recover() {
      recovered = true;
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

module.exports = { serveMedia };
