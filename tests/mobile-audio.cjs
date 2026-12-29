const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function fixtures(dir) {
  const render = (name, args) =>
    execFileSync(require("ffmpeg-static"), [
      "-nostdin",
      "-v",
      "error",
      "-n",
      ...args,
      path.join(dir, name),
    ]);
  const sound = [
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2:sample_rate=48000",
  ];
  const video = ["-f", "lavfi", "-i", "color=c=red:s=160x90:d=2"];
  render("tone.wav", sound);
  render("low.flac", sound);
  render("high.m4a", [...sound, "-c:a", "aac"]);
  render("movie.mp4", [...video, ...sound, "-c:v", "libx264", "-c:a", "aac"]);
  render("silent.mp4", [...video, "-an"]);
  render("voice.mp3", [...sound, "-b:a", "128k"]);
}

async function check({ screenshot, dir, evalUI, click, waitFor, saved }) {
  const choose = async (type, names) => {
    const files = names.map((name) => ({
      name,
      base64: fs.readFileSync(path.join(dir, name)).toString("base64"),
    }));
    await evalUI(`(()=>{
      const input=document.querySelector('input[accept="${type}/*"]');
      const d=new DataTransfer();
      for(const {name,base64} of ${JSON.stringify(files)}){
        const mime=name.endsWith(".mp4")?"video/mp4":name.endsWith(".mp3")?"audio/mpeg":name.endsWith(".flac")?"audio/flac":name.endsWith(".m4a")?"audio/mp4":"audio/wav";
        d.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name,{type:mime}));
      }
      input.files=d.files;
      input.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
  };

  await click(".clear");
  await waitFor("!document.querySelector('.accent')");
  await click("nav button:first-child");
  await click(".modes button:last-child");
  await waitFor("!!document.querySelector('.audio-pickers')");
  assert.equal(
    await evalUI("document.querySelector('select').value"),
    "192 kbps",
  );
  await waitFor(
    "document.querySelector('.primary').getBoundingClientRect().bottom<document.querySelector('footer').getBoundingClientRect().top",
  );
  await screenshot("mobile-audio.png");
  await choose("video", ["silent.mp4", "movie.mp4"]);
  await choose("audio", ["tone.wav"]);
  await waitFor("document.querySelectorAll('.file').length===3");
  await click(".primary");
  await waitFor("!!document.querySelector('nav b')");
  await click("nav button:first-child");
  await click("nav button:last-child");
  await waitFor("!document.querySelector('nav b')");
  const text = await evalUI("document.body.innerText");
  assert.match(text, /No audio track/);
  assert.equal(
    await evalUI("document.querySelectorAll('audio').length"),
    2,
    text,
  );
  const save = async (index, file) => {
    await evalUI(`document.querySelectorAll('.accent')[${index}].click()`);
    for (let n = 0; n < 100 && !saved.has(file); n++)
      await new Promise((r) => setTimeout(r, 50));
    assert.ok(saved.has(file), file);
  };
  await save(0, "movie-converted.mp3");
  await save(1, "tone-converted.mp3");
  await click(".clear");
  await waitFor("!document.querySelector('.accent')");
  await click("nav button:first-child");
  for (const [file, kbps] of [
    ["low.flac", 128],
    ["high.m4a", 320],
  ]) {
    await evalUI(
      `(()=>{const s=document.querySelector('select');s.value='${kbps} kbps';s.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await choose("audio", [file]);
    await waitFor("!!document.querySelector('.primary:enabled')");
    await click(".primary");
    await waitFor("!!document.querySelector('[data-status=Completed] audio')");
    await save(0, file.split(".")[0] + "-converted.mp3");
    await click(".clear");
    await waitFor("!document.querySelector('.accent')");
    await click("nav button:first-child");
  }
  await click(".formats button:nth-child(2)");
  await choose("audio", ["voice.mp3"]);
  await waitFor("!!document.querySelector('.primary:enabled')");
  await evalUI(
    `(()=>{const observer=new MutationObserver(()=>{const cancel=document.querySelector('[data-status=Converting] button');if(cancel){observer.disconnect();cancel.click()}});observer.observe(document.body,{childList:true,subtree:true});document.querySelector('.primary').click()})()`,
  );
  await waitFor(
    "!!document.querySelector('[data-status=Cancelled] button:enabled')",
  );
  await click("[data-status=Cancelled] button:first-child");
  await waitFor("!!document.querySelector('[data-status=Completed] audio')");
  await save(0, "voice-converted.wav");
  console.log(
    "Mobile audio batch, silent video error, navigation, cancellation, retry and previews passed",
  );
}

function verify(dir) {
  for (const name of [
    "tone-converted.mp3",
    "movie-converted.mp3",
    "voice-converted.wav",
    "low-converted.mp3",
    "high-converted.mp3",
  ]) {
    const file = path.join(dir, name);
    const raw = execFileSync(require("ffmpeg-static"), [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-f",
      name.endsWith("wav") ? "wav" : "mp3",
      "-i",
      file,
      "-f",
      "s16le",
      "pipe:1",
    ]);
    assert.ok(
      Math.abs(raw.length / (44100 * 4) - 2) < 0.15,
      name + " unexpected PCM length " + raw.length,
    );
    let crossings = 0;
    for (let i = 4; i < raw.length; i += 4)
      if (raw.readInt16LE(i - 4) <= 0 && raw.readInt16LE(i) > 0) crossings++;
    assert.ok(
      Math.abs(crossings - 880) < 60,
      name + " unexpected tone " + crossings,
    );
    if (name.endsWith(".mp3")) {
      const kbps = name.startsWith("high")
        ? 320
        : name.startsWith("low")
          ? 128
          : 192;
      assert.ok(
        Math.abs(fs.statSync(file).size - kbps * 250) < 4000,
        name + " unexpected bitrate",
      );
    }
  }
  console.log(
    "FFmpeg decoded all five exports and verified the expected tone, duration and MP3 size",
  );
}
module.exports = { fixtures, check, verify };
