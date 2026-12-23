const path = require("node:path");

// Child processes need real executable paths outside Electron's app.asar.
const tools =
  process.versions.electron && require("electron").app.isPackaged
    ? path.join(process.resourcesPath, "tools")
    : null;

module.exports = {
  tools,
  ffmpeg: tools ? path.join(tools, "ffmpeg.exe") : require("ffmpeg-static"),
};
