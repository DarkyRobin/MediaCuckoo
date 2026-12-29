import { build } from "vite";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Build one UI twice from the same bundle. Capacitor serves local files,
// while the portable preview runs from Downloads without a server.
const [bundle] = await build({
  configFile: false,
  worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    target: "chrome100",
    lib: { entry: "src/main.tsx", name: "MediaCuckoo", formats: ["iife"] },
  },
});
const js = bundle.output.find((file) => file.type === "chunk").code;
const css = bundle.output.find((file) => file.fileName.endsWith(".css")).source;
const inline = js.replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(inline).digest("base64");
const notices = await Promise.all(
  [
    "mediabunny/LICENSE",
    "@mediabunny/mp3-encoder/LICENSE",
    "@mediabunny/mp3-encoder/licenses/lame/LICENSE",
    "@mediabunny/mp3-encoder/licenses/lame/COPYING",
  ].map(
    async (file) =>
      file + "\n" + (await readFile("node_modules/" + file, "utf8")),
  ),
);
const credits =
  "Mediabunny and @mediabunny/mp3-encoder 1.66.8 https://github.com/Vanilagy/mediabunny\nLAME 3.100 https://lame.sourceforge.io/\n" +
  notices.join("\n");
function page(preview) {
  const scripts = preview ? "'sha256-" + hash + "'" : "'self' 'unsafe-inline'";
  return `<!doctype html>
<html lang="en"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#09090b">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${scripts} 'wasm-unsafe-eval'; media-src blob:; connect-src https:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'">
<title>MediaCuckoo</title><style>${css}</style></head>
<body><div id="root"></div><template id="licenses">${credits.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</template>${preview ? "<script>" + inline + "</script>" : '<script src="app.js"></script>'}</body></html>`;
}
await mkdir("www", { recursive: true });
await mkdir("../release", { recursive: true });
await writeFile("www/index.html", page(false));
await writeFile("www/app.js", js);
await writeFile("../release/MediaCuckoo-Mobile.html", page(true));
console.log("Built Android web assets and release/MediaCuckoo-Mobile.html");
