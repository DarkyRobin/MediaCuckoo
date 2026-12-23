const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  session,
  shell,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { ExportBatch } = require("./batch.cjs");
const { findDownloader } = require("./download.cjs");
const { History } = require("./history.cjs");
if (process.platform === "win32") app.setAppUserModelId("io.mediacuckoo.desktop");
const entry = path.join(__dirname, "../dist/index.html");
const smoke = process.argv.includes("--smoke-test");
app
  .whenReady()
  .then(async () => {
    session.defaultSession.setPermissionRequestHandler(
      (_wc, _permission, done) => done(false),
    );
    const win = new BrowserWindow({
      width: 1260,
      height: 830,
      minWidth: 950,
      minHeight: 650,
      backgroundColor: "#09090b",
      show: !smoke,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    const history = new History(
      path.join(app.getPath("userData"), "history.sqlite"),
    );
    app.once("will-quit", () => history.db?.close());
    const pending = history.pending;
    let folder = pending?.folder(),
      active;
    if (
      folder &&
      !(await require("node:fs/promises")
        .stat(folder)
        .then(
          (s) => s.isDirectory(),
          () => false,
        ))
    )
      folder = undefined;
    function persist(write) {
      try {
        if (!pending) return false;
        write(pending);
        return true;
      } catch (error) {
        console.error("Could not persist the queue", error);
        if (!win.isDestroyed()) win.webContents.send("queue:warning");
        return false;
      }
    }
    function check(event) {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(entry).href
      )
        throw Error("Unknown sender");
    }
    ipcMain.handle("folder:choose", async (event) => {
      check(event);
      const result = await dialog.showOpenDialog(win, {
        title: "Choose output folder",
        properties: ["openDirectory"],
      });
      if (result.canceled) return null;
      folder = result.filePaths[0];
      persist((store) => store.folder(folder));
      return folder;
    });
    ipcMain.handle("download:available", async (event) => {
      check(event);
      return Boolean(await findDownloader());
    });
    ipcMain.handle("history:list", (event, query) => {
      check(event);
      return history.page(query);
    });
    ipcMain.handle("history:archive", (event, ids, value) => {
      check(event);
      history.archive(ids, value);
    });
    ipcMain.handle("queue:restore", (event) => {
      check(event);
      return {
        ...history.list(true),
        folder,
        pending: pending?.restore((id) => history.lookup(id)?.output) ?? [],
      };
    });
    ipcMain.handle("queue:remember", (event, entries) => {
      check(event);
      return persist((store) =>
        store.remember(entries.map((entry) => store.expand(entry))),
      );
    });
    ipcMain.handle("queue:forget", (event, ids) => {
      check(event);
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
        throw Error("Invalid selection");
      return persist((store) => store.forget(ids));
    });
    ipcMain.handle("queue:dismiss", (event, ids) => {
      check(event);
      history.dismiss(ids);
    });
    ipcMain.handle("output:access", async (event, id, action) => {
      check(event);
      const output = await history.resolve(id);
      if (action === "reveal") shell.showItemInFolder(output);
      else if (action === "open") {
        if (await shell.openPath(output)) throw Error("Cannot open output");
      } else if (action !== "check") throw Error("Unknown action");
    });
    ipcMain.handle("media:control", (event, index, action) => {
      check(event);
      if (!Number.isInteger(index) || !active?.control(index, action))
        return false;
      const id = active.entries[index].id;
      if (id && action === "next") persist((store) => store.next(id));
      if (id && action === "remove") persist((store) => store.forget([id]));
      return true;
    });
    ipcMain.handle("media:export", async (event, entries) => {
      check(event);
      if (!folder || active)
        throw Error("Choose a destination or wait for the current export.");
      if (pending) entries = entries.map((entry) => pending.expand(entry));
      active = new ExportBatch(
        entries,
        folder,
        (index, state) => {
          const id = entries[index].id;
          if (id && (state.status === "failed" || state.status === "cancelled"))
            persist((store) => store.settle(id, state));
          if (!win.isDestroyed())
            win.webContents.send("media:progress", index, state);
        },
        history,
      );
      persist((store) => store.remember(entries, true));
      try {
        return await active.run();
      } finally {
        active = null;
      }
    });
    ipcMain.handle("media:cancel", (event, index) => {
      check(event);
      if (index === null) active?.stop();
      else if (Number.isInteger(index)) active?.cancel(index);
    });
    win.on("close", (event) => {
      if (active) {
        event.preventDefault();
        active.stop("Export cancelled. Close again to exit.");
      }
    });
    await win.loadFile(entry);
    if (smoke) {
      const ok = await win.webContents
        .executeJavaScript(`document.querySelector('h1')?.textContent==='Converter' &&
      typeof window.desktop?.chooseFolder==='function' && typeof window.require==='undefined'`);
      if (ok && app.isPackaged) await require("./verify.cjs").verify();
      console.log("Electron smoke test", ok ? "passed" : "failed");
      app.exit(ok ? 0 : 1);
    }
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
app.on("window-all-closed", () => app.quit());
