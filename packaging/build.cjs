const { Arch, Platform, build } = require("electron-builder");
const sharp = require("sharp");
const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { findDownloader } = require("../desktop/download.cjs");

const staging = "release/build-tools";
const version = "2026.12.12";
// yt-dlp's SHA2-256SUMS for the standalone Windows x64 executable.
const expected =
  "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6";
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function prepareDownloader() {
  const dest = path.join(staging, "yt-dlp.exe");
  for (const candidate of [dest, await findDownloader()]) {
    if (!candidate) continue;
    const data = await fs.readFile(candidate).catch(() => null);
    if (data && sha256(data) === expected) {
      if (candidate !== dest) await fs.writeFile(dest, data);
      return;
    }
  }
  const response = await fetch(
    "https://github.com/yt-dlp/yt-dlp/releases/download/" +
      version +
      "/yt-dlp.exe",
    { signal: AbortSignal.timeout(120000) },
  );
  if (!response.ok)
    throw Error("Could not fetch yt-dlp, HTTP " + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== expected) throw Error("yt-dlp checksum mismatch");
  await fs.writeFile(dest, data);
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error(
      "Build on Windows x64 with the native Electron and Sharp dependencies.",
    );
  await fs.mkdir(staging, { recursive: true });
  await prepareDownloader();
  const icon = staging + "/MediaCuckoo.png";
  await sharp("packaging/icon.svg", { density: 1024 })
    .resize(512, 512)
    .png()
    .toFile(icon);
  const artifacts = await build({
    targets: Platform.WINDOWS.createTarget(["nsis"], Arch.x64),
    publish: "never",
    config: {
      appId: "io.mediacuckoo.desktop",
      directories: { output: "release", buildResources: "packaging" },
      electronDist: "node_modules/electron/dist",
      npmRebuild: false,
      // A local electronDist also includes Electron's example app.
      afterPack: async ({ appOutDir }) => {
        await fs.rm(path.join(appOutDir, "resources", "default_app.asar"), {
          force: true,
        });
      },
      toolsets: { winCodeSign: "1.1.0" },
      files: [
        "desktop/**/*.cjs",
        "dist/**/*",
        "shared/formats.json",
        "!node_modules/ffmpeg-static/**",
        "!node_modules/@img/sharp-wasm32/**",
        "!node_modules/{lucide-react,react,react-dom,scheduler}/**",
      ],
      asarUnpack: ["node_modules/@img/sharp-win32-x64/**"],
      extraResources: [
        {
          from: "node_modules/ffmpeg-static",
          filter: ["ffmpeg.exe*"],
          to: "tools",
        },
        { from: staging + "/yt-dlp.exe", to: "tools/yt-dlp.exe" },
        { from: "packaging/NOTICE.txt", to: "tools/NOTICE.txt" },
        { from: "packaging/yt-dlp.LICENSE", to: "tools/yt-dlp.LICENSE" },
        ...[
          "lucide-react",
          "react",
          "react-dom",
          "scheduler",
          "sharp",
          "@img/sharp-win32-x64",
        ].map((pkg) => ({
          from: "node_modules/" + pkg + "/LICENSE",
          to: "licenses/" + path.basename(pkg) + ".txt",
        })),
      ],
      win: {
        icon,
        signExecutable: false,
        artifactName: "MediaCuckoo-Setup-${version}-${arch}.${ext}",
      },
      nsis: {
        oneClick: true,
        perMachine: false,
        packElevateHelper: false,
        deleteAppDataOnUninstall: false,
        differentialPackage: false,
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
      },
    },
  });
  const installer = artifacts.find((file) => file.endsWith(".exe"));
  if (!installer) throw Error("No installer was produced.");
  const checksum =
    sha256(await fs.readFile(installer)) + "  " + path.basename(installer);
  await fs.writeFile(installer + ".sha256", checksum + "\n");
  console.log(checksum);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
