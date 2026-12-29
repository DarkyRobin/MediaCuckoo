package io.mediacuckoo.mobile;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Owns a single public site request, from extraction through the last chunk. */
final class SiteEngine implements AutoCloseable {
    static final int CAP = 48 * 1024 * 1024;
    static final String SIZE = "This file exceeds the space available in Queue. Try a lower resolution or MP3.";
    private static final String PREFIX = "MC_META:";
    private static final String PROGRESS = "MC_BYTES:";
    private static final String META = PREFIX + "%(.{title,duration})j";
    private final Context context;
    private final File directory;
    private final String site;
    private final int limit;
    private final boolean preview;
    private final boolean audio;
    private final List<String> args;
    private volatile Process process;
    private volatile String stopped;
    private InputStream result;
    private String title;
    private double duration;
    private String problem;
    final String token;

    static final class Failure extends IOException {
        Failure(String reason) { super(reason); }
    }

    static String site(Context context, String link) throws Exception {
        if (link == null || link.length() > 4096 || link.contains("\\")) throw new Failure("Invalid website link.");
        URI uri = new URI(link);
        String host = uri.getHost();
        if (host == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null
                || uri.getPort() != -1 || uri.getRawFragment() != null) throw new Failure("Use a public HTTPS link.");
        host = host.toLowerCase(Locale.ROOT);
        try (BufferedReader in = new BufferedReader(new InputStreamReader(
                context.getResources().openRawResource(R.raw.sites), StandardCharsets.UTF_8))) {
            StringBuilder json = new StringBuilder();
            String line;
            while ((line = in.readLine()) != null) json.append(line);
            JSONObject sites = new JSONObject(json.toString());
            for (Iterator<String> i = sites.keys(); i.hasNext();) {
                String domain = i.next();
                if (host.equals(domain) || host.endsWith("." + domain)) return sites.getString(domain);
            }
        }
        throw new Failure("This website is not enabled.");
    }

    SiteEngine(Context context, String token, String url, int height, boolean audio, int limit, boolean preview)
            throws Exception {
        this.context = context.getApplicationContext();
        this.token = UUID.fromString(token).toString();
        this.site = site(context, url);
        this.preview = preview;
        this.audio = audio;
        this.limit = Math.min(CAP, limit);
        if (this.limit <= 0) throw new Failure("Save and clear completed jobs first.");
        title = site + " download";
        args = arguments(url, height, audio, this.limit, preview);
        directory = Files.createTempDirectory(context.getCacheDir().toPath(), "mc-site-").toFile();
    }

    static List<String> arguments(String url, int height, boolean audio, int limit, boolean preview) throws Failure {
        if (height != 360 && height != 480 && height != 720 && height != 1080)
            throw new Failure("Select a supported resolution.");
        List<String> args = new ArrayList<>(Arrays.asList(
                "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir",
                "--no-playlist", "--playlist-items", "1", "--match-filters", "!is_live",
                "--socket-timeout", "18", "--retries", "2", "--fragment-retries", "2",
                "--abort-on-unavailable-fragments", "--no-overwrites", "--no-colors",
                "--output", "item.%(ext)s", "--print", "video:" + META));
        if (preview) {
            Collections.addAll(args, "--skip-download", "--write-thumbnail", "--no-simulate");
        } else {
            String cap = "[height<=?" + height + "]";
            // Prefer AVC/AAC. Keep WebM streams together when MP4 is unavailable.
            String video = "bv[ext=mp4][vcodec^=avc]" + cap + "+ba[ext=m4a]"
                    + "/b[ext=mp4]" + cap + "/bv[ext=webm]" + cap + "+ba[ext=webm]"
                    + "/b[ext=webm]" + cap + "/bv[ext=mp4]" + cap + "+ba[ext=m4a]"
                    + "/bv*[ext=mp4]" + cap + "/bv*[ext=webm]" + cap;
            Collections.addAll(args, "--no-simulate", "--progress", "--newline",
                    "--progress-delta", "0.5", "--progress-template",
                    "download:" + PROGRESS + "%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s",
                    "--max-filesize", Integer.toString(limit), "--format-sort", "res:" + height,
                    "--format", audio ? "ba[ext=m4a]/ba[ext=webm]/ba/b" : video,
                    "--merge-output-format", "mp4/webm");
        }
        Collections.addAll(args, "--", url);
        return args;
    }

    // Use the Android wrapper for native library extraction. Own the process
    // directly to avoid a shell, drain output incrementally and support cancel.
    static ProcessBuilder command(Context app, File dir, List<String> options) throws Exception {
        YoutubeDL.getInstance().init(app);
        FFmpeg.getInstance().init(app);
        File bin = new File(app.getApplicationInfo().nativeLibraryDir);
        File root = new File(app.getNoBackupFilesDir(), YoutubeDL.baseName);
        File python = new File(root, "packages/python/usr");
        File script = new File(new File(root, YoutubeDL.ytdlpDirName), YoutubeDL.ytdlpBin);
        List<String> cmd = new ArrayList<>(Arrays.asList(
                new File(bin, "libpython.so").getPath(), script.getPath(),
                "--js-runtimes", "quickjs:" + new File(bin, "libqjs.so").getPath(),
                "--ffmpeg-location", new File(bin, "libffmpeg.so").getPath()));
        cmd.addAll(options);
        ProcessBuilder builder = new ProcessBuilder(cmd).directory(dir).redirectErrorStream(true);
        Map<String, String> env = builder.environment();
        env.put("LD_LIBRARY_PATH", python + "/lib:" + new File(root, "packages/ffmpeg/usr/lib"));
        env.put("SSL_CERT_FILE", python + "/etc/tls/cert.pem");
        env.put("PYTHONHOME", python.getPath());
        env.put("PYTHONNOUSERSITE", "1");
        env.put("PYTHONDONTWRITEBYTECODE", "1");
        env.put("PYTHONUNBUFFERED", "1");
        env.put("TMPDIR", dir.getPath());
        env.put("HOME", dir.getPath());
        env.put("PATH", "/system/bin:" + bin.getPath());
        return builder;
    }

    JSObject execute(Consumer<JSObject> listener) throws Exception {
        ProcessBuilder builder = command(context, directory, args);
        synchronized (this) {
            if (stopped != null) throw new Failure(stopped);
            process = builder.start();
        }
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                process.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (stopped != null) throw new Failure(stopped);
                if (line.startsWith(PREFIX)) {
                    JSONObject info = new JSONObject(line.substring(PREFIX.length()));
                    title = safeName(info.optString("title", ""), site);
                    duration = info.optDouble("duration", 0);
                    if (!preview) listener.accept(progress("0|NA|NA|NA"));
                } else if (line.startsWith(PROGRESS)) {
                    listener.accept(progress(line.substring(PROGRESS.length())));
                } else {
                    String reason = explanation(line, site);
                    if (reason != null) problem = reason;
                }
            }
        }
        int code = process.waitFor();
        if (stopped != null) throw new Failure(stopped);
        if (code != 0) throw failure();
        JSObject response = new JSObject();
        response.put("title", title);
        if (duration > 0 && Double.isFinite(duration)) response.put("duration", duration);
        File[] files = directory.listFiles();
        if (files == null) throw failure();
        if (preview) {
            if (problem != null && title.equals(site + " download")) throw failure();
            for (File file : files) {
                String thumbnail = thumbnail(file);
                if (thumbnail != null) { response.put("thumbnail", thumbnail); break; }
            }
            return response;
        }
        for (File file : files) {
            if (!file.isFile() || !file.getName().matches(audio
                    ? "item\\.(m4a|mp3|aac|ogg|opus|wav|webm|flac|mp4|mkv)" : "item\\.(mp4|webm)")) continue;
            if (file.length() > limit) throw new Failure(SIZE);
            if (file.length() == 0) throw failure();
            result = new BufferedInputStream(new FileInputStream(file));
            response.put("length", file.length());
            response.put("extension", file.getName().substring(5));
            return response;
        }
        throw failure();
    }

    private Failure failure() {
        return new Failure(problem != null ? problem : site + " did not provide a playable file. Try another public link or quality.");
    }

    static String safeName(String value, String site) {
        String clean = value.replaceAll("[\\\\/:*?\"<>|\\p{Cc}\\p{Cf}]", " ").replaceAll("\\s+", " ")
                .trim().replaceFirst("^\\.+", "").trim();
        if (clean.isEmpty() || value.contains("://")) return site + " download";
        return clean.substring(0, clean.offsetByCodePoints(0, Math.min(53, clean.codePointCount(0, clean.length()))));
    }

    static String explanation(String message, String site) {
        String line = message.toLowerCase(Locale.ROOT);
        if (line.contains("max-filesize") || line.contains("larger than max") || line.contains("file is larger")) return SIZE;
        if (line.contains("drm") || line.contains("encrypted")) return site + " marked this media as protected. It cannot be downloaded.";
        if (line.contains("sign in") || line.contains("login") || line.contains("private video") || line.contains("403") || line.contains("429"))
            return site + " restricted this request. Use a public video that allows downloads.";
        if (line.contains("requested format")) return "No compatible stream at this quality. Try a higher limit or audio only.";
        if (line.contains("unsupported url") || line.contains("does not pass filter")) return "Choose a supported single video. Live streams and playlists are unavailable.";
        if (line.contains("network is unreachable") || line.contains("unable to resolve") || line.contains("timed out"))
            return "Could not reach " + site + ". Check your connection and retry.";
        if (line.contains("unavailable") || line.contains("not available")) return "This item is unavailable on " + site + ".";
        return null;
    }

    private JSObject progress(String line) {
        JSObject data = new JSObject();
        data.put("token", token);
        data.put("title", title);
        String[] parts = line.split("\\|");
        String[] names = {"bytes", "total", "speed", "eta"};
        data.put("bytes", 0);
        for (int i = 0; i < Math.min(parts.length, names.length); i++) {
            try {
                double n = Double.parseDouble(parts[i]);
                if (Double.isFinite(n) && n >= 0) data.put(names[i], (long)n);
                if (i == 0 && n > limit) stop(SIZE);
            } catch (NumberFormatException ignored) { /* Unknown total or speed. */ }
        }
        return data;
    }

    private static String thumbnail(File file) {
        if (!file.isFile() || file.length() > 4 * 1024 * 1024) return null;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), options);
        if (options.outWidth < 1 || options.outHeight < 1) return null;
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 480) options.inSampleSize *= 2;
        Bitmap image = BitmapFactory.decodeFile(file.getPath(), options);
        if (image == null) return null;
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        image.compress(Bitmap.CompressFormat.JPEG, 78, bytes);
        image.recycle();
        return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
    }

    void checkSpace() {
        File[] files = directory.listFiles();
        if (files == null) return;
        long sum = 0;
        for (File f : files) {
            sum += f.length();
            if (f.length() > (preview ? 4 * 1024 * 1024 : limit) || sum > limit * 2L + 1024 * 1024) {
                stop(SIZE);
                return;
            }
        }
    }

    String read() throws IOException {
        if (result == null || stopped != null) throw new IOException();
        byte[] buffer = new byte[256 * 1024];
        int n = result.read(buffer);
        if (n <= 0) throw new EOFException();
        return Base64.encodeToString(buffer, 0, n, Base64.NO_WRAP);
    }

    synchronized void stop(String reason) {
        stopped = reason;
        if (process != null && process.isAlive()) process.destroyForcibly();
    }

    @Override public void close() {
        stop("Cancelled.");
        if (result != null) try { result.close(); } catch (IOException ignored) {}
        try (java.util.stream.Stream<java.nio.file.Path> paths = Files.walk(directory.toPath())) {
            paths.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (IOException ignored) { /* OS cache cleanup can remove any remnants. */ }
    }
}
