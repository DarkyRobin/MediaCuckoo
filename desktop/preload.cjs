const { contextBridge, ipcRenderer, webUtils } = require("electron");
const identities = new Map();
function identity(file) {
  const native = webUtils.getPathForFile(file);
  if (!native) return "";
  if (!identities.has(native)) identities.set(native, crypto.randomUUID());
  return identities.get(native);
}
function entriesFor(items) {
  return items.map(({ id, file, url, options, additional }) => {
    if (url !== undefined) return { url, options };
    if (typeof file?.sourceId === "string")
      return { id, sourceId: file.sourceId, options };
    if (typeof file?.outputId === "string")
      return { id, outputId: file.outputId, size: file.size, options };
    return {
      id,
      input: webUtils.getPathForFile(file),
      size: file.size,
      extra: additional?.map((clip) => webUtils.getPathForFile(clip)),
      options,
    };
  });
}
contextBridge.exposeInMainWorld("desktop", {
  chooseFolder: () => ipcRenderer.invoke("folder:choose"),
  identity,
  downloaderAvailable: () => ipcRenderer.invoke("download:available"),
  onStorageWarning: (callback) => {
    const warn = () => callback();
    ipcRenderer.on("queue:warning", warn);
    return () => ipcRenderer.removeListener("queue:warning", warn);
  },
  restore: async () => {
    const snapshot = await ipcRenderer.invoke("queue:restore");
    for (const row of snapshot.pending) {
      if (row.identity) identities.set(row.identity, row.item.id);
      delete row.identity;
    }
    return snapshot;
  },
  remember: (items) => ipcRenderer.invoke("queue:remember", entriesFor(items)),
  forget: (ids) => ipcRenderer.invoke("queue:forget", ids),
  history: (query) => ipcRenderer.invoke("history:list", query),
  archive: (ids, value) => ipcRenderer.invoke("history:archive", ids, value),
  dismiss: (ids) => ipcRenderer.invoke("queue:dismiss", ids),
  access: (id, action) => ipcRenderer.invoke("output:access", id, action),
  control: (index, action) =>
    ipcRenderer.invoke("media:control", index, action),
  exportMedia: (items, report) => {
    const entries = entriesFor(items);
    const onProgress = (_, index, state) => report(index, state);
    ipcRenderer.on("media:progress", onProgress);
    return ipcRenderer
      .invoke("media:export", entries)
      .finally(() => ipcRenderer.removeListener("media:progress", onProgress));
  },
  cancel: (index) => ipcRenderer.invoke("media:cancel", index),
});
