const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "Cuckoo tools "));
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
    generate("blue.mp4", "testsrc2=size=320x180:duration=3");
    generate("song.wav", "sine=duration=4");
    generate("intro.wav", "sine=frequency=220:duration=1");
    generate("art.png", "testsrc=size=320x180:rate=1:duration=1");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    execFileSync(require("electron"), [__filename, dir], {
      env,
      stdio: "inherit",
      timeout: 90000,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, dialog } = require("electron");
  const dir = process.argv.at(-1);
  app.setPath("userData", path.join(dir, "profile"));
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.once("did-finish-load", () =>
      check(win, dir).then(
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
async function check(win, dir) {
  const wc = win.webContents;
  wc.debugger.attach("1.3");
  const send = (cmd, params) => wc.debugger.sendCommand(cmd, params);
  const js = (expr) => wc.executeJavaScript(expr);
  const el = (selector) =>
    "document.querySelector(" + JSON.stringify(selector) + ")";
  const click = (selector) => js(el(selector) + ".click()");
  async function until(condition) {
    for (let i = 0; i < 300; i++) {
      if (await js(condition)) return;
      await wait(40);
    }
    throw Error(condition + "\n" + (await js("document.body.innerText")));
  }

  const page = async (index, title) => {
    await click("nav button:nth-child(" + index + ")");
    await until(
      "document.querySelector('h1')?.textContent===" + JSON.stringify(title),
    );
  };
  async function add(files) {
    const { root } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "input[type=file]",
    });
    await send("DOM.setFileInputFiles", {
      nodeId,
      files: files.map((file) => path.join(dir, file)),
    });
    await until("!!document.querySelector('.clip-row')");
  }
  async function field(selector, value) {
    await js(
      "(()=>{const control=" +
        el(selector) +
        ";Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control),'value').set.call(control," +
        JSON.stringify(value) +
        ");control.dispatchEvent(new Event(control.tagName==='SELECT'?'change':'input',{bubbles:true}));})()",
    );
  }
  async function start() {
    await until("!!document.querySelector('aside .primary:enabled')");
    assert.ok(
      await js(
        "document.querySelector('aside .primary').getBoundingClientRect().bottom<=document.querySelector('aside').getBoundingClientRect().bottom",
      ),
    );
    await click("aside .primary");
    await until("document.querySelector('h1')?.textContent==='Review queue'");
  }
  // A hidden video surface may coalesce resize notifications. Drive the
  // renderer at the actual client size of the requested Windows frame.
  async function resize(width, height) {
    win.setSize(width, height);
    const [clientWidth, clientHeight] = win.getContentSize();
    await send("Emulation.setDeviceMetricsOverride", {
      width: clientWidth,
      height: clientHeight,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await until(
      "innerWidth===" + clientWidth + " && innerHeight===" + clientHeight,
    );
    assert.ok(
      await js(
        "['aside','main'].every(selector=>{const el=document.querySelector(selector);return el.scrollWidth<=el.clientWidth;})",
      ),
    );
  }
  await until("!!document.querySelector('nav')");
  await page(3, "Compress");
  await add(["song.wav", "art.png", "blue.mp4"]);
  await click("aside .folder");
  await field("aside select", "File size (MB)");
  await until("!!document.querySelector('aside input[type=number]')");
  await field("aside input[type=number]", "80");
  assert.ok(await js("document.querySelector('aside .primary').disabled"));
  await field("aside select", "Percentage");
  await until("!!document.querySelector('.target-slider input')");
  await field(".target-slider input", "85");
  await resize(950, 650);
  await until("innerWidth<=950");

  await start();
  await until("!!document.querySelector('[data-status=Compressing]')");
  await page(7, "Settings");
  await page(5, "Review queue");
  await until("document.querySelectorAll('.completed').length===3");
  assert.ok(
    await js(
      "document.querySelectorAll('.job-card').length===3 && document.body.innerText.includes('smaller than')",
    ),
  );
  for (const [input, output] of [
    ["song.wav", "song - compressed.mp3"],
    ["art.png", "art - compressed.webp"],
    ["blue.mp4", "blue - compressed.mp4"],
  ]) {
    assert.ok(
      fs.statSync(path.join(dir, output)).size <=
        0.85 * fs.statSync(path.join(dir, input)).size,
    );
  }
  await page(4, "Edit");
  await add(["blue.mp4"]);
  await until("!!document.querySelector('.trim-fields')");
  await field('[aria-label="Start seconds"]', "0.5");
  await field('[aria-label="End seconds"]', "1.5");
  await field('[aria-label="Crop left"]', "10");
  await field('[aria-label="Crop right"]', "10");
  await until("!!document.querySelector('.preview-media svg')");
  await resize(1260, 830);
  await until("innerWidth>950");

  await resize(950, 650);
  await until("innerWidth<=950");
  assert.ok(
    await js(
      "document.querySelector('.crop-fields').querySelectorAll('input').length===4",
    ),
  );

  await page(3, "Compress");
  await until("document.querySelectorAll('.clip-row').length===3");
  await page(4, "Edit");
  await until("document.querySelector('.trim-fields input')?.value==='0.5'");
  await start();
  await until("document.querySelectorAll('.completed').length===4");
  assert.ok(fs.statSync(path.join(dir, "blue - edited.mp4")).size);
  await page(4, "Edit");
  await click(".tool-bar button:last-child");
  await add(["song.wav", "intro.wav"]);
  await click(".tool-tabs button:last-child");
  await click("button[aria-label='Move down']");
  await until(
    "document.querySelector('.clip-row strong')?.textContent==='intro.wav'",
  );
  await start();
  await until("document.querySelectorAll('.completed').length===5");
  assert.ok(fs.statSync(path.join(dir, "intro - merged.mp3")).size);
  await page(6, "History");
  await until("document.querySelectorAll('.completed').length===5");
  assert.ok(
    await js(
      "document.body.innerText.includes('Editing · 2 clips') && document.body.innerText.includes('Compression')",
    ),
  );
  console.log(
    "Size caps, batch navigation, trim, crop, draft retention, merge order and History passed",
  );
}
