# Working on MediaCuckoo

MediaCuckoo is a personal, offline-first Windows desktop app. Work in the existing project. Read [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current phase, known issues and verification results, and [README.md](README.md) for setup.

## Working agreements

- Inspect the relevant source and Git state before editing. Preserve unrelated local changes. A distribution may include only a Git bundle. In that case, report the missing checkout and compare against the bundle in a separate directory. Do not reset the workspace or replace its history.
- Keep work within the requested phase. Distinguish a selectable format or a placeholder page from a working feature. Do not start the next phase during a review.
- Explain important engineering decisions and tradeoffs in plain language for a developer learning the codebase. Keep changes focused, modular and readable. Prefer existing dependencies and platform APIs.
- Update PROJECT_STATUS.md when behavior, verification results or priorities change. Record what was actually tested, what remains unverified and any known regressions.

## Architecture and safety

- Keep React and strict TypeScript in `src/`. Use `src/media.ts` for media display helpers and format lists, and `src/style.css` for shared V2 styles. Keep platform work out of React components.
- Keep the Electron bridge in `desktop/preload.cjs` narrow and explicit. Update its renderer types alongside bridge changes. Preserve sandboxing, context isolation, disabled Node integration, the content security policy and main-frame sender checks.
- Keep folder selection, filesystem access, process ownership and cancellation in the Electron main process. Validate requests there even if the UI limits the options. Pass explicit arguments to the bundled FFmpeg executable without a shell. Run processing asynchronously.
- Keep local conversion usable offline. Do not upload media or introduce network dependencies into conversion. Protect originals and existing destinations. Verify temporary output, use exclusive creation with numbered filenames, and clean up temporary files on success, cancellation and error.

## Interface and job behavior

- Preserve V2's near-black background, electric violet primary actions, cyan progress indicators, compact sidebar, dedicated output settings panel and consistent button dimensions. Reuse the existing Tailwind and Lucide conventions. Check the 950 × 650 minimum window as well as the default size.
- Media processing must leave navigation usable. Show progress, cancellation and outcomes in Review Queue. Avoid modal progress dialogs. Keep an active job's input, options and destination independent of the current page and selection.
- Preserve one active run in the main process. Process batch entries sequentially with their original settings, order and destination. Lock settings during the run. Waiting participants may be reordered or withdrawn only after the main process accepts the request. Cancelling one entry or encountering a failure must leave later entries runnable. Cancelling the batch must stop waiting entries and retain completed outputs.
- Keep image work in the Sharp child process. Verify exported pixels before saving and preserve transparency where supported. Keep input extensions, presets and output choices aligned through `shared/formats.json`.
- Keep downloads opt-in. Pass validated HTTP(S) links to the local yt-dlp executable without a shell or browser cookies. Keep link retries separate from local batch exports. Preserve offline conversion when yt-dlp is absent.

- Keep statuses and badge counts in `src/jobs.ts` and queue transitions in `src/useExportQueue.ts`. Show measured progress and offer pause only when the worker supports it. Never create another queue for a new operation.
- Record verified saves once in `desktop/history.cjs`. Queue dismissal changes visibility only. Preserve history and saved files. Resolve open, reveal and reuse requests by saved ID in the main process. Never accept renderer-supplied paths for shell actions or persist download links.

- Keep compression and editing drafts separate from Converter inputs. Use `src/workspace.ts` to snapshot tasks into the shared queue. In `desktop/operations.cjs`, validate numeric parameters and build all FFmpeg filters from fixed templates. Additional merge paths must come from File objects through preload. Never publish a result above its compression target.

- Keep pending local work in `desktop/pending.cjs` and complete the History insertion and pending removal in one SQLite transaction. Treat recovery as manual restart. Never auto-launch work, store download URLs, expose recovered native paths as renderer input handles or mix archive state with Queue visibility. Preserve existing databases through additive migrations.
- Keep list rendering bounded. Batch and clear operations must work across pages. Limit History queries in the main process and preserve recent results when the user changes filters quickly.

## Verification on Windows

Run from the project root in PowerShell. Use the lockfile with `npm.cmd ci` for a fresh install. Initial installation downloads Electron and FFmpeg. Reuse a working installation when available.

- Run `npm.cmd test` and `npm.cmd run build` after changes. The build type-checks the renderer and Vite config, then generates `dist/`. Do not edit generated files or dependencies by hand.
- Run `npm.cmd run smoke` for Electron, preload or UI changes. It rebuilds and checks startup in a hidden window. If the shell sets `ELECTRON_RUN_AS_NODE`, clear that variable for the launch process only so Electron starts as a desktop app.
- Add regression coverage for changed behavior. Use generated media and disposable folders. For export and queue changes, run `npm.cmd run test:queue` for navigation during a real export, success, missing tracks, duplicate names, cancellation and cleanup. This is separate from the startup smoke test.
- For compression or editing changes, run `npm.cmd run test:workspace`. Check real file sizes, duration, pixels, ordering, silence, failure isolation and cleanup.
- For downloader changes, run `npm.cmd run test:download` with yt-dlp available. This exercises real transfers and cancellation with generated media on a local HTTP server.
- For persistence, list performance or migration changes, run `npm.cmd run test:recovery` and `npm.cmd run bench:history`. The benchmark measures SQLite retrieval and JSON encoding on synthetic data. Do not claim end-to-end timing based on it.
- Use `npm.cmd start` for interactive checks. Report failed or skipped checks with the reason.
- For Windows release changes, keep the app ID, profile and per-user installation stable. Keep child executables outside the ASAR archive and verify any new yt-dlp pin against upstream checksums. Do not commit generated release files. Run `npm.cmd run dist:win` and `npm.cmd run test:packaged`. Test setup and uninstall with `tests/installer.ps1` only on a Windows account without an existing installation. See README.md for the checks and their effects.
- For sustained batch changes use `npm.cmd run test:stress`. Distinguish controller memory from the memory used by Electron and separate media workers.

## Android prototype

- Keep Android dependencies and native code under `mobile/`. Use the shared job model and queue hook with a mobile backend. Preserve the desktop defaults. Keep offline conversion in the worker, limit memory use and store completed results in the bounded IndexedDB Queue until the user saves and clears them.
- Run `npm.cmd --prefix mobile ci` for a fresh mobile setup, then `npm.cmd run android:sync` and `npm.cmd run test:mobile` from the root. See [mobile/README.md](mobile/README.md). Asset sync and desktop Chromium checks do not prove native Android behavior.
- The user installed Android Studio and authorized Android SDK Platform 36 and Build Tools 35.0.0 alongside API 37. Use JDK 21 for this Gradle wrapper. Run `npm.cmd run android:debug` on Windows to produce and verify a debug APK. Test on a disposable emulator, target its serial explicitly, and keep signing keys, SDK files and generated APKs outside Git.
- For Android audio, keep local inputs and encoding in the worker and use the shared bitrate presets. Save through the chunked MediaLibrary plugin with a new pending MediaStore item. Test real MP3 and WAV exports, silent videos and native saves. Preserve the application ID and increment versionCode for updates.
- A3–A7 use the same worker for audio and video. Check both MP4 and WebM, including silent input, cancellation, the size ceiling and soundtrack preservation. Keep direct downloads opt-in and limited to HTTPS media with no credentials or persistent URLs. Keep history metadata separate from Queue blobs. Never auto-start a recovered job. Test Android upgrades only on a disposable device with explicit serial selection.
- In Android A4.5, keep website handling opt-in. Use the shared site allowlist and the native SiteDownloader plugin with fixed arguments and per-request cache directories. Never auto-fetch an incoming share. Keep raw links, signed stream URLs and extractor logs out of History. Revalidate pinned zipapp checksums during sync, verify the runtime in the APK, test shared intents and keep website compatibility claims separate from hostname recognition.
