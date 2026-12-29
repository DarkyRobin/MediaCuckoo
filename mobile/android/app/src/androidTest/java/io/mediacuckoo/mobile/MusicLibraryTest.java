package io.mediacuckoo.mobile;

import android.content.ContentResolver;
import android.net.Uri;
import android.util.Base64;
import android.provider.MediaStore;
import android.database.Cursor;
import android.content.ContentUris;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import static org.junit.Assert.*;

public class MusicLibraryTest {
    private final ContentResolver resolver = InstrumentationRegistry.getInstrumentation()
            .getTargetContext().getContentResolver();

    private static byte[] wave(int seconds) {
        int length = seconds * 44100 * 4;
        ByteBuffer data = ByteBuffer.allocate(length + 44).order(ByteOrder.LITTLE_ENDIAN);
        data.put("RIFF".getBytes()).putInt(length + 36).put("WAVEfmt ".getBytes()).putInt(16)
                .putShort((short) 1).putShort((short) 2).putInt(44100).putInt(176400)
                .putShort((short) 4).putShort((short) 16).put("data".getBytes()).putInt(length);
        for (int i = 0; i < length / 4; i++) {
            short sample = (short) (10000 * Math.sin(2 * Math.PI * 440 * i / 44100));
            data.putShort(sample).putShort(sample);
        }
        return data.array();
    }

    private Uri store(String name, byte[] bytes) throws IOException {
        try (MediaWrite save = new MediaWrite(resolver, name, "audio/wav", bytes.length)) {
            for (int i = 0; i < bytes.length; i += 131072) {
                save.append(Arrays.copyOfRange(bytes, i, Math.min(bytes.length, i + 131072)));
            }
            return save.publish();
        }
    }

    @Test
    public void saveChunksAndRejectInvalidAudio() throws IOException {
        String name = "MediaCuckoo-" + UUID.randomUUID() + ".wav";
        byte[] data = wave(3);
        Uri first = null, second = null;
        try {
            first = store(name, data);
            second = store(name, data);
            assertNotEquals(first, second);
            assertThrows(IOException.class, () -> store("../" + name, data));
            assertThrows(IOException.class, () -> store(name, new byte[128]));
            try (MediaWrite save = new MediaWrite(resolver, name, "audio/wav", 32)) {
                save.append(new byte[16]);
                assertThrows(IOException.class, save::publish);
                assertThrows(IOException.class, () -> save.append(new byte[17]));
            }
        } finally {
            if (second != null) resolver.delete(second, null, null);
            if (first != null) resolver.delete(first, null, null);
        }
    }

    private String js(ActivityScenario<MainActivity> scenario, String code) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        scenario.onActivity(activity -> activity.getBridge().getWebView()
                .evaluateJavascript(code, result::complete));
        return result.get(25, TimeUnit.SECONDS);
    }

    private void waitFor(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        for (int i = 0; i < 240; i++) {
            if ("true".equals(js(scenario, "Boolean(" + expression + ")"))) return;
            Thread.sleep(250);
        }
        fail(expression + " timed out. " + js(scenario, "document.body.innerText"));
    }

    @Test
    public void convertWaveToMp3InWebViewAndSaveToMusic() throws Exception {
        String stem = "MC-" + UUID.randomUUID();
        Uri music = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        boolean saved = false;
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            waitFor(scenario, "document.querySelector('.modes')");
            js(scenario, "document.querySelector('.modes button:last-child').click()");
            waitFor(scenario, "document.querySelector('.audio-pickers')");
            String base64 = Base64.encodeToString(wave(1), Base64.NO_WRAP);
            js(scenario, "(()=>{const data=new DataTransfer(),input=document.querySelector('input[accept=\"audio/*\"]');"
                    + "data.items.add(new File([Uint8Array.from(atob('" + base64 + "'),c=>c.charCodeAt(0))],"
                    + "'" + stem + ".wav',{type:'audio/wav'}));input.files=data.files;"
                    + "input.dispatchEvent(new Event('change',{bubbles:true}));})()");
            waitFor(scenario, "document.querySelector('.primary:enabled')");
            js(scenario, "document.querySelector('.primary').click()");
            saveResult(scenario, stem);
            waitFor(scenario, "document.body.innerText.includes('Saved to Music/MediaCuckoo')");
            saved = true;
        } finally {
            try (Cursor rows = resolver.query(music, new String[]{"_id", "_size", "is_pending"},
                    "_display_name = ?", new String[]{stem + "-converted.mp3"}, null)) {
                assertNotNull(rows);
                if (saved) assertTrue("Expected a saved MP3", rows.getCount() == 1);
                if (rows.moveToFirst()) {
                    Uri output = ContentUris.withAppendedId(music, rows.getLong(0));
                    try {
                        assertEquals(0, rows.getInt(2));
                        assertTrue(rows.getLong(1) > 20000);
                    } finally {
                        resolver.delete(output, null, null);
                    }
                }
            }
        }
    }

    private Uri saveVideo(String name, String type, byte[] bytes) throws IOException {
        try (MediaWrite write = new MediaWrite(resolver, name, type, bytes.length)) {
            write.append(bytes);
            return write.publish();
        }
    }

    private void saveResult(ActivityScenario<MainActivity> scenario, String stem) throws Exception {
        String button = "[...document.querySelectorAll('article')].find(a=>a.innerText.includes('"
                + stem + "'))?.querySelector('.accent')";
        waitFor(scenario, button);
        js(scenario, button + ".click()");
    }

    @Test
    public void convertMp4ToWebMAndRestoreBeforeSaving() throws Exception {
        String stem = "MC-" + UUID.randomUUID();
        Uri movies = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (InputStream clip = InstrumentationRegistry.getInstrumentation().getContext()
                .getAssets().open("clip.mp4")) {
            byte[] chunk = new byte[4096];
            int n;
            while ((n = clip.read(chunk)) != -1) bytes.write(chunk, 0, n);
        }
        byte[] source = bytes.toByteArray();
        Uri first = null, second = null;
        try {
            first = saveVideo(stem + ".mp4", "video/mp4", source);
            second = saveVideo(stem + ".mp4", "video/mp4", source);
            assertNotEquals(first, second);
            assertThrows(IOException.class, () -> saveVideo(stem + ".webm", "video/webm", source));
        } finally {
            if (first != null) resolver.delete(first, null, null);
            if (second != null) resolver.delete(second, null, null);
        }
        String encoded = Base64.encodeToString(source, Base64.NO_WRAP);
        boolean saved = false;
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            waitFor(scenario, "document.querySelector('.modes')");
            js(scenario, "document.querySelector('.modes button:nth-child(2)').click()");
            waitFor(scenario, "document.querySelector('input[accept=\"video/*\"]')");
            js(scenario, "document.querySelector('section .formats button:nth-child(2)').click()");
            js(scenario, "(()=>{const d=new DataTransfer(),i=document.querySelector('input[type=file]');"
                    + "d.items.add(new File([Uint8Array.from(atob('" + encoded + "'),c=>c.charCodeAt(0))],"
                    + "'" + stem + ".mp4',{type:'video/mp4'}));i.files=d.files;"
                    + "i.dispatchEvent(new Event('change',{bubbles:true}));})()");
            waitFor(scenario, "document.querySelector('.primary:enabled')");
            js(scenario, "document.querySelector('.primary').click()");
            waitFor(scenario, "document.body.innerText.includes('" + stem + "-converted.webm')");
            js(scenario, "location.reload()");
            waitFor(scenario, "document.querySelector('.modes')");
            js(scenario, "document.querySelector('nav button:last-child').click()");
            waitFor(scenario, "document.querySelector('video')");
            saveResult(scenario, stem);
            waitFor(scenario, "document.body.innerText.includes('Saved to Movies/MediaCuckoo')");
            saved = true;
        } finally {
            try (Cursor rows = resolver.query(movies, new String[]{"_id", "_size", "is_pending"},
                    "_display_name = ?", new String[]{stem + "-converted.webm"}, null)) {
                assertNotNull(rows);
                if (saved) assertEquals(1, rows.getCount());
                if (rows.moveToFirst()) {
                    Uri output = ContentUris.withAppendedId(movies, rows.getLong(0));
                    try {
                        assertEquals(0, rows.getInt(2));
                        assertTrue(rows.getLong(1) > 1000);
                    } finally {
                        resolver.delete(output, null, null);
                    }
                }
            }
        }
    }
}
