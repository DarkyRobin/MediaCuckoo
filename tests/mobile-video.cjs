const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const ffmpeg = (args) =>
  execFileSync(
    require("ffmpeg-static"),
    ["-nostdin", "-v", "error", "-xerror", ...args],
    { maxBuffer: 8000000 },
  );
function fixtures(dir) {
  ffmpeg([
    "-n",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=15:duration=2",
    "-c:v",
    "libx264",
    "-crf",
    "4",
    path.join(dir, "small.mp4"),
  ]);
}
async function check({ screenshot, wc, dir, evalUI, click, waitFor, saved }) {
  const goto = async (page) => click("nav button:nth-child(" + page + ")");
  const input = async (selector, value, index = 0) =>
    evalUI(
      `(()=>{const node=document.querySelectorAll('${selector}')[${index}];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(node,"${value}");node.dispatchEvent(new Event("input",{bubbles:true}));})()`,
    );
  const pick = async (name, source = "movie.mp4") => {
    const b64 = fs.readFileSync(path.join(dir, source)).toString("base64");
    await evalUI(
      `(()=>{const d=new DataTransfer(),i=document.querySelector("input[type=file]");d.items.add(new File([Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0))],"${name}.mp4",{type:"video/mp4"}));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}));})()`,
    );
    await waitFor("!!document.querySelector('.primary:enabled')");
  };
  const exported = async (name, ext) => {
    await click(".primary");
    await waitFor(
      "!!document.querySelector('article:last-child')&&!document.querySelector('nav b')",
    );
    assert.ok(
      await evalUI("!!document.querySelector('video')"),
      await evalUI("document.body.innerText"),
    );
    await click(".accent");
    const file = name + "-converted." + ext;
    for (let i = 0; i < 180 && !saved.has(file); i++)
      await new Promise((r) => setTimeout(r, 50));
    assert.ok(saved.has(file), file);
  };
  const clear = async () => {
    await click(".clear");
    await waitFor("!document.querySelector('.accent')");
    await goto(1);
  };
  await clear();
  await click(".modes button:nth-child(2)");
  await waitFor("document.querySelector('h1').innerText==='Convert video'");
  await screenshot("mobile-video.png");
  await pick("movie");
  await exported("movie", "mp4");
  await clear();
  await click("section .formats button:nth-child(2)");
  await pick("clip");
  await exported("clip", "webm");
  await clear();
  await click(".tools button:nth-child(3)");
  await input(".number", "0.4", 0);
  await input(".number", "1.4", 1);
  await input(".number", "4", 2);
  await click("input[type=checkbox]");
  await pick("edited");
  await exported("edited", "webm");
  await screenshot("mobile-queue.png");
  await clear();
  await click(".tools button:nth-child(2)");
  await pick("small", "small.mp4");
  await exported("small", "webm");
  await clear();
  console.log("Mobile MP4, WebM, trim, crop, mute and compression passed");
  // The test origin serves only the generated file. No external media or credentials are used.
  let requests = 0;
  wc.session.protocol.handle("https", (request) => {
    if (new URL(request.url).host !== "media.example")
      return new Response(null, { status: 404 });
    requests++;
    const body = fs.readFileSync(path.join(dir, "movie.mp4"));
    return new Response(body, {
      status: requests === 1 ? 503 : 200,
      headers: {
        "Content-Type": "video/mp4",
        "Access-Control-Allow-Origin": "*",
        "Content-Length": String(body.length),
      },
    });
  });
  await goto(2);
  await screenshot("mobile-download.png");
  assert.ok(
    await evalUI(
      "document.querySelector('.link svg').getBoundingClientRect().top>document.querySelector('header').getBoundingClientRect().bottom",
    ),
  );
  await waitFor("!!document.querySelector('input[type=url]')");
  await input(
    "input[type=url]",
    "https://media.example/clip.mp4?private=token",
  );
  await click(".primary");
  await waitFor(
    "document.body.innerText.includes('503') && !document.querySelector('nav b')",
  );
  await evalUI(
    "Array.from(document.querySelectorAll('article')).find(el=>el.innerText.includes('503')).querySelector('button').click()",
  );
  await waitFor(
    "!!document.querySelector('video')&&!document.querySelector('nav b')",
  );
  assert.equal(requests, 2);
  await goto(2);
  await input("input[type=url]", "https://media.example/cancel.mp4");
  await evalUI(
    `(()=>{const observer=new MutationObserver(()=>{const button=document.querySelector('[data-status="Downloading"] .actions button');if(button){observer.disconnect();button.click()}});observer.observe(document.body,{childList:true,subtree:true,attributes:true});document.querySelector(".primary").click()})()`,
  );
  await waitFor(
    "!!document.querySelector('[data-status=Cancelled]')&&!document.querySelector('nav b')",
  );
  await goto(3);
  await waitFor("document.body.innerText.includes('Download · Web')");
  const count = await evalUI("document.querySelectorAll('article').length");
  assert.equal(count, 14);
  const reload = async () => {
    const loaded = new Promise((resolve) =>
      wc.once("did-finish-load", resolve),
    );
    wc.reload();
    await loaded;
    await waitFor("!!document.querySelector('.modes')");
  };
  await reload();
  await goto(4);
  await waitFor("!!document.querySelector('video')");
  assert.equal(
    await evalUI("!!document.querySelector('[data-status=Cancelled]')"),
    false,
  );
  assert.ok(!(await evalUI("document.body.innerText")).includes("token"));
  await evalUI("document.querySelector('video').load()");
  await waitFor("document.querySelector('video').readyState>=1");
  await clear();
  await reload();
  await goto(3);
  await waitFor("document.querySelectorAll('article').length===" + count);
  await screenshot("mobile-history.png");
  await goto(4);
  assert.equal(await evalUI("document.querySelectorAll('.accent').length"), 0);
  assert.equal(
    await evalUI("document.querySelectorAll('[data-status=Failed]').length"),
    2,
  );
  await goto(3);
  await waitFor("!!document.querySelector('.clear')");
  await click(".clear");
  await click(".primary");
  await waitFor("!document.querySelector('article')");
  await goto(4);
  assert.equal(
    await evalUI("document.querySelectorAll('[data-status=Failed]').length"),
    2,
  );
  console.log(
    "Direct file request, 503 retry, persisted playback, Queue and History isolation passed",
  );
  await goto(1);
  await click(".modes button:nth-child(2)");
  await click("section .formats button:nth-child(2)");
  await pick("restart");
  const loaded = new Promise((resolve) => wc.once("did-finish-load", resolve));
  await evalUI(
    `(()=>{const observer=new MutationObserver(()=>{if(document.querySelector('[data-status="Converting"]')){observer.disconnect();location.reload()}});observer.observe(document.body,{childList:true,subtree:true,attributes:true});document.querySelector(".primary").click()})()`,
  );
  await loaded;
  await waitFor("!!document.querySelector('.modes')");
  await goto(4);
  await waitFor("document.body.innerText.includes('Interrupted.')");
  assert.equal(await evalUI("document.querySelector('nav b')===null"), true);
  await evalUI(
    "Array.from(document.querySelectorAll('article')).find(article=>article.innerText.includes('restart')).querySelector('button').click()",
  );
  await waitFor(
    "!!document.querySelector('video')&&!document.querySelector('nav b')",
  );
  await clear();
  await click(".modes button:nth-child(2)");
  await click(".tools button:nth-child(2)");
  await input(".number", "1");
  await pick("impossible");
  await click(".primary");
  await waitFor(
    "document.body.innerText.includes('Target too small')&&!document.querySelector('nav b')",
  );
  assert.equal(await evalUI("!!document.querySelector('.accent')"), false);
  console.log(
    "Interrupted conversion recovered for manual retry and impossible target rejected",
  );
  await goto(1);
  await click(".modes button:last-child");
  const wav = fs.readFileSync(path.join(dir, "tone.wav")).toString("base64");
  for (const [name, mode] of [
    ["cut", 3],
    ["packed", 2],
  ]) {
    await click(".tools button:nth-child(" + mode + ")");
    if (name === "cut") {
      await input(".number", "0.5", 0);
      await input(".number", "1.5", 1);
    }
    await evalUI(
      `(()=>{const d=new DataTransfer(),i=document.querySelector('input[accept="audio/*"]');d.items.add(new File([Uint8Array.from(atob("${wav}"),c=>c.charCodeAt(0))],"${name}.wav",{type:"audio/wav"}));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}));})()`,
    );
    await waitFor("!!document.querySelector('.primary:enabled')");
    await click(".primary");
    await waitFor(
      "!!document.querySelector('audio')&&!document.querySelector('nav b')",
    );
    await click(".accent");
    const file = name + "-converted.mp3";
    for (let n = 0; n < 160 && !saved.has(file); n++)
      await new Promise((r) => setTimeout(r, 50));
    assert.ok(saved.has(file), file);
    await clear();
  }
  await click(".modes button:first-child");
  await click(".tools button:nth-child(2)");
  await evalUI(
    `(async()=>{const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=1024;const ctx=canvas.getContext("2d");ctx.fillStyle="blue";ctx.fillRect(0,0,1024,1024);const blob=await new Promise(r=>canvas.toBlob(r));const d=new DataTransfer(),i=document.querySelector("input[type=file]");d.items.add(new File([blob],"packed.png",{type:blob.type}));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}))})()`,
  );
  await waitFor("!!document.querySelector('.primary:enabled')");
  await click(".primary");
  await waitFor("!!document.querySelector('[data-status=Completed] .thumb')");
  assert.match(
    await evalUI("document.querySelector('[data-status=Completed]').innerText"),
    /Compression/,
  );
  console.log("Audio trim, audio compression and image compression passed");
}
function verify(dir) {
  const cut = ffmpeg([
    "-i",
    path.join(dir, "cut-converted.mp3"),
    "-f",
    "s16le",
    "pipe:1",
  ]);
  assert.ok(Math.abs(cut.length / (44100 * 4) - 1) < 0.12);
  assert.ok(
    fs.statSync(path.join(dir, "packed-converted.mp3")).size <=
      0.75 * fs.statSync(path.join(dir, "tone.wav")).size,
  );
  for (const name of [
    "clip-converted.webm",
    "movie-converted.mp4",
    "edited-converted.webm",
    "small-converted.webm",
  ]) {
    const edit = name.startsWith("edited"),
      small = name.startsWith("small"),
      file = path.join(dir, name);
    const input = ["-f", name.endsWith("mp4") ? "mov" : "webm", "-i", file];
    const raw = ffmpeg([
      ...input,
      "-map",
      "0:v:0",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "pipe:1",
    ]);
    const pixels = small ? 320 * 180 : edit ? 152 * 82 : 160 * 90;
    const frames = raw.length / pixels;
    assert.ok(
      Number.isInteger(frames) &&
        Math.abs(frames - (small ? 30 : edit ? 25 : 50)) <= 1,
      name + " frame count " + frames,
    );
    if (small)
      assert.ok(
        fs.statSync(file).size <=
          0.75 * fs.statSync(path.join(dir, "small.mp4")).size,
      );
    if (!edit && !small)
      assert.ok(
        ffmpeg([...input, "-map", "0:a:0", "-f", "s16le", "pipe:1"]).length >
          100000,
      );
    if (edit)
      assert.throws(
        () =>
          execFileSync(
            require("ffmpeg-static"),
            ["-v", "error", ...input, "-map", "0:a:0", "-f", "s16le", "pipe:1"],
            { stdio: "pipe" },
          ),
        /matches no streams/,
      );
  }
  console.log(
    "FFmpeg decoded four mobile videos and checked frame counts, sound and compression target",
  );
}
module.exports = { fixtures, check, verify };
