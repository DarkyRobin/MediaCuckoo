package io.mediacuckoo.mobile;

import android.content.Context;
import android.content.Intent;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;
import org.junit.Test;

import static org.junit.Assert.*;

public class SiteEngineTest {
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private static final String YOUTUBE = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
    private static final String DAILY = "https://www.dailymotion.com/video/xaxtaku";

    @Test public void validatesHostsAndErrors() throws Exception {
        assertEquals("YouTube", SiteEngine.site(context, YOUTUBE));
        assertEquals("Dailymotion", SiteEngine.site(context, "https://dai.ly/xaxtaku"));
        for (String bad : new String[]{"https://notyoutube.com/a", "https://youtube.com.example.com/x",
                "https://user@youtube.com/x", "file:///x", "https://localhost/x", "http://youtu.be/a"}) {
            assertThrows(Exception.class, () -> SiteEngine.site(context, bad));
        }
        assertThrows(SiteEngine.Failure.class, () -> SiteEngine.arguments(DAILY, 0, false, 42, false));
        assertFalse(SiteEngine.explanation("ERROR: Sign in https://example.com/private", "YouTube").contains("https"));
        assertEquals("YouTube download", SiteEngine.safeName("https://example.com/key", "YouTube"));
    }

    private String js(ActivityScenario<MainActivity> activity, String code) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        activity.onActivity(a -> a.getBridge().getWebView().evaluateJavascript(code, result::complete));
        return result.get(30, TimeUnit.SECONDS);
    }

    private void checkShare(ActivityScenario<MainActivity> activity, String url, String label) throws Exception {
        for (int i = 0; i < 150; i++) {
            if ("true".equals(js(activity, "document.querySelector('.link input')?.value==='" + url
                    + "' && document.body.innerText.includes('" + label + "')"))) {
                assertEquals("true", js(activity, "!!document.querySelector('.primary:enabled') && !document.querySelector('nav b')"));
                return;
            }
            Thread.sleep(250);
        }
        fail("Share missing. " + js(activity, "document.body.innerText"));
    }

    @Test public void receivesBothColdAndWarmSharesWithoutStartingJobs() throws Exception {
        Intent shared = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK).setAction(Intent.ACTION_SEND)
                .setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Shared video\n" + YOUTUBE);
        try (ActivityScenario<MainActivity> activity = ActivityScenario.launch(shared)) {
            checkShare(activity, YOUTUBE, "YouTube");
            activity.onActivity(a -> InstrumentationRegistry.getInstrumentation().callActivityOnNewIntent(a,
                    new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, DAILY)));
            checkShare(activity, DAILY, "Dailymotion");
            js(activity, "document.querySelector('.formats button:last-child').click()");
            assertEquals("true", js(activity, "document.body.innerText.includes('Download MP3')"));
        }
    }

    private String run(File dir, List<String> args) throws Exception {
        Process process = SiteEngine.command(context, dir, args).start();
        try {
            StringBuilder output = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                String line;
                while ((line = reader.readLine()) != null) output.append(line).append('\n');
            }
            assertEquals(output.toString(), 0, process.waitFor());
            return output.toString();
        } finally { if (process.isAlive()) process.destroyForcibly(); }
    }

    // Network probes are opt-in. Do not request media bytes, cookies or thumbnail files.
    @Test public void metadataOnly() throws Exception {
        if (!"yes".equals(InstrumentationRegistry.getArguments().getString("probeSites"))) return;
        for (String url : Arrays.asList(YOUTUBE, DAILY)) {
            String site = SiteEngine.site(context, url);
            File dir = Files.createTempDirectory(context.getCacheDir().toPath(), "test-site-").toFile();
            try {
                List<String> args = new ArrayList<>(Arrays.asList("--ignore-config", "--no-plugin-dirs",
                        "--no-cache-dir", "--no-remote-components", "--no-playlist", "--no-check-formats",
                        "--socket-timeout", "10", "--retries", "0", "--extractor-retries", "0",
                        "--simulate", "--print", "MC_OK:%(id)s", "--", url));
                Process process = SiteEngine.command(context, dir, args).start();
                String status = "No result";
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (line.startsWith("MC_OK:")) status = "Metadata resolved";
                        else if (line.contains("ERROR:")) {
                            status = line.replaceAll("https?://[^ ]+", "[link]");
                        }
                    }
                } finally { if (process.isAlive()) process.destroyForcibly(); }
                android.util.Log.i("MediaProbe", site + " " + status);
            } finally { dir.delete(); }
        }
    }

    @Test public void runsPinnedExtractorAndDownloadsLocalFixture() throws Exception {
        File dir = Files.createTempDirectory(context.getCacheDir().toPath(), "test-extractor-").toFile();
        try {
            assertEquals("2026.12.12", run(dir, Arrays.asList("--version")).trim());
            String sites = run(dir, Arrays.asList("--list-extractors")).toLowerCase(Locale.ROOT);
            assertTrue(sites.contains("youtube") && sites.contains("dailymotion"));
            File source = new File(dir, "sample.mp4");
            try (InputStream clip = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("clip.mp4")) {
                Files.copy(clip, source.toPath());
            }
            JSONObject data = new JSONObject().put("id", "fixture").put("title", "Synthetic sample")
                    .put("url", source.toURI().toString()).put("ext", "mp4")
                    .put("vcodec", "avc1").put("acodec","aac").put("height",96)
                    .put("extractor","generic").put("extractor_key","Generic").put("webpage_url", YOUTUBE);
            File json = new File(dir, "fixture.json");
            Files.write(json.toPath(), data.toString().getBytes(StandardCharsets.UTF_8));
            List<String> args = SiteEngine.arguments(YOUTUBE, 720, false, SiteEngine.CAP, false);
            args.subList(args.size()-2, args.size()).clear();
            // Only test code may supply a local fixture or enable file URLs.
            Collections.addAll(args, "--enable-file-urls", "--load-info-json", json.getPath());
            String output = run(dir, args);
            assertTrue(output, output.contains("MC_META:") && output.contains("MC_BYTES:"));
            assertArrayEquals(Files.readAllBytes(source.toPath()), Files.readAllBytes(new File(dir, "item.mp4").toPath()));

            // Exercise the FFmpeg path used when sites serve picture and sound separately.
            File combined = new File(dir, "item.mp4");
            assertTrue(combined.delete());
            data.remove("url");
            data.put("formats", new org.json.JSONArray()
                    .put(new JSONObject().put("format_id", "v").put("url", source.toURI().toString())
                            .put("ext", "mp4").put("vcodec", "avc1").put("acodec", "none").put("height", 96))
                    .put(new JSONObject().put("format_id", "a").put("url", source.toURI().toString())
                            .put("ext", "m4a").put("vcodec", "none").put("acodec", "aac")));
            Files.write(json.toPath(), data.toString().getBytes(StandardCharsets.UTF_8));
            run(dir, args);
            android.media.MediaExtractor reader = new android.media.MediaExtractor();
            try {
                reader.setDataSource(combined.getPath());
                Set<String> tracks = new HashSet<>();
                for (int i = 0; i < reader.getTrackCount(); i++)
                    tracks.add(reader.getTrackFormat(i).getString(android.media.MediaFormat.KEY_MIME).split("/")[0]);
                assertTrue(tracks.contains("audio") && tracks.contains("video"));
            } finally { reader.release(); }
        } finally {
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) f.delete();
            dir.delete();
        }
    }
}
