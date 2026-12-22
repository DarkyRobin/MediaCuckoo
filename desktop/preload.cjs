const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  chooseFolder: () => ipcRenderer.invoke("folder:choose"),
  identity: (file) => webUtils.getPathForFile(file),
  exportMP3: (file, quality, report) => {
    const onProgress = (_, text) => report(text);
    ipcRenderer.on("audio:progress", onProgress);
    return ipcRenderer
      .invoke("audio:export", webUtils.getPathForFile(file), quality)
      .finally(() => ipcRenderer.removeListener("audio:progress", onProgress));
  },
  cancel: () => ipcRenderer.invoke("audio:cancel"),
});
