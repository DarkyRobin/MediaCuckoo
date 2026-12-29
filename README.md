# MediaCuckoo V2 · Windows x64 · 0.3.0

For the separate Android image, audio and video converter, website and direct downloads, editing and browser preview, see the [mobile guide](mobile/README.md). The Windows installer remains independent.

## Install on Windows

Download the installer and its checksum from the [Windows x64 release](https://github.com/DarkyRobin/MediaCuckoo/releases/tag/v0.3.0). The `release\` paths below are for local builds. For downloaded files, use your download folder instead.

1. Close any running copy after its jobs finish. Open `release\MediaCuckoo-Setup-0.3.0-x64.exe`. This personal build is unsigned, so Windows may show an unknown-publisher warning. To check file integrity, compare `Get-FileHash .\release\MediaCuckoo-Setup-0.3.0-x64.exe` with the adjacent `.sha256` file.
2. Setup installs for the current Windows user and adds Desktop and Start menu shortcuts. Start **MediaCuckoo** from either shortcut. Electron, FFmpeg, Sharp, SQLite and yt-dlp are included. Local processing needs no internet connection or separate development tools.
3. Keep exports in your own media folders, outside the installation directory. The source launcher and installed app share the MediaCuckoo profile in `%APPDATA%`. Use one copy at a time. To remove the app, use **Settings → Apps → Installed apps → MediaCuckoo → Uninstall**. Normal uninstall keeps the profile, Queue, History and separately saved media.

## Run from source on Windows

Use Node.js 22.22.0 and npm 10.9.4 or compatible versions. Double-click Start-MediaCuckoo.cmd or open PowerShell in the project folder. For a fresh install, run the following commands.

```powershell
Set-Location E:\media-cuckoo-3
npm.cmd ci
npm.cmd test
npm.cmd start
```

The first setup needs internet for npm, FFmpeg, Sharp and Electron. The launcher installs missing dependencies when upgrading from a version without Sharp. Allow the downloads to finish. If a download fails, check the first error and retry npm ci after connectivity is restored. The tests use generated media in a temporary directory. `npm run smoke` checks the Electron window and folder bridge. `npm run test:queue` builds the app and exercises the export UI in Electron with a temporary profile and generated media.

## Build and verify a Windows release

Run `npm.cmd run dist:win` on Windows x64. This type-checks the renderer, builds Vite assets and creates an NSIS installer, checksum and `release\win-unpacked` with electron-builder. No publishing or auto-updating is configured. The first build may download packaging helpers and the pinned yt-dlp binary. A matching local binary is reused after SHA-256 verification.

- `npm.cmd run test:packaged` launches the unpacked application in a hidden window with an isolated profile. It verifies the preload bridge, generated MP3, MKV and WebP files, numbered copies, SQLite writes and the included yt-dlp version. To test another copy, append `-- "C:\path\to\MediaCuckoo.exe"`.
- `npm.cmd run test:stress` runs 48 mixed exports into a temporary folder, reopens History and checks both pages. The reported memory samples cover only the Node batch controller.
- On a clean Windows account, run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tests\installer.ps1` from the project root. This performs a real per-user install and reinstall into a temporary directory, checks registration and shortcuts, runs the packaged checks and uninstalls the test copy. It stops if it detects an existing installation or shortcuts.

## Compress local media

1. Open **Compress**. Drop files, choose **Add files** or use **Use Converter files** to copy imported local files into this workspace. Each workspace keeps its own draft while you navigate.
2. Choose **Percentage** to keep 10–95% of each original size, or **File size (MB)** to set one maximum for every file. The MB setting uses 1,048,576 bytes per MB. Choose a limit below the smallest input. A resolution limit can help with larger images or videos.
3. Choose the output folder and press **Compress**. The queue processes files in order. It saves video as H.264 MP4, audio as MP3 and still images as WebP. Images use the first frame. Queue and History show the actual reduction.

Compression is lossy. The app measures each encoded file and can retry at lower quality. If it cannot meet the limit, it reports a failure and discards the temporary file. Original files are never replaced.

## Trim, crop and merge

- In **Edit**, add local files and choose **Trim & crop**. Select a file to edit. For audio and video, enter seconds or use **Set here** at the playback position. The start defaults to zero. A blank end keeps the remainder. For images and video, drag the four crop sliders. The cyan outline marks the retained area. Use **Reset** to clear the selected file's edits.
- Choose an output folder and **Export edit**. Video exports as MP4 and audio as MP3. Images offer PNG, WebP, JPG and AVIF. Cropping happens before fitting to the resolution limit. Video edges can round to even pixels. A preview depends on Chromium codec support. Unsupported previews still allow numeric edits.
- For **Merge clips**, add 2–12 videos or 2–12 audio clips, then use the arrows to choose playback order. Merge takes the full original clips. To merge edited segments, export them first and add those copies. Video uses a 30 fps landscape frame with black padding. Clips without sound get silence when other clips have audio. Audio-only merges produce stereo MP3.
- Files use the first input name plus ` - compressed`, ` - edited` or ` - merged`. Name collisions receive numbered copies. Jobs use the shared Queue, Cancel, Retry and History. Retry repeats the settings submitted for that job in the current destination. Return to the workspace to change the settings and submit a new job.

Run `npm.cmd run test:workspace` to exercise compression, editing, navigation, clip ordering and History in Electron with temporary media.

## Recover work after restarting

- **Queue** restores waiting, failed and cancelled local jobs, including submitted compression, trim, crop and merge requests. Previously selected settings and the last destination return if the folder is still available. Recovered Converter files use media icons. Add the original file again after removing the restored input if you need a fresh thumbnail or preview.
- **Start** and **Retry** are explicit. No work starts on launch. A local job interrupted by an unexpected exit returns as waiting and starts from the beginning. Closing during an active batch requests cancellation and leaves cancelled local jobs available for retry. If you moved a source, restore it to the saved location or remove the entry and add it again.
- Links, including paused transfers, stay in memory for the session. After restart, paste unfinished links again. Verified downloads still appear in History. Unsubmitted Compress and Edit drafts are session-only.
- **History** searches filenames, formats and output paths. Filter by operation or switch between newest and oldest. **Archive** moves a record to **Archived**. **Restore** brings it back. Bulk actions affect the current page. These actions keep the Queue and saved files intact.
- Converter, Queue and History show 25 rows per page. Queue counts and clear actions cover every page. A batch includes all eligible Converter inputs still in Queue.

## Manage jobs and History

- Open **Queue** to review imports and submitted downloads. The filters show live counts. The sidebar counts waiting and active jobs only. The cyan footer shortcut returns to the current job. Escape returns to the previous workspace and leaves processing running.
- Choose a destination to enable **Start** for a supported local file. During a batch, **Start next** puts a waiting participant immediately after the current job. **Remove** withdraws a waiting item from the batch. Media processing remains sequential.
- **Pause** stops an active yt-dlp transfer and keeps partial data. **Resume** asks yt-dlp to continue in the same working folder. A server may restart the transfer. While paused, the run holds its place until you resume or cancel. FFmpeg, Sharp and final verification have no pause control.
- Use **View error details** on failure. **Retry** uses the current destination, current settings for Converter inputs and the submitted settings for links, compression and edits. A cancelled job can also be retried.
- A verified save creates one local History record. Repeating an export creates a new numbered file and its own record. Completed jobs stay in Queue across restarts. **Remove**, **Clear Completed** and **Clear Queue** leave History, Converter inputs and physical files intact. Clear Queue is available when idle. **Add back to queue** restores dismissed Converter inputs.
- **Open file** uses the Windows file association. **Open containing folder** selects the saved output. **Convert again** loads that output in Converter for new settings, including offline conversion of downloads. The file must still exist at its saved location.
- History is stored in `history.sqlite` under Electron's user data directory. It includes output paths, filenames, formats, settings, size when available and completion time. The same database stores pending local input paths, options, failure messages and the last output folder. Source links are excluded. The footer warns if storage becomes unavailable. In that case, changes can be session-only.

For a disposable restart test, run `npm.cmd run test:recovery`. It launches Electron three times with an isolated profile. Run `npm.cmd run bench:history` to compare full-list and paged queries on a synthetic in-memory database. Neither command uses your own media or History.

## Download permitted media

Downloads use `yt-dlp.exe`. The app checks PATH and the current user's WinGet Links folder first so you can update site support independently. The installed app falls back to its included copy. For development from source, install yt-dlp with WinGet and restart the app. Local conversion works offline without it.

1. Open **Download** and paste one HTTP or HTTPS link per line. Use media you have permission to save. The app checks syntax locally and ignores repeated links in the same submission.
2. Select MP4 for video or MP3 for audio. Choose a quality preset, an optional MP4 resolution limit, and an output folder.
3. Click **Download MP4** or **Download MP3**. Review Queue shows each transfer, encoding, verification and the final path. Download percentages refer to the current stream and may restart for separate audio and video transfers.
4. **Cancel** stops one item and continues the list. **Cancel batch** stops all remaining items. Use **Retry** on a failed or cancelled link to run it again with its original settings and the currently selected destination.

Each link requests one item. A playlist-only link can select its first item. Full playlists and live streams are excluded. No browser cookies or sign-in credentials are imported. Site support depends on yt-dlp and the available streams. A site may require an additional runtime. The app re-encodes the downloaded source with FFmpeg and needs temporary disk space for both source and output.

Download and conversion jobs share one queue. Running **Export batch** never downloads those links again. Links remain in memory for the session until removed. Query strings are omitted from the queue's host label. The downloader receives the entire link, so avoid pasting sensitive or private URLs.

To test with yt-dlp installed, run `npm.cmd run test:download`. This uses a loopback server and generated media. The default test suite and local conversions do not require yt-dlp or an internet connection.

## Convert an image

1. Add an image to Converter. Select WebP, PNG, JPG or AVIF and choose a quality preset. WebP is the initial default.
2. Use Original to keep the dimensions, or set a resolution limit to fit the picture inside the selected size without stretching or enlarging it. Orientation is applied before resizing.
3. Choose an output folder and click the violet export button. Review Queue shows conversion, verification and the saved path.

PNG, WebP and AVIF retain transparency. JPG uses white behind transparent pixels. The PNG presets change lossless compression effort. The other presets adjust lossy quality. Exports are still images. Animated and multi-page inputs use the first frame or page. HEIC decoding depends on codec support and may fail with the bundled Windows build.

## Export a local batch

1. Add audio, video and image files together. Configure each in Converter. To change a setting across a media type, check **Apply to all** before changing it.
2. Open **Review queue**. Check the target under each filename, choose a destination and optionally sort by name. The batch includes supported local inputs still in Queue, including previously exported files. Filters only change the view. Unavailable output formats are marked and skipped.
3. Click **Export batch**. Files run in Converter order, one at a time. The queue shows progress, saved paths and failures. You can navigate away and prepare new files. New files and destination changes apply to the next run.
4. **Cancel** stops the current file and continues with the next. **Cancel batch** stops the current and waiting files. A final copy already in progress may finish. Saved files are kept. **Retry failed** runs only failed rows with their current settings and destination.

Existing files always keep their names. Exporting the same name again creates a numbered copy.

## Convert a video

1. Add a local video to Converter and select it. The initial output is MP3 unless you have saved a different default in Settings.
2. Choose MP4, MKV, MOV or WEBM as the output format. MP4, MKV and MOV use H.264 video with AAC audio. WebM uses VP9 video with Opus audio.
3. Select High quality, Balanced or Smaller file. These are quality targets. File sizes vary with the source.
4. Use Original or choose a resolution limit. The limit follows the orientation of the source, keeps the aspect ratio and avoids enlarging smaller videos. For example, 1920 × 1080 allows up to 1080 × 1920 for portrait footage. Odd dimensions can round down by one pixel for codec compatibility.
5. Choose a destination and click the violet export button. You can navigate away while Review Queue tracks encoding, verification and saving. Cancelling is available until the final copy.

Video output includes the first video stream and the first audio track if present. Silent video is supported. Audio is encoded as stereo at 48 kHz. Subtitles, additional tracks and chapters are omitted. Exports are re-encoded even when the input and output formats match. An existing name gets a numbered copy.

## Extract MP3 audio

1. Add a short local MP4 with sound. Select it in Converter.
2. Set Output format to MP3. Choose High quality (320 kbps), Balanced (192 kbps) or Smaller file (128 kbps). Output is stereo at 44.1 kHz. A higher bitrate cannot restore missing detail.
3. Choose a writable local destination and click Export selected MP3. Review Queue opens with progress under the selected file. You can navigate away and return using Queue in the sidebar. Only one export runs at a time. Changing the destination applies to the next export.
4. Play the file and compare its duration with the original. Export again and confirm a numbered copy appears.
5. Try a silent video to see the missing track message. Use **Cancel** in Review Queue to stop a long export. Cancellation applies during encoding and verification. The final file copy can finish if already underway.

## How it works

React in `src/main.tsx` tracks navigation and Converter options. `src/jobs.ts` defines job statuses and counters. `src/useExportQueue.ts` manages the job list and run snapshots. Preview support depends on Chromium codecs. FFmpeg may still read a video without a thumbnail. The preload bridge passes the selected File's native path and export options to the Electron main process, which retains the folder chosen in the system dialog.

The renderer and main process share presets in `shared/formats.json`. The main process schedules files in `desktop/batch.cjs` and validates each request in `desktop/formats.cjs`. `desktop/encode.cjs` runs FFmpeg for audio and video. A separate Sharp process converts images. The main process validates trim ranges, crop percentages, clip lists and compression budgets in `desktop/operations.cjs`. BMP inputs are decoded with FFmpeg first. Both paths verify temporary outputs before copying them with exclusive creation. The temporary directory is removed on completion, failure or cancellation.

Audio outputs other than MP3 are planning options. Format preferences persist. Use trusted local media. No cloud account or upload is needed.

Use `git log --oneline` in the working repository. The original `phase-3.bundle` is a backup through Phase 3A and predates the queue changes.
