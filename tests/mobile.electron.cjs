const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "Cuckoo mobile "));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    require("./mobile-audio.cjs").fixtures(dir);
    require("./mobile-video.cjs").fixtures(dir);
    execFileSync(require("electron"), [__filename, dir], {
      env,
      stdio: "inherit",
      timeout: 280000,
    });
    require("./mobile-audio.cjs").verify(dir);
    require("./mobile-video.cjs").verify(dir);
    verifyFiles(dir)
      .catch((e) => {
        console.error(e);
        process.exitCode = 1;
      })
      .finally(() =>
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }),
      );
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
} else {
  const { app, BrowserWindow } = require("electron");
  const dir = process.argv.at(-1);
  if (process.env.MOBILE_SCREENSHOT) app.disableHardwareAcceleration();
  app.setPath("userData", path.join(dir, "profile"));
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        useContentSize: true,
        width: 390,
        height: 844,
        webPreferences: {
          sandbox: true,
          offscreen: Boolean(process.env.MOBILE_SCREENSHOT),
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      });
      const wc = win.webContents;
      async function screenshot(name) {
        if (!process.env.MOBILE_SCREENSHOT) return;
        // Wait for a freshly painted frame even when Windows hides the test window.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const png = await new Promise((resolve, reject) => {
          const timer = setTimeout(
            () => reject(Error("Missing offscreen frame")),
            8000,
          );
          wc.once("paint", (_event, _dirty, frame) => {
            clearTimeout(timer);
            resolve(frame.toPNG());
          });
          wc.invalidate();
        });
        fs.writeFileSync(path.resolve("release", name), png);
      }
      wc.on("console-message", (details) => {
        if (details.level === "error")
          console.error(details.message.slice(0, 300));
      });
      const saved = new Set();
      wc.session.on("will-download", (_, item) => {
        const name = item.getFilename();
        assert.match(
          name,
          /^((clip|edited|movie|small)-converted\.(webm|mp4)|portrait-converted\.(webp|jpg|png)|(tone|movie|voice|low|high|cut|packed)-converted\.(mp3|wav))$/,
        );
        item.setSavePath(path.join(dir, name));
        item.once("done", (_, state) => {
          if (state === "completed") saved.add(name);
        });
      });
      const evalUI = (code) =>
        wc.executeJavaScript(code).catch(async (e) => {
          console.error(
            code.slice(0, 100),
            await wc.executeJavaScript("document.body.innerText.slice(0,400)"),
          );
          throw e;
        });
      const click = (selector) =>
        evalUI(
          "document.querySelector(" + JSON.stringify(selector) + ").click()",
        );
      async function waitFor(code) {
        for (let i = 0; i < 400; i++) {
          if (await evalUI(code)) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw Error(
          code + " timed out. " + (await evalUI("document.body.innerText")),
        );
      }
      async function select(corrupt = false) {
        await evalUI(`(async()=>{
        const canvas=document.createElement("canvas");
        canvas.width=1200;canvas.height=1500;
        const ctx=canvas.getContext("2d");
        ctx.fillStyle="red";ctx.fillRect(300,300,500,500);
        const png=await new Promise(done=>canvas.toBlob(done));
        const data=new DataTransfer();
        if(${corrupt})data.items.add(new File(["bad"],"corrupt.png",{type:"image/png"}));
        data.items.add(new File([png],"portrait.png",{type:"image/png"}));
        const input=document.querySelector("input");
        input.files=data.files;
        input.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
        await waitFor("!!document.querySelector('.primary:enabled')");
      }
      await win.loadFile(path.resolve("release/MediaCuckoo-Mobile.html"));
      await waitFor("!!document.querySelector('.primary:disabled')");
      assert.equal(await evalUI("typeof window.require"), "undefined");
      wc.debugger.attach("1.3");
      for (const [width, height] of [
        [320, 568],
        [412, 915],
        [390, 844],
      ]) {
        await wc.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await waitFor("innerWidth===" + width);
        assert.ok(
          await evalUI("document.documentElement.scrollWidth<=innerWidth"),
        );
        if (width === 390) {
          await waitFor(
            "document.querySelector('.primary').getBoundingClientRect().bottom<document.querySelector('footer').getBoundingClientRect().top",
          );
          await screenshot("mobile-preview.png");
        }
      }
      const options = ["webp", "png", "jpg"];
      for (const [i, ext] of options.entries()) {
        await click(".formats button:nth-child(" + (i + 1) + ")");
        await select(i === 0);
        await evalUI(
          `(()=>{const s=document.querySelector('label:last-child select');s.selectedIndex=3;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
        );
        await click(".primary");
        if (i === 0) {
          await click("nav button:first-child");
          await waitFor("!!document.querySelector('.pick')");
          await click("nav button:last-child");
          await waitFor("!!document.querySelector('[data-status=Failed]')");
        }
        await waitFor(
          "!!document.querySelector('[data-status=Completed] .accent')",
        );
        assert.equal(
          await evalUI("document.querySelector('nav b')===null"),
          true,
        );
        await click(".accent");
        for (let n = 0; n < 100 && !saved.has("portrait-converted." + ext); n++)
          await new Promise((r) => setTimeout(r, 40));
        assert.ok(fs.existsSync(path.join(dir, "portrait-converted." + ext)));
        await click(".clear");
        await waitFor("!document.querySelector('[data-status=Completed]')");
        await click("nav button:first-child");
      }
      await select();
      await evalUI(
        `(()=>{const obs=new MutationObserver(()=>{const cancel=document.querySelector("[data-status=Converting] button");if(cancel){obs.disconnect();cancel.click()}});obs.observe(document.body,{childList:true,subtree:true});document.querySelector(".primary").click()})()`,
      );
      await waitFor("!!document.querySelector('[data-status=Cancelled]')");
      await click("[data-status=Cancelled] button:first-child");
      await waitFor("!!document.querySelector('[data-status=Completed]')");
      console.log(
        "Mobile navigation, failure isolation, cancellation, retry, queue clearing and downloads passed",
      );
      await require("./mobile-audio.cjs").check({
        screenshot,
        dir,
        evalUI,
        click,
        waitFor,
        saved,
      });
      await require("./mobile-video.cjs").check({
        screenshot,
        wc,
        dir,
        evalUI,
        click,
        waitFor,
        saved,
      });
      app.exit(0);
    })
    .catch((e) => {
      console.error(e);
      app.exit(1);
    });
}

async function verifyFiles(dir) {
  const sharp = require("sharp");
  for (const ext of ["png", "webp", "jpg"]) {
    const image = sharp(
      fs.readFileSync(path.join(dir, "portrait-converted." + ext)),
    );
    const meta = await image.metadata();
    assert.equal(meta.format, ext === "jpg" ? "jpeg" : ext);
    assert.equal(meta.width, 480);
    assert.equal(meta.height, 600);
    const pixel = await image
      .extract({ left: 1, top: 1, width: 1, height: 1 })
      .ensureAlpha()
      .raw()
      .toBuffer();
    if (ext === "jpg") assert.ok(pixel.every((v) => v >= 250));
    else assert.equal(pixel[3], 0);
  }
  console.log(
    "Verified WebP, PNG and JPG formats, portrait resizing, transparency and white JPEG background",
  );
}
