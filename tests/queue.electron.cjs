// Run via npm run test:queue. The parent owns the temporary profile and media.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "MediaCuckoo queue "));
  try {
    const generate = (source, name) =>
      execFileSync(require("ffmpeg-static"), [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        source,
        path.join(dir, name),
      ]);
    generate("sine=duration=1200:sample_rate=8000", "long.wav");
    generate("sine=duration=2", "short.wav");
    generate("testsrc2=size=960x540:rate=12:duration=4", "silent.mp4");
    generate("testsrc=size=96x48:rate=1:duration=1", "photo.png");
    fs.writeFileSync(path.join(dir, "broken.png"), "broken");
    fs.mkdirSync(path.join(dir, "output"));
    fs.writeFileSync(path.join(dir, "output", "short.mp3"), "original");

    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    execFileSync(require("electron"), [__filename, dir], {
      env,
      stdio: "inherit",
      timeout: 60000,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, dialog, shell } = require("electron");
  const dir = process.argv.at(-1);
  app.setPath("userData", path.join(dir, "profile"));
  // Keep folder and file actions inside the disposable test profile.
  const opened = [];
  shell.openPath = async (file) => {
    opened.push(["open", file]);
    return "";
  };
  shell.showItemInFolder = (file) => opened.push(["reveal", file]);
  const destinations = [dir, path.join(dir, "output")];
  dialog.showOpenDialog = async () => ({
    canceled: false,
    filePaths: [destinations.shift()],
  });
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.once("did-finish-load", () => {
      checkQueue(win, dir, opened).then(
        () => app.exit(0),
        (error) => {
          console.error(error);
          app.exit(1);
        },
      );
    });
  });
  require("../desktop/main.cjs");
}

async function checkQueue(win, dir, opened) {
  const wc = win.webContents;
  wc.debugger.attach("1.3");
  const send = (method, params) => wc.debugger.sendCommand(method, params);
  const evaluate = (code) => wc.executeJavaScript(code);
  const element = (selector) =>
    "document.querySelector(" + JSON.stringify(selector) + ")";
  const click = (selector) => evaluate(element(selector) + ".click()");
  async function until(condition) {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(condition)) return;
      await wait(40);
    }
    throw Error(
      "Timed out waiting for " +
        condition +
        "\n" +
        (await evaluate("document.body.innerText")),
    );
  }
  const page = (name) =>
    until(
      "document.querySelector('h1')?.textContent === " + JSON.stringify(name),
    );
  const start = async () => {
    await until("!!document.querySelector('aside button.primary:enabled')");
    await click("aside button.primary");
    await page("Review queue");
  };
  const row = (name) => 'article:has(strong[title="' + name + '"])';
  const long = row("long.wav");
  const output = path.join(dir, "output");

  await page("Converter");
  const { root } = await send("DOM.getDocument");
  const { nodeId } = await send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: "input[type=file]",
  });
  await send("DOM.setFileInputFiles", {
    nodeId,
    files: ["short.wav", "silent.mp4", "long.wav"].map((f) =>
      path.join(dir, f),
    ),
  });
  await until("document.querySelectorAll('article').length === 3");
  await click("aside button.folder");
  await start();
  await until("document.querySelector('progress')?.value > 0");
  assert.equal(await evaluate("!!document.querySelector(':modal')"), false);
  assert.equal(await evaluate("!!" + element(long + " .remove")), false);

  // Use keyboard and pointer input so a modal cannot silently intercept navigation.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const badge = () =>
    evaluate("document.querySelector('nav em')?.textContent ?? ''");
  const filter = async (name, count) => {
    const button = 'button[data-filter="' + name + '"]';
    assert.equal(
      await evaluate(element(button + " small") + ".textContent"),
      String(count),
    );
    await click(button);
    await until("document.querySelectorAll('.job-card').length===" + count);
  };
  assert.equal(await badge(), "3");
  await filter("Waiting", 2);
  await filter("Active", 1);
  await filter("All", 3);
  await until(
    element(long + " .running") +
      "?.innerText.includes('×') && " +
      element(long + " .running") +
      "?.innerText.includes('left')",
  );
  await evaluate("document.querySelector('nav button:last-child').focus()");
  assert.equal(
    await evaluate("document.activeElement.textContent"),
    "Settings",
  );
  for (const type of ["keyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", {
      type,
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
  await page("Settings");
  const escape = async () => {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
  };
  await escape();
  await page("Review queue");
  await click("nav button:last-child");
  await page("Settings");
  await click("footer .queue-indicator");
  await page("Review queue");
  await until("!!document.querySelector('.running')");
  await click("nav button:last-child");
  await page("Settings");
  const point = await evaluate(
    "(() => { const r = document.querySelector('nav button:nth-child(5)').getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2} })()",
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", {
      type,
      ...point,
      button: "left",
      clickCount: 1,
    });
  await page("Review queue");
  await click(row("short.wav") + " .item");
  await page("Converter");
  assert.equal(
    await evaluate("document.querySelector('aside .primary').disabled"),
    true,
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.tabs button:last-child').disabled",
    ),
    true,
  );
  await click("aside button.folder");
  await until(
    "document.querySelector('aside .folder').title === " +
      JSON.stringify(output),
  );
  await click("aside div button.folder");
  await page("Review queue");
  win.setSize(950, 650);
  await until("window.innerWidth <= 950");
  await until(element(long + " progress") + "?.value > 0");
  assert.equal(
    await evaluate(
      element(long + " .running") +
        ".innerText.endsWith(" +
        JSON.stringify(dir) +
        ")",
    ),
    true,
  );
  assert.equal(
    await evaluate(
      "document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth",
    ),
    true,
  );
  await click(".cancel");
  await until("!!document.querySelector('.cancelled')");
  assert.equal(
    fs.readdirSync(dir).some((f) => f.startsWith(".mediacuckoo-")),
    false,
  );
  assert.equal(fs.existsSync(path.join(dir, "long.mp3")), false);
  console.log(
    "Queue navigation, selection, destination, guards and cancellation passed",
  );

  assert.equal(await badge(), "2");
  await filter("Cancelled", 1);
  await filter("All", 3);
  await click(row("short.wav") + " .job-actions button:first-child");
  await until("!!document.querySelector('.completed')");
  const saved = path.join(output, "short (1).mp3");
  assert.equal(
    await evaluate("document.querySelector('.completed p').textContent"),
    saved,
  );
  assert.ok(fs.statSync(saved).size > 0);
  assert.equal(
    fs.readFileSync(path.join(output, "short.mp3"), "utf8"),
    "original",
  );

  await click(row("silent.mp4") + " .item");
  await start();
  await until("!!document.querySelector('.failed')");
  await click("button[aria-expanded=false]");
  await until(
    "document.querySelector('.failed')?.innerText.includes('No audio track')",
  );
  await click("button[aria-expanded=true]");
  await until("!document.querySelector('.error-details')");
  assert.equal(await badge(), "");
  await filter("Failed", 1);
  await filter("Completed", 1);
  assert.equal(
    await evaluate(
      "['nav','aside','main'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth})",
    ),
    true,
  );
  await click(".job-actions button:first-child");
  await click(".job-actions button:nth-child(2)");
  await wait(100);
  assert.deepEqual(opened, [
    ["open", saved],
    ["reveal", saved],
  ]);
  console.log(
    "Checking that an invalid job ID is rejected. A Saved output unavailable error is expected.",
  );
  assert.equal(
    await evaluate(
      "window.desktop.access('fake-id','open').then(()=>false,()=>true)",
    ),
    true,
  );
  assert.equal(opened.length, 2);
  await filter("All", 3);
  await click("nav button:last-child");
  await page("Settings");
  await click("nav button:nth-child(5)");
  await page("Review queue");
  for (const status of ["completed", "failed", "cancelled"])
    assert.equal(await evaluate("!!" + element("." + status)), true);
  assert.deepEqual(fs.readdirSync(output).sort(), [
    "short (1).mp3",
    "short.mp3",
  ]);
  console.log(
    "Verified output, duplicate protection, errors and retained results passed",
  );

  // Retry the silent input as video. The last failed MP3 attempt must be
  // replaced by the new job, while the other files retain their results.
  const silent = row("silent.mp4");
  const select = async (index, value) => {
    await evaluate(`(() => {
      const field = document.querySelectorAll("aside select")[${index}];
      field.value = ${JSON.stringify(value)};
      field.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  };
  await click(silent + " .item");
  await page("Converter");
  await select(0, "WEBM");
  await until("document.querySelectorAll('aside select').length === 3");
  await select(1, "Balanced");
  await select(2, "854 × 480");
  await until(
    "document.querySelector('aside .primary').textContent.includes('WEBM')",
  );
  const exportVisible =
    "document.querySelector('aside .primary').getBoundingClientRect().bottom <= document.querySelector('aside').getBoundingClientRect().bottom";
  assert.equal(await evaluate(exportVisible), true);
  win.setSize(1260, 830);
  await until("window.innerWidth > 950");
  assert.equal(await evaluate(exportVisible), true);
  await start();
  await until(
    element(silent + " .running") + "?.innerText.includes('Encoding WEBM')",
  );
  assert.equal(
    await evaluate(
      element(silent + " .running") +
        ".innerText.includes('Balanced · 854 × 480')",
    ),
    true,
  );
  await click("nav button:last-child");
  await page("Settings");
  await click("nav button:nth-child(5)");
  await page("Review queue");
  await click(".cancel");
  await until("!!" + element(silent + " .cancelled"));
  assert.equal(fs.existsSync(path.join(output, "silent.webm")), false);

  await click(silent + " .item");
  await page("Converter");
  await select(0, "MKV");
  await select(2, "854 × 480");
  await start();
  await until(
    element(silent + " .completed") +
      "?.innerText.includes('MKV saved and verified · Balanced · 854 × 480')",
  );
  assert.equal(
    await evaluate(element(silent + " .completed p") + ".textContent"),
    path.join(output, "silent.mkv"),
  );
  assert.ok(fs.statSync(path.join(output, "silent.mkv")).size > 0);
  console.log(
    "Video settings, navigation, cancellation and silent video export passed",
  );

  await click(long + " .item");
  await start();
  await until("!!document.querySelector('.running')");
  win.close();
  await until(
    "document.querySelector('.cancelled')?.innerText.includes('Close again')",
  );
  assert.deepEqual(fs.readdirSync(output).sort(), [
    "short (1).mp3",
    "short.mp3",
    "silent.mkv",
  ]);
  console.log("Window close cancelled the active export and cleaned up");

  await filter("Completed", 2);
  await click(".clear-completed");
  await until("document.querySelectorAll('.completed').length===0");
  assert.ok(fs.statSync(saved).size > 0);
  await click("nav button:nth-child(6)");
  await page("History");
  await until("document.querySelectorAll('.completed').length===2");
  await click("nav button:first-child");
  await page("Converter");
  await click(".tabs button:last-child");
  await until("document.querySelectorAll('article').length === 0");
  await send("DOM.setFileInputFiles", {
    nodeId,
    files: ["long.wav", "broken.png", "short.wav", "photo.png"].map((name) =>
      path.join(dir, name),
    ),
  });
  await until("document.querySelectorAll('article').length === 4");
  await select(0, "AVIF");
  await select(1, "Balanced");
  await until(
    "document.querySelector('aside .primary').textContent.includes('AVIF')",
  );
  win.setSize(950, 650);
  await until("window.innerWidth <= 950");
  assert.equal(await evaluate(exportVisible), true);
  await start();
  await until("!!document.querySelector('.completed, .failed')");
  assert.equal(
    await evaluate("document.querySelector('.completed p')?.textContent"),
    path.join(output, "photo.avif"),
    await evaluate("document.body.innerText"),
  );
  const batch = async () => {
    await until("!!document.querySelector('aside .start-batch:enabled')");
    await click("aside .start-batch");
    await until(
      "document.querySelectorAll('.queued').length === 3 && !!document.querySelector('.running')",
    );
  };
  await batch();
  assert.equal(
    await evaluate(
      "!!document.querySelector('article[data-status=Queued] .remove:enabled')",
    ),
    true,
  );
  await click("nav button:last-child");
  await page("Settings");
  await click("nav button:nth-child(5)");
  await page("Review queue");
  assert.equal(await badge(), "4");
  await click("aside .stop-batch");
  await until("document.querySelectorAll('.cancelled').length === 4");
  assert.equal(fs.existsSync(path.join(output, "photo (1).avif")), false);
  await batch();
  await click(row("short.wav") + " .job-actions button:first-child");
  await until(
    "document.querySelector('footer').innerText.includes('will start next')",
  );
  await click(".cancel");
  await until(
    "document.querySelector('.batch-tally')?.innerText.includes('2 saved · 1 failed · 1 cancelled')",
  );
  await until("!!document.querySelector('aside .retry')");
  assert.ok(fs.statSync(path.join(output, "photo (1).avif")).size > 0);
  assert.ok(fs.statSync(path.join(output, "short (2).mp3")).size > 0);
  assert.equal(fs.existsSync(path.join(output, "long.mp3")), false);
  win.setSize(1260, 830);
  fs.copyFileSync(path.join(dir, "photo.png"), path.join(dir, "broken.png"));
  await click("aside .retry");
  await until("!!" + element(row("broken.png") + " .completed"));
  assert.ok(fs.statSync(path.join(output, "broken.webp")).size > 0);
  assert.equal(fs.existsSync(path.join(output, "photo (2).avif")), false);
  assert.equal(
    fs.readdirSync(output).some((name) => name.startsWith(".mediacuckoo-")),
    false,
  );
  console.log(
    "Image export, batch stop, per-file cancellation, failure isolation and retry passed",
  );
  assert.equal(await badge(), "");
  await filter("Completed", 4);
  await click("nav button:nth-child(6)");
  await page("History");
  await until("document.querySelectorAll('.completed').length===6");
  await click(".again");
  await page("Converter");
  await until("!!" + element(row("broken.webp")));
  await start();
  await until("!!" + element(row("broken.webp") + " .completed"));
  assert.ok(fs.statSync(path.join(output, "broken (1).webp")).size > 0);
  const loaded = require("node:events").once(wc, "did-finish-load");
  wc.reload();
  await loaded;
  await page("Converter");
  await click("nav button:nth-child(5)");
  await page("Review queue");
  await until("document.querySelectorAll('.completed').length===5");
  assert.equal(await badge(), "");
  await click(".clear-queue");
  await until("!document.querySelector('.completed')");
  await click("nav button:nth-child(6)");
  await page("History");
  await until("document.querySelectorAll('.completed').length===7");
  assert.ok(fs.statSync(saved).size > 0);
  console.log(
    "Status filters, badge, Escape, footer, convert again, retained outputs and persistent History passed",
  );
}
