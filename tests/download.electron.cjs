const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const { serveMedia } = require("./download-fixture.cjs");

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "MediaCuckoo link UI "));
  try {
    fs.mkdirSync(path.join(dir, "output"));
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
  const output = path.join(dir, "output");
  app.setPath("userData", path.join(dir, "profile"));
  dialog.showOpenDialog = async () => ({
    canceled: false,
    filePaths: [output],
  });
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.once("did-finish-load", async () => {
      const server = await serveMedia(dir);
      try {
        await checkDownloads(win, server, output);
        app.exit(0);
      } catch (error) {
        console.error(error);
        app.exit(1);
      } finally {
        server.close();
      }
    });
  });
  require("../desktop/main.cjs");
}

async function checkDownloads(win, { url, recover, resume }, output) {
  const wc = win.webContents;
  const evaluate = (code) => wc.executeJavaScript(code);
  const click = (selector) =>
    evaluate(
      "document.querySelector(" + JSON.stringify(selector) + ").click()",
    );
  async function until(condition) {
    for (let i = 0; i < 400; i++) {
      if (await evaluate(condition)) return;
      await wait(50);
    }
    throw Error(
      condition + " timed out\n" + (await evaluate("document.body.innerText")),
    );
  }
  const fill = (text) =>
    evaluate(`(()=>{
    const field = document.querySelector('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,${JSON.stringify(text)});
    field.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await until("!!document.querySelector('nav')");
  await click("nav button:nth-child(2)");
  await until("document.body.innerText.includes('yt-dlp detected')");
  await click("aside .folder");
  await fill("file:///C:/not-allowed");
  await until("!!document.querySelector('textarea[aria-invalid=true]')");
  assert.equal(
    await evaluate("document.querySelector('aside .primary').disabled"),
    true,
  );
  const demo = url + "/demo.mp4?token=private";
  await fill([url + "/slow.mp4", demo, demo].join("\n"));
  await until("document.body.innerText.includes('1 duplicate ignored')");
  await evaluate(
    "const format = document.querySelector('select'); format.value='MP3';format.dispatchEvent(new Event('change',{bubbles:true}));",
  );
  await until(
    "document.querySelector('aside .primary').textContent.includes('MP3 (2)')",
  );
  await click("nav button:last-child");
  await click("nav button:nth-child(2)");
  await until("!!document.querySelector('aside .primary:enabled')");
  win.setSize(950, 650);
  await until("window.innerWidth<=950");
  assert.equal(
    await evaluate(
      "document.querySelector('aside .primary').getBoundingClientRect().bottom <= document.querySelector('aside').getBoundingClientRect().bottom",
    ),
    true,
  );
  await click("aside .primary");
  await until("document.querySelector('.running progress')?.value > 0");
  assert.equal(
    await evaluate("document.querySelectorAll('.download-row').length"),
    2,
  );
  assert.equal(await evaluate("!!document.querySelector('.queued')"), true);
  await click("nav button:first-child");
  await until("document.querySelector('h1').textContent==='Converter'");
  await click("nav button:nth-child(5)");
  await until("!!document.querySelector('.running + .job-actions .cancel')");
  const badge = () =>
    evaluate("document.querySelector('nav em')?.textContent ?? ''");
  assert.equal(await badge(), "2");
  await click(".running + .job-actions .pause");
  await until("!!document.querySelector('.paused')");
  assert.equal(await badge(), "1");
  await click(".resume");
  await until("document.querySelector('.running progress')?.value > 0");
  assert.equal(await badge(), "2");
  await click(".running + .job-actions .cancel");
  await until(
    "document.querySelector('.batch-tally')?.innerText.includes('1 saved · 0 failed · 1 cancelled')",
  );
  assert.equal(
    await evaluate("document.body.innerText.includes('token=private')"),
    false,
  );
  assert.deepEqual(fs.readdirSync(output), ["demo.mp3"]);
  assert.ok(fs.statSync(path.join(output, "demo.mp3")).size > 0);
  assert.equal(
    await evaluate("!!document.querySelector('.start-batch')"),
    false,
  );
  await until(
    "!!document.querySelector('.download-row button[aria-label]:enabled')",
  );
  await click(".download-row button[aria-label]");
  await until("document.querySelectorAll('.download-row').length===1");
  assert.equal(await badge(), "");
  console.log(
    "Link validation, duplicate filtering, navigation, cancellation, MP3 download and cleanup passed",
  );
  await click("nav button:nth-child(2)");
  await until("document.body.innerText.includes('yt-dlp detected')");
  await fill(
    [url + "/resume.mp4", url + "/retry.mp4", url + "/unneeded.mp4"].join("\n"),
  );
  await until("!!document.querySelector('aside .primary:enabled')");
  await click("aside .primary");
  await until("document.querySelector('.running progress')?.value > 0");
  await click(".pause");
  await until("!!document.querySelector('.paused')");
  assert.equal(await badge(), "2");
  await click("article[data-status=Queued]:last-of-type .remove");
  await until("document.querySelectorAll('.queued').length===1");
  assert.equal(await badge(), "1");
  await click("button[data-filter=Paused]");
  await until("document.querySelectorAll('.job-card').length===1");
  resume();
  await click(".resume");
  await click("button[data-filter=All]");
  await until("!!document.querySelector('.failed')");
  assert.ok(fs.statSync(path.join(output, "resume.mp3")).size > 0);
  assert.equal(await badge(), "");
  await click("button[aria-expanded=false]");
  await until(
    "document.querySelector('.error-details')?.innerText.includes('not found')",
  );
  recover();
  await click("article[data-status=Failed] .retry");
  await until("document.querySelectorAll('.completed').length===3");
  assert.equal(await badge(), "");
  assert.deepEqual(fs.readdirSync(output).sort(), [
    "demo.mp3",
    "resume.mp3",
    "retry.mp3",
  ]);
  await click(".clear-completed");
  await until("!document.querySelector('.completed')");
  await click("nav button:nth-child(6)");
  await until("document.querySelectorAll('.completed').length===3");
  assert.equal(
    await evaluate(
      "JSON.stringify(document.body.innerText).includes('private')",
    ),
    false,
  );
  await click(".again");
  await until("document.querySelector('h1').textContent==='Converter'");
  await until(
    "!!document.querySelector('article strong[title=\"retry.mp3\"]')",
  );
  console.log(
    "Real download pause/resume, waiting removal, failure, retry, History and offline reuse passed",
  );
}
