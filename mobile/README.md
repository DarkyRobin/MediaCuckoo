# MediaCuckoo Mobile · Android prototype 0.7.1

## Install or update

Choose one APK for an Android 10 or newer phone. Both contain the same features.

| Phone | File in `release/` | Size |
| --- | --- | --- |
| 64-bit ARM | `MediaCuckoo-0.7.1-arm64-debug.apk` | 65 MB |
| Other supported processors or unsure | `MediaCuckoo-0.7.1-debug.apk` | 211 MB |

Transfer the APK to the phone and open it. Choose **Update** over 0.7.0 or another earlier build signed by the same key. Uninstalling removes the app's private Queue and History. Save any unsaved work in 0.1 or 0.2 before updating. The Android version is independent of Windows 0.3.0.

## Convert and edit video

1. Open **Convert → Video** and select one or more MP4, MOV, M4V, MKV or WebM files.
2. Choose MP4 (H.264 and AAC) or WebM (VP8 and Opus), then a resolution. Resizing preserves orientation and avoids enlarging small clips. Balanced quality can reuse compatible tracks to save time. Actual encoding support depends on the phone and WebView. Try WebM if an MP4 encoder is unavailable.
3. Choose **Convert**, **Compress** or **Edit**. Settings apply to every file in the batch. The app keeps the primary video and audio tracks. Silent video works too.
4. Start the batch, then preview each successful result in Queue. Use **Save to Movies** for a new file under `Movies/MediaCuckoo`. A completed Queue entry alone does not place a copy in Movies.

**Compress** takes a maximum percentage of the original file size. Video estimates a bitrate that leaves room for sound and container overhead. Image compression tries progressively lower quality for JPG or WebP. MP3 compression uses the selected bitrate. If the result exceeds the target, the job fails without publishing that result. Try a lower resolution, smaller bitrate or higher percentage.

**Edit** trims a clip using start and end times in seconds. Leave the end blank to keep the rest. You can crop an equal number of pixels from all four video edges and mute a soundtrack. Audio supports trimming. Editing and compression are separate operations. Choose a new input to process a saved output again.

## Download from a website on Android

1. Open a public video in Chrome or the site’s app. Choose **Share → MediaCuckoo** or paste its HTTPS URL on the Download tab. The app opens the draft and waits for your action.
2. Check the detected website. For a single link, tap **Preview** to request the title, duration and a small thumbnail if available. You can skip this step.
3. Choose **Video** and a maximum height (360p, 480p, 720p or 1080p) or **MP3** for 192 kbps audio. **Add link** adds another address. The website setting applies to all website entries. Direct files retain their original encoding. The eight-item limit includes current selections and queued results.
4. Tap **Download**. The shared Queue processes entries in order and lets you cancel or retry individual jobs. Open a completed result, then use **Save to Movies** or **Save to Music**. If the 48 MiB limit is exceeded, select a lower resolution. MP3 extraction also needs the source stream to fit the available space.

The Android build runs [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) locally with Python, QuickJS and FFmpeg provided by [youtubedl-android](https://github.com/yausername/youtubedl-android/tree/0.18.1). The first website request unpacks the runtime in private storage. Local image, video and audio conversion work independently. The portable HTML file can identify sites but needs Android for website extraction.

The hostname list in `mobile/sites.json` routes YouTube (including Shorts and youtu.be), Dailymotion (including dai.ly), Vimeo, Facebook, Instagram, TikTok, X, Reddit, Pinterest, Twitch, Bilibili, Rumble, Streamable, SoundCloud, Bandcamp, Mixcloud, Audiomack, Internet Archive, Google Drive, Dropbox, OneDrive and MediaFire to the extractor. Recognition alone cannot guarantee a usable stream. Some sharing or file-hosting pages are unsupported by the extractor. Use only content you have permission to save. Login, cookies, protected content, live streams and playlist downloads are outside this implementation. Site restrictions, codec support, location and extractor changes affect availability. The app never requests a browser session.

## Download a direct media file

Use **Download** to paste a final HTTPS URL to an authorized MP4, WebM, MP3, WAV, JPG, PNG or WebP file. The server must send the appropriate media type and allow cross-origin access. The direct-file route rejects redirects, login credentials, HTML pages and playlists. It sends no browser cookies and stores no links in History or the persistent Queue. A download can be retried while its link remains in memory. Direct requests have a 120-second timeout. Website transfers have a ten-minute timeout. Downloaded files keep their original encoding and receive a generated name. Use Queue to preview and save them.

The APK requests Internet access for this feature. Local processing still works offline. No files are uploaded. The web preview uses browser requests for direct files.

## Queue and History

Queue retains completed results in IndexedDB. Save to the phone's media library before clearing results, clearing app data or uninstalling. **Clear completed** removes Queue copies only. **History** keeps up to 250 completion records separately, with its own clear action. Repeated saves of one job create separate physical files and a single history record.

The shared queue runs one file at a time. Use **Run next** or **Remove** on waiting jobs. Active work can be cancelled. Failed and cancelled local jobs keep their inputs for retry, up to 128 MiB per input. Interrupted local work returns for manual retry. Larger inputs must be selected again. If storage is full or disabled, save your work before leaving. File selections outside Queue are temporary. Keep the app open during processing. Android background processing is outside this build.

## Try audio or extract a soundtrack

The **Images**, **Video** and **Audio** tabs keep separate selections.

1. Tap **Audio**, then **Add audio** for a recording or **Add video** for a local video. You can mix them in a batch.
2. Choose **MP3** at 128, 192 (default) or 320 kbps, or **WAV** for uncompressed 16-bit PCM. Both produce 44.1 kHz stereo. Increasing the bitrate cannot restore missing detail from a compressed source.
3. Tap **Convert**. The app takes the primary audio track and skips the picture. Keep the app open. A clip with no audio track fails individually so the next job can run.
4. In **Queue**, play the result and tap **Save to Music**. Look in `Music/MediaCuckoo` for the file with the `-converted` suffix. The portable preview uses **Download**. Clearing completed jobs leaves saved files in place.

Try WAV, MP3, M4A, AAC, FLAC, Ogg, Opus, MP4, MOV, M4V, WebM or MKV. Support depends on the actual codec and your Android System WebView. Use a recent WebView. Playlists and online sources are excluded.

Keep up to eight files across all tabs and Queue. Each video or audio result can use up to 48 MiB (roughly 34 minutes of 192 kbps MP3 or 4 minutes 45 seconds of WAV). Completed results share a 96 MiB limit. Save and clear completed items to make room.

## Try an image

Copy `release/MediaCuckoo-Mobile.html` to a phone and open it in a recent Chrome browser. Use **Open with** in the file manager if it opens in a document viewer. Some Android file handlers restrict scripts, workers or downloads from local HTML. The same file runs in desktop Chrome or Edge.

1. Tap **Choose images** and select one or more JPG, PNG or WebP photos.
2. Choose a format, quality and resolution. PNG is lossless. JPG fills transparent areas with white. Resolution limits fit both portrait and landscape photos without enlargement.
3. Tap **Convert**. Navigate between Convert and Queue while the worker runs. You can cancel the active job, remove a waiting job or retry a failed or cancelled job.
4. In Queue, tap **Download** in the browser or **Save to Pictures** in the Android app. A completed job means the output was converted and checked. Save it before clearing the Queue. Browser downloads are handled by your browser.

The preview processes still images locally. An image batch can contain up to 40 MiB, with 16 MiB and 24 megapixels per input. The worker limits each output to 12 megapixels, 8192 pixels per side and 12 MiB. For large photos, select a smaller resolution. Animated images use a still frame. Image metadata is not carried over. Keep the app open while it processes files.

## Build the preview

Run from the repository root with Node.js 22.22 and npm. On a fresh checkout install the root dependencies with `npm.cmd ci`. For a project with working Windows dependencies, keep them in place.

```powershell
npm.cmd --prefix mobile ci
npm.cmd run build:mobile
npm.cmd run test:mobile
npm.cmd run android:sync
```

Android sync runs `mobile/prepare-downloader.mjs`. It verifies the standalone yt-dlp zipapp against the official SHA-256, fetching the pinned package during the first build, and stages the website list and zipapp in the ignored `mobile/android/app/extractor/raw` directory. Run sync before building from Android Studio. The build resolves the Android wrapper and FFmpeg from Maven Central. The universal APK includes four native architectures, so it is significantly larger than 0.7.0.

The Vite build writes `mobile/www` for Capacitor and a self-contained HTML file under `release/`. Asset sync copies the web build into the native project. These commands require no Android SDK. Set `$env:MOBILE_SCREENSHOT = "1"` for the mobile test to capture the mobile screens in `release/`. The mobile test uses Electron, Sharp and FFmpeg on the development machine to generate samples and verify downloaded outputs. Its HTTPS handler serves a local fixture and an error response. It tests retry and cancellation without connecting to an external host. No desktop executable runs on the phone.

## Android Studio project

The native wrapper targets Android API 36 and requires Android 10 or newer, a current Android System WebView, Java 21 and the Gradle wrapper in `mobile/android`. The [Capacitor Android guide](https://capacitorjs.com/docs/android) describes opening and running a synced project. Use an already configured Android development environment for these optional steps.

```powershell
npm.cmd run android:sync
npm.cmd --prefix mobile run open
```

## Build a debug APK on Windows

Use JDK 21, Android SDK Platform 36, Build Tools 35.0.0 and Platform Tools. Additional platform versions may coexist. Set `JAVA_HOME` to your JDK 21 folder and `ANDROID_HOME` to your SDK root. The build script can also find the project-local JDK in `release/android-tools/jdk21` and the default SDK in `%LOCALAPPDATA%\Android\Sdk`. Neither the JDK nor the SDK is stored in Git.

From the project root, run `npm.cmd run android:debug`. The command syncs Capacitor, compiles the APK, checks its alignment and signature, then writes `release\MediaCuckoo-0.7.1-debug.apk` and its SHA-256 file. For a smaller build specifically for 64-bit ARM phones, run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File mobile/build-debug.ps1 -Arm64Only` after sync. This writes a separate `-arm64-debug.apk`. Use the universal APK if unsure of the phone architecture. This APK uses a development signing key. Keep the same debug key to install updates over an earlier test build. Use a separate release signing process for distribution.

For native tests, run `mobile\android\gradlew.bat -p mobile\android connectedDebugAndroidTest` with only a disposable test emulator connected. The tests exercise duplicate names, chunked writes, invalid data and cleanup. WebView tests supply generated WAV and MP4 files directly to the file inputs, exercise Queue restoration and save MP3 and WebM results. The tiny `androidTest/assets/clip.mp4` fixture is one second of solid blue video with a generated 440 Hz tone. It is excluded from the app APK. Check the system picker separately on a phone. The site tests exercise incoming share intents and a local generated clip. Only an explicit instrumentation argument `-e probeSites yes` enables the two public metadata probes. The probes do not request media files.

The app uses Capacitor's file picker and two Java plugins for Android's [shared media storage](https://developer.android.com/training/data-storage/shared/media). Each save creates a new pending item under Pictures/MediaCuckoo, Music/MediaCuckoo or Movies/MediaCuckoo. The media bridge transfers up to 384 KiB per call and checks the saved bytes and media track before publishing. The app requests no broad storage permissions.

## Shared behavior

The mobile UI imports the existing React queue hook, job transitions and format presets. The injected worker backend owns one active conversion and stores results locally. Desktop conversion still uses Electron, FFmpeg, Sharp and SQLite. The portable preview relies on the browser’s local storage and download behavior.

## Offline media engine

[Mediabunny](https://mediabunny.dev/guide/converting-media-files) reads local containers in a dedicated worker. The [MP3 encoder](https://mediabunny.dev/guide/extensions/mp3-encoder) bundles LAME as WebAssembly. The worker verifies audio sample rate, channel count and duration. It checks video dimensions, duration, sample frames and the presence of the expected soundtrack. The HTML contains the dependency notices and license texts in the `licenses` template. See [Mediabunny source](https://github.com/Vanilagy/mediabunny) and [LAME source](https://lame.sourceforge.io/). The Android extractor dependencies include GPL-licensed components. Review the full license, notices and corresponding source requirements before distributing beyond this personal debug build.
