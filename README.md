# MediaCuckoo V2 · Phase 2

A personal Windows desktop project. This source build lets you prepare a batch. It does not encode, download or write media. The other tools in the rail show their planned phases.

## First run on Windows

1. Install Node.js 24 with npm from [nodejs.org](https://nodejs.org/). Close and reopen your terminal.
2. Extract the entire ZIP to a writable local folder. Open media-cuckoo.
3. Double-click **Start-MediaCuckoo.cmd**. The launcher checks Node, installs dependencies if needed, tests the project, builds React and opens Electron. Keep the console open. The first run needs internet for npm and the Electron runtime.

To see each step yourself, open PowerShell in the folder containing package.json and run these commands instead.

```powershell
node --version
npm.cmd ci
npm.cmd test
npm.cmd run smoke
npm.cmd start
```

The smoke command opens a hidden window, checks the React title and preload bridge and exits. If installation was interrupted, rerun npm.cmd ci. If the first launch fails, keep the first error message for troubleshooting. An internet connection is needed again if Electron has to download its runtime.

## First hands-on exercise

1. Add a local PNG, WAV and MP4. Drop the same file again and check the skipped count in the footer.
2. Select the video and choose MP3 to plan audio extraction. Change the image to JPG. Filter to Audio and then return to All files.
3. Choose an output folder. Check the folder path and all three formats in Review queue. The filters only affect the list. The queue always includes the whole batch.
4. Change the default image format in Settings. Restart and add a new image. The default persists. Your queue and destination intentionally reset.

File classification uses extensions. Duration and dimensions depend on Chromium codec support. A file can appear in the list even if its preview is unavailable. Planned settings have no effect on disk. The app does not remember file paths across sessions.

## How the pieces fit

- **src/main.tsx** owns the React screens, batch state, local previews and output choices. Add files opens the operating system file input. Both selection and drop use the same import function. Blob URLs provide previews and are revoked when removed.
- **src/media.ts** holds file classification and formatting. Try adding a supported extension and a matching case in **tests/media.test.cjs**. Run npm.cmd test. This changes recognition only.
- **desktop/preload.cjs** exposes two functions to React. File identity comes from an actual File object. Folder selection sends a specific request to Electron.
- **desktop/main.cjs** creates the isolated window, checks who requested the dialog and returns the selected path or cancellation. React does not get a general filesystem API.
- **src/style.css** and **vite.config.ts** define the dark V2 workspace and Tailwind build. Close the desktop window and rerun npm.cmd start after changes.

## Version control

The optional phase-2.bundle contains the local Git checkpoint. To restore its history with Git, run `git clone phase-2.bundle ../media-cuckoo-dev` from this folder. The regular extracted files work without Git or GitHub.

## Phase 3

Start with one local video-to-MP3 job. Validate actual streams, check destination access, protect existing files, run FFmpeg from the main process and check the result before reporting completion. Add cancellation and error handling before scaling to batches.
