# MediaCuckoo project status

Updated 2026-12-22 on Windows · v0.3.0 · Phase 8

**MediaCuckoo has a Windows x64 installer for personal use.** The packaged app includes the media tools and uses the existing profile. The source launcher remains available for development.

## Roadmap

| Phase | Status | Evidence or scope |
| --- | --- | --- |
| 1 · V2 design | Implemented | Dark workspace, violet actions, compact sidebar and output panel. Review Queue uses cyan progress. |
| 2 · Desktop foundation | Implemented | Electron window, isolated preload bridge, file import, previews, filters, sorting, destination picker and format preferences. |
| 3A · MP3 | Implemented | One selected audio or video file at a time. First audio track, stereo, 44.1 kHz, 320/192/128 kbps, verification, cancellation and numbered copies. |
| 3A.1 · Non-blocking queue | Verified | Live progress, cancellation, results and per-file settings protection during export. |
| 3B · Video conversion | Verified | H.264/AAC in MP4, MKV and MOV. VP9/Opus in WebM. Supports silent videos, three quality presets and orientation-aware size limits. |
| 3C · Image conversion | Verified | Sharp exports WebP, PNG, JPG and AVIF, applies orientation, fits resolution limits and checks output pixels. |
| 3D · Batch processing | Verified | Sequential mixed-media runs, progress counts, per-file and whole-batch cancellation, failure isolation and retry. |
| 4 · Downloader | Implemented | Installed yt-dlp, queued links, quality and MP4 resolution options, progress, cancellation, retry and verified output. |
| 4.5 · Queue and job management | Verified | Unified job statuses, live counters, row actions, transfer pause/resume, navigation, persistent completions and History. |
| 5 · Compression and editing | Verified | Per-file compression limits, audio/video trim, image/video crop, ordered audio/video merge, non-blocking progress and History. |
| 6 · History and queue management | Implemented | Recover local work, preserve settings and destination, search and filter History, archive and restore records independently of Queue. |
| 7 · Optimization and testing | Verified with generated media | Bounded rendering, paged SQLite queries, faster History search, migration, multi-launch recovery, pagination, desktop regressions and a 48-job run. Real-world camera footage remains unverified. |
| 8 · Windows installer | Verified locally | Per-user Windows x64 NSIS setup, reinstall, shortcuts, bundled tools, checksum, packaged regression checks and uninstall. Unsigned personal build. |

## Phase 8 Windows release

- `npm.cmd run dist:win` builds `release/MediaCuckoo-Setup-0.3.0-x64.exe`, its SHA-256 digest and an unpacked app using electron-builder 26.18.0. Generated artifacts are ignored by Git. No auto-update server, publication or signing credentials are configured.
- `packaging/build.cjs` uses the installed Windows x64 Electron distribution, renders the V2 mark with Sharp and keeps the native Sharp libraries unpacked. `desktop/tools.cjs` points FFmpeg at a real executable outside the application archive so Windows child processes can start it. The downloader can use a newer system installation or the bundled, checksum-verified yt-dlp 2026.12.12.
- The Windows app ID is `io.mediacuckoo.desktop`. Normal uninstall retains the existing MediaCuckoo profile. Keep media outside the install directory. The source version and installed version should not be run concurrently against the same profile.
- `npm.cmd run test:packaged` passed on the unpacked x64 build. The hidden startup check uses an isolated profile and verifies preload isolation, SQLite, MP3, MKV, WebP, duplicate naming and the bundled yt-dlp version. The separate loopback integration test also passed using both bundled executables.
- `tests/installer.ps1` passed a real silent per-user install, same-version reinstall and normal uninstall in a new temporary folder. The registered version and both shortcut targets matched. Both installed launches passed packaged checks using disposable profiles. The uninstaller removed the test directory, shortcuts and registry entries. The existing History database was open, so the test confirmed unchanged file size and timestamps without reading its contents.
- The 2026-12-22 setup is 151,665,941 bytes. SHA-256 is `60f162393e1d3fa5b128d20f520c4be006349d3d89c18f1ebc51c9413f0eab1a`. Each rebuild generates an adjacent checksum for that build.
- Scope is personal use on Windows x64. Signing, public distribution, an upgrade from a different released version and a clean Windows machine without development tools have not been tested.

## How an export works

1. `src/main.tsx` owns navigation, file selection and output options. `src/jobs.ts` defines the shared job model, status mapping, counters and progress transitions. `src/useExportQueue.ts` manages a single job map and run snapshots. `src/QueueStatus.tsx` renders job rows, filters, History and the footer shortcut. `src/FileRow.tsx` handles Converter previews.
2. `desktop/preload.cjs` obtains the native file path, invokes the export over Electron IPC and forwards indexed progress until the request settles. Saved outputs can be reused via their opaque IDs. `desktop/main.cjs` checks the sender, retains the selected folder and permits one active run. `desktop/batch.cjs` runs its entries in order with an AbortController per entry.
3. `shared/formats.json` contains the input extensions, image and video outputs, resolutions and quality presets. `desktop/formats.cjs` validates the options and selects Sharp settings or FFmpeg arguments from these fixed choices. Saved format preferences fall back to safe defaults if malformed or obsolete.
4. `desktop/encode.cjs` launches FFmpeg asynchronously, reads encoded seconds, then decodes the temporary output to check it. It copies to an unused filename and cleans up in a finally block. Cancellation can stop encoding and verification. A final copy already in progress may still finish.
5. `desktop/image.cjs` runs `desktop/image-worker.cjs` in a cancellable child process. Sharp 0.35.6 checks the output format and dimensions and decodes the pixels. BMP input goes through an intermediate PNG in the temporary directory.
6. `src/DownloadPage.tsx` validates and deduplicates pasted links. `desktop/download.cjs` validates each request independently and launches the installed yt-dlp with explicit arguments in a temporary folder. Downloaded media goes through the same FFmpeg processing, verification and numbered-copy logic as local media.
7. `desktop/history.cjs` uses the built-in `node:sqlite` module. After each verified save the main process records the output path, input name or downloaded filename, formats, settings, size and time under a unique attempt ID. Dismissing a completed row updates visibility. It never deletes the output or History row. File actions resolve IDs to regular files with allowed output extensions in the main process.

The installed stack includes React and React DOM 19.3.1, Lucide React 0.577.0, Tailwind CSS and its Vite plugin 4.3.5, TypeScript 5.9.3, Vite 7.3.8 and Electron 42.11.18. The app and tests use FFmpeg 6.1.1 from `ffmpeg-static` 5.3.0, independent of the system FFmpeg.

## Phase 6 recovery and History

- `desktop/pending.cjs` stores local inputs, merge order, options, status and failure information in the existing profile database. Local requests are written before processing. History insertion and removal of the corresponding pending row occur in one transaction. The database upgrade preserves old records and visibility flags.
- Recovered files use opaque references in the renderer. Local jobs wait for Start or Retry, even after an unexpected exit. In-progress encoding starts over. Closing an active run cancels its unfinished entries, which remain available for retry. The last selected destination returns when the folder exists. If the source moves, restore it to the original path or re-import it.
- Waiting, failed and cancelled local jobs are retained. Download links and partial transfers remain session-only. Recovered Converter inputs display icons. Unsaved editing and compression drafts, selection and navigation still reset on exit.
- History searches file names, paths and formats. Filter by operation, change chronological order and archive or restore one record or one page. Archived records remain in the database. Archive status, Queue visibility and file existence are independent.

## Phase 7 performance and testing

- Converter, Queue and History render up to 25 rows per page. Full batch operations and counters cover all pages. The active job can bring its page into view. Startup requests only Queue-visible completions. History queries return one page and a count. Search waits briefly for typing to stop and ignores stale replies. Final batch reconciliation avoids repeatedly copying the job map.
- `npm.cmd run bench:history` uses 10,000 generated rows in memory, 10 visible in Queue, and nine samples per operation. In one local comparison, median search time fell from 33.99 ms with per-row JSON extraction to 3.30 ms with precomputed lowercase search text. Returning all rows took 35.56 ms and about 2.26 MB. Retrieving the first 25 records took 0.43 ms and about 5.35 KB. This measures SQLite retrieval and JSON serialization only. It excludes disk startup, IPC, rendering and the interactive search delay.
- `npm.cmd run test:stress` completed 48 generated mixed-media jobs in about 11 seconds on this machine. The test verified unique outputs, sequential completion and both pages of History after reopening SQLite. Node controller RSS started at 46.3 MiB and peaked at 50.1 MiB in 100 ms samples. These figures exclude separate workers and the Electron UI.
- Very large numbers of visible jobs still require loading their metadata at startup. Substring search still scans matching rows. Long runs with real camera footage, whole-app memory profiling and site-specific download compatibility remain unverified.

## Phase 5 behavior and limits

- `src/MediaWorkspace.tsx` provides separate Compress and Edit views. `src/workspace.ts` builds typed snapshots. Each workspace keeps its draft across navigation for the current session. Selecting files in one workspace never starts a job in another. Use Converter files copies local imports into the draft.
- `desktop/operations.cjs` checks each task, inspects local media with bundled FFmpeg, and builds arguments and filters from validated settings. The existing encoding pipeline verifies results and publishes numbered copies. Preload resolves all selected File objects. No new dependencies or arbitrary renderer paths are needed.
- Compression accepts 10–95% of original size or an MB ceiling per file. It outputs MP4, MP3 or WebP. The encoder can try up to five progressively smaller budgets. The final byte check enforces the cap. A target that cannot be reached fails without publishing a file. Compression is lossy and the result can be well below the ceiling. Queue and History show actual size reduction.
- Trim and crop export the selected clip. Start and end are in seconds. A blank end keeps the remainder. Crop margins are percentages of the source, up to 45% per edge. Video is rounded to even dimensions. The preview uses Chromium codecs and shows the source with a crop guide. FFmpeg requires readable duration metadata for audio and video tasks.
- Merge accepts 2–12 local audio clips or 2–12 local videos. Video uses a selected landscape frame, 30 fps, padding and silence where needed. Audio exports as stereo MP3. Merge uses full files. Export trims separately before combining them. Testing used generated clips. Long, variable-frame-rate and anamorphic camera footage remain unverified.
- New operations support cancellation and retry using the submitted settings. Pause remains limited to download transfers. Submitted local tasks can be recovered after exit.

## Queue behavior and limits

- Queue has All, Waiting, Active, Paused, Completed, Failed and Cancelled filters. Only Waiting and Active count toward the sidebar badge. Status colors are gray for queued and cancelled, cyan for downloading, violet for converting and editing, blue for compressing, yellow for paused, green for completed and red for failed.
- Actual yt-dlp byte counts and FFmpeg timestamps determine progress. Speed and remaining time appear when available. Unknown totals and Sharp conversion use stage labels and indeterminate progress. Encoding is capped at 99% until the verified save. The final IPC reply reconciles missed events. A completed job stays at 100% on repeated notifications.
- Start runs one supported input. Start next moves a waiting batch participant to the front of the pending list. Removing a waiting participant requires acknowledgement from the main process. Retry uses the current destination. Converter inputs remain available after queue removal and can be added back.
- Pause stops an active yt-dlp process tree and keeps temporary data. Resume re-runs yt-dlp with continuation enabled. The server may restart transfer. A paused job holds the sequential run. FFmpeg and Sharp stages have cancellation only. Escape goes back without cancelling work. The footer links to current progress.
- Completed jobs and History survive restart. Repeating a conversion preserves each successful attempt. Convert again uses the saved file as a new local input, even for downloads. Local recovery details are listed under Phase 6. History storage errors trigger a footer warning. New records can fall back to memory. The SQLite module reports an experimental warning in Node 22.

## Local verification

| Check | Result |
| --- | --- |
| Repository | Restored local `main` from `phase-3.bundle` without checking out files. Git integrity verification passed. The original two commits are `5a88231` and `b643f0f`. The bundle is unchanged. |
| Environment | Node.js 22.22.0 and npm 10.9.4. All direct dependencies resolved with `npm.cmd ls --depth=0`. |
| Tests | `npm.cmd test` passed 37/37. Coverage includes migration, local recovery, search, archiving, compression limits and cleanup, decoded trim durations, crop dimensions and transparency, ordered frame and audio sampling, mixed silent and audible clips, invalid requests, cancellation, status transitions, badge counts, missing and late events, stable pending indices, SQLite reopen and deduplication, output ID validation, all nine local outputs, mixed batches, cancellation, failure isolation, cleanup, link validation, download settings and Windows filename handling. |
| Downloads | `npm.cmd run test:download` passed with yt-dlp 2026.12.12, generated footage and a loopback server. Verified MP4 and MP3, duplicate naming, 404 recovery, transfer cancellation, temporary cleanup, duplicate filtering, waiting removal, transfer pause/resume, cancellation while paused, retry after a 404, download History and offline reuse in Converter. The test used a temporary profile and a stubbed folder picker. |
| Build | `npm.cmd run build` passed strict renderer type checking and the Vite production build. |
| Desktop startup | `npm.cmd run smoke` passed with an isolated user-data directory. |
| Navigation during export | `npm.cmd run test:queue` passed in Electron with generated media, a temporary profile and a stubbed folder picker. Tested real processing, keyboard and pointer navigation, selection and destination changes, active file protection, cancellation, successful output, duplicate naming, silent input, result retention and window-close cleanup. The video scenario cancelled a WebM export after navigating away and back, then exported the same silent source to MKV. The mixed batch scenario exercised single AVIF export, stop-all, individual cancellation, corrupt image recovery, successful continuation and retry of just the failed file. |
| Queue and History | Electron covered filter counts, hidden zero badge, Escape, footer navigation, Start, Start next, error details, both clear actions, preserved files and History, completed row restoration on reload and conversion of saved output. Open and reveal were checked with stubbed shell calls. The intentional invalid-ID test logs a rejected access error. |
| Restart recovery | `npm.cmd run test:recovery` passed three Electron launches with one disposable profile. Verified a failed image retry after repair, a waiting audio export with saved quality, folder restoration, manual start, History search, archive and restore across launches, Queue clearing and 31-file pagination with correct counts. |
| Phase 5 workspace | `npm.cmd run test:workspace` passed using generated media in an isolated Electron profile. Checked mixed compression with measured output sizes, invalid MB limits, navigation during processing, retained trim and crop settings, clip reordering, merge output and History. A hidden-window resize timed out once. The test now applies the actual Windows client dimensions to the renderer and passed twice consecutively. |
| Layout | Inspected Compress, Edit, the active queue, retained results and History across 950 × 650 and 1260 × 830. The Electron script checks the export button visibility. |

## Downloader behavior and limits

- yt-dlp is found on PATH or in the user's WinGet Links directory, with a bundled fallback in the Windows release. Local conversion stays offline.
- Each submission uses one output format and quality preset. MP4 supports the existing resolution limits. yt-dlp retrieves one item per link. Full playlists, live streams and authenticated downloads are outside this implementation.
- The queue reports bytes and a percentage when a stream length is available, followed by encoding, verification and saving. Progress may restart for separate streams. A cancelled or failed link can be retried individually. Running a local batch never resubmits a link.
- The normal Windows Electron test passed cancellation. In the restricted command sandbox a slow transfer initially took about a minute to exit. Keep the dedicated download test separate from the offline launcher suite.
- Before claiming support for any specific site, test authorized links on that site. Multi-stream remote sources and real-world site changes were not exercised by the local server.

## Image and batch behavior

- WebP, PNG and AVIF keep alpha. JPEG uses a white background. PNG presets vary lossless compression. Other formats use quality 94, 82 or 65. Resizing respects orientation and avoids upscaling.
- Only the first frame or page is converted. HEIC files that need an unavailable HEVC decoder can fail. Real HEIC camera files were not tested.
- Review Queue includes all supported files, irrespective of the Converter filter. Unsupported output choices are marked and excluded. Repeating a full batch produces numbered copies. Retry failed uses the latest settings for failed rows.
- A run snapshots its order, settings and folder. Settings are locked during the run. Waiting rows can be moved next or withdrawn. New imports and destination changes apply to future runs. The summary tracks saved, failed and cancelled counts. Stopping the batch leaves saved files intact. Completed rows persist until manually cleared.
- Image progress is stage-based. The aggregate bar counts processed files, including failures and cancellations. Audio and video can also show estimated percentages.

## Video behavior and limits

- Video inputs still default to MP3 unless a different preference is saved in Settings. The three quality levels select codec-specific constant rate factors. They do not guarantee a target file size.
- The first video stream and optional first audio track are re-encoded. Audio uses stereo at 48 kHz. Extra tracks, subtitles and chapters are omitted. Output uses 8-bit 4:2:0 video. HDR and color fidelity were not evaluated.
- Resolution limits fit within the long and short edges without upscaling. Original keeps source dimensions except for rounding odd sides down to even pixels. The queue displays the requested limit.
- Tests used generated media. Additional checks with real phone footage, especially rotation metadata and variable frame rates, remain useful.

## Acceptance checks for the queue fix

- [x] Start a long MP3 export, navigate to Settings and back to Queue using the keyboard and mouse, and confirm progress continues without a modal.
- [x] Change selection and verify the job stays attached to the original input and destination. Prevent accidental removal of the active job and a second simultaneous export.
- [x] Show cyan progress, a working cancel action, and a clear saved path, cancellation or failure in Review Queue. Keep the result available after switching pages.
- [x] Verify success, cancellation, silent input and duplicate filenames. Check cleanup and rerun tests, production build and Electron smoke test.

## Review log

- 2026-12-22 — Added the Phase 8 Windows release pipeline and Phase 7 mixed-batch stress coverage. Rechecked 37 tests, type checking, Vite, smoke, recovery, Queue, workspace, downloads and History benchmark. A loopback pause test could finish early when yt-dlp probed the resource. The test server now holds the response until the UI acknowledges pause. Both subsequent Electron download runs passed.

- 2026-12-22 — Implemented Phase 6 local recovery and History controls and completed the first Phase 7 performance and testing pass. Verified build, 37 automated tests, smoke, recovery, queue, workspace and loopback download suites. No new dependencies.

- 2026-12-22 — Added Phase 5 compression and editing. Integrated existing local encoders, shared job tracking, History and Windows verification. Fixed a Windows test file lock by reading the temporary image into a buffer before inspection.

- 2026-12-22 — Implemented Phase 4.5 and verified the production build, 29 automated tests, smoke, Electron queue and loopback download suites. No new npm dependencies.

- 2026-12-22 — Implemented Phase 4, added offline validation and local-server download tests, and verified the previous Electron conversion and batch tests.
- 2026-12-22 — Completed Phase 3C image export and Phase 3D sequential processing. Added Sharp as the only new direct dependency, updated the launcher, and expanded conversion and Electron tests.
- 2026-12-22 — Implemented Phase 3B, shared export settings, general queue support and video tests. No new dependencies. Phase 3C has not started.
- 2026-12-22 — Restored Git metadata, implemented the Phase 3A.1 queue and added an Electron regression test. No new dependencies or video export changes.
- 2026-12-22 — Inspected source, tests, dependencies, build, launcher and bundled history. Added AGENTS.md and this tracker. No application changes or Phase 3B work.
