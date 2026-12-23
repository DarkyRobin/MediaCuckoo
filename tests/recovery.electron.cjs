const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "Cuckoo restart "));
  try {
    const generate = (name, source) =>
      execFileSync(require("ffmpeg-static"), [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        source,
        path.join(dir, name),
      ]);
    generate("song.wav", "sine=duration=2");
    fs.writeFileSync(path.join(dir, "broken.png"), "broken");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const stage of ["prepare", "retry", "verify"]) {
      if (stage === "retry") {
        fs.unlinkSync(path.join(dir, "broken.png"));
        generate("broken.png", "testsrc=size=100x50:rate=1:duration=1");
      }
      execFileSync(require("electron"), [__filename, stage, dir], {
        env,
        stdio: "inherit",
        timeout: 65000,
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, dialog } = require("electron");
  const [stage, dir] = process.argv.slice(-2);
  app.setPath("userData", path.join(dir, "profile"));
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.once("did-finish-load", () =>
      check(win, dir, stage).then(
        () => app.exit(0),
        (error) => {
          console.error(error);
          app.exit(1);
        },
      ),
    );
  });
  require("../desktop/main.cjs");
}
async function check(win, dir, stage) {
  const wc = win.webContents;
  const js = (expr) => wc.executeJavaScript(expr);
  const el = (selector) =>
    "document.querySelector(" + JSON.stringify(selector) + ")";
  const click = (selector) => js(el(selector) + ".click()");
  async function until(condition) {
    for (let i = 0; i < 250; i++) {
      if (await js(condition)) return;
      await wait(40);
    }
    throw Error(condition + "\n" + (await js("document.body.innerText")));
  }
  const count = (selector, n) =>
    until(
      "document.querySelectorAll(" +
        JSON.stringify(selector) +
        ").length===" +
        n,
    );
  const queue = () => click("nav button:nth-child(5)");
  const history = () => click("nav button:nth-child(6)");
  const search = (text) =>
    js(
      "(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input," +
        JSON.stringify(text) +
        ");input.dispatchEvent(new Event('input',{bubbles:true}))})()",
    );
  await until("!!document.querySelector('nav')");
  if (stage === "prepare") {
    wc.debugger.attach("1.3");
    const send = (cmd, params) => wc.debugger.sendCommand(cmd, params);
    const { root } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "input[type=file]",
    });
    await send("DOM.setFileInputFiles", {
      nodeId,
      files: ["broken.png", "song.wav"].map((file) => path.join(dir, file)),
    });
    await count("article", 2);
    await js(
      "(()=>{const sel=document.querySelectorAll('aside select')[1];sel.value='Balanced';sel.dispatchEvent(new Event('change',{bubbles:true}));})()",
    );
    await click("aside .folder");
    await until("!!document.querySelector('aside .primary:enabled')");
    await click("article .item");
    await until(
      "document.querySelector('aside .primary')?.textContent.includes('WEBP')",
    );
    await click("aside .primary");
    await count(".failed", 1);
    await count(".queued", 1);
    assert.equal(
      await js(
        "document.querySelector('.queued').innerText.includes('Balanced')",
      ),
      true,
    );
  } else if (stage === "retry") {
    await count("article", 2);
    assert.equal(
      await js("document.querySelector('aside .folder').title"),
      dir,
    );
    assert.equal(await js("document.querySelector('nav em').textContent"), "1");
    assert.ok(!fs.existsSync(path.join(dir, "song.mp3")));
    await queue();
    await count(".failed", 1);
    await until(
      "document.querySelector('.queued')?.innerText.includes('Balanced')",
    );
    await click(".job-actions .retry");
    await count(".completed", 1);
    await until(
      "!!document.querySelector('[data-status=Queued] .job-actions button:enabled')",
    );
    await click("[data-status=Queued] .job-actions button");
    await count(".completed", 2);
    await history();
    await count(".completed", 2);
    win.setSize(950, 650);
    await until("innerWidth<=950");
    assert.ok(
      await js(
        "document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth",
      ),
    );
    await search("song.wav");
    await count(".completed", 1);
    await click(".archive");
    await count(".completed", 0);
    await search("");
    await count(".completed", 1);
    await queue();
    await count(".completed", 2);
    await click(".clear-queue");
    await count(".completed", 0);
  } else {
    await queue();
    await until("!!document.querySelector('.empty-list')");
    await history();
    await count(".completed", 1);
    await click(".history-actions button:nth-child(2)");
    await until(
      "document.querySelector('.archive')?.textContent==='Restore' && document.querySelector('.job-card')?.innerText.includes('song.wav')",
    );
    await click(".archive");
    await count(".completed", 0);
    await click(".history-actions button:first-child");
    await count(".completed", 2);
    assert.ok(fs.statSync(path.join(dir, "broken.webp")).size > 0);
    assert.ok(fs.statSync(path.join(dir, "song.mp3")).size > 0);
    // Navigating between pages must not affect counters or clearing.
    const files = Array.from({ length: 31 }, (_, n) =>
      path.join(dir, "sample-" + n + ".png"),
    );
    for (const file of files)
      fs.copyFileSync(path.join(dir, "broken.png"), file);
    await click("nav button:first-child");
    wc.debugger.attach("1.3");
    const send = (cmd, params) => wc.debugger.sendCommand(cmd, params);
    const { root } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "input[type=file]",
    });
    await send("DOM.setFileInputFiles", { nodeId, files });
    await count("article", 6);
    await click(".pager button:first-child");
    await count("article", 25);
    await queue();
    await count(".queued", 25);
    assert.equal(
      await js("document.querySelector('nav em').textContent"),
      "31",
    );
    await click(".pager button:last-child");
    await count(".queued", 6);
    await click(".clear-queue");
    await until("!document.querySelector('nav em')");
    assert.equal(
      await js("window.desktop.restore().then(r=>r.pending.length)"),
      0,
    );
  }
  console.log("Restart test passed", stage);
}
