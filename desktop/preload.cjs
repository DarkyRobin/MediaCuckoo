const { contextBridge, ipcRenderer, webUtils } = require("electron");
// Expose only operations the UI needs. No raw IPC or filesystem access.
contextBridge.exposeInMainWorld("desktop", {
  chooseFolder: () => ipcRenderer.invoke("folder:choose"),
  identity: (file) => webUtils.getPathForFile(file),
});
