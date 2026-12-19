const { app, BrowserWindow, ipcMain, dialog, session } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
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
    ipcMain.handle("folder:choose", async (event) => {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(entry).href
      )
        throw Error("Unknown sender");
      const result = await dialog.showOpenDialog(win, {
        title: "Choose output folder",
        properties: ["openDirectory"],
      });
      return result.canceled ? null : result.filePaths[0];
    });
    await win.loadFile(entry);
    if (smoke) {
      const ok = await win.webContents
        .executeJavaScript(`document.querySelector('h1')?.textContent==='Converter' &&
      typeof window.desktop?.chooseFolder==='function' && typeof window.require==='undefined'`);
      console.log("Electron smoke test", ok ? "passed" : "failed");
      app.exit(ok ? 0 : 1);
    }
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
app.on("window-all-closed", () => app.quit());
