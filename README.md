# MediaCuckoo V2 · Phase 3A · MP3 export

## Run on Windows

Extract the entire archive to E:\ so that E:\media-cuckoo-3 contains package.json. Keep Phase 2 separate. Node.js 22.22.0 and npm 10.9.4 are sufficient. Double-click Start-MediaCuckoo.cmd or open PowerShell and run these commands individually.

```powershell
Set-Location E:\media-cuckoo-3
npm ci
npm test
npm start
```

The first setup needs internet for npm, FFmpeg and Electron. Allow the downloads to finish. If a download fails, check the first error and retry npm ci after connectivity is restored. The six tests include synthetic video and audio generated in a temporary directory. npm run smoke separately checks the Electron window and folder bridge.

## First export

1. Add a short local MP4 with sound. Select it in Converter.
2. Set Output format to MP3. Choose High quality (320 kbps), Balanced (192 kbps) or Smaller file (128 kbps). Output is stereo at 44.1 kHz. A higher bitrate cannot restore missing detail.
3. Choose a writable local destination. Click Export selected MP3 and wait for the saved path. Only the selected item runs.
4. Play the file and compare its duration with the original. Export again and confirm a numbered copy appears.
5. Try a silent video to see the missing track message. Cancel a long export to check cleanup. Cancellation applies during encoding and verification. The final file copy can finish if already underway.

## How it works

React in src/main.tsx tracks the batch and options. Preview support depends on Chromium codecs. FFmpeg may still read a video without a thumbnail. The preload bridge passes the selected File's native path and a quality preset to the Electron main process, which retains the folder chosen in the system dialog.

desktop/encode.cjs runs FFmpeg with explicit arguments, maps the first audio track, and reports encoded seconds. It decodes the temporary MP3 to check for errors, then copies it using exclusive creation to protect existing files. The temporary directory is removed on normal completion, failure or cancellation. See tests/encode.test.cjs for the real media tests.

Only MP3 export is enabled. Other formats are for planning. Queue review lists files and does not start a batch. Files and destination reset on exit. Format preferences persist. Use trusted local media. No cloud account or upload is needed.

The included Git bundle keeps both phases. To inspect the history, run git clone phase-3.bundle ../mediacuckoo-dev from this folder, then git log --oneline in that clone.
