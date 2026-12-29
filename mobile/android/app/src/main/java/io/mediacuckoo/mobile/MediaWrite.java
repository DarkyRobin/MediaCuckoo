package io.mediacuckoo.mobile;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.Log;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

// Always insert a new pending MediaStore row. Only publish after read-back.
final class MediaWrite implements AutoCloseable {
    private final ContentResolver resolver;
    private final Uri uri;
    private final int expected;
    private final boolean mp3;
    private final boolean video;
    private final boolean webm;
    private final MessageDigest digest = sha256();
    private int written;
    private OutputStream stream;
    private boolean closed;

    MediaWrite(ContentResolver resolver, String name, String type, int size) throws IOException {
        mp3 = "audio/mpeg".equals(type);
        webm = "video/webm".equals(type);
        video = webm || "video/mp4".equals(type);
        String suffix = video ? (webm ? ".webm" : ".mp4") : (mp3 ? ".mp3" : ".wav");
        if ((!video && !mp3 && !"audio/wav".equals(type)) || name == null || name.length() > 126
                || name.startsWith(".") || name.matches("(?s).*[\\\\/\\p{Cntrl}].*")
                || !name.endsWith(suffix) || size <= 0 || size > 48 * 1024 * 1024) {
            throw new IOException("Invalid media settings.");
        }
        this.resolver = resolver;
        expected = size;
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, type);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_MUSIC) + "/MediaCuckoo");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri collection = video
                ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        uri = resolver.insert(collection, values);
        if (uri == null) throw new IOException("Cannot create media.");
        try {
            stream = resolver.openOutputStream(uri);
            if (stream == null) throw new IOException("Cannot open media.");
        } catch (IOException | RuntimeException e) {
            close();
            throw e;
        }
    }

    void append(byte[] bytes) throws IOException {
        if (stream == null || bytes.length == 0 || bytes.length > 384 * 1024
                || bytes.length > expected - written) throw new IOException("Invalid media length.");
        stream.write(bytes);
        digest.update(bytes);
        written += bytes.length;
    }

    Uri publish() throws IOException {
        if (stream == null || written != expected) throw new IOException("Incomplete media.");
        stream.close();
        stream = null;
        MessageDigest saved = sha256();
        try (InputStream input = resolver.openInputStream(uri)) {
            if (input == null) throw new IOException("Cannot read saved media.");
            // Check the container as well as the decoded track before publication.
            byte[] block = new byte[32768];
            if (video) {
                int n = 0;
                while (n < 12) {
                    int length = input.read(block, n, 12 - n);
                    if (length <= 0) throw new IOException("Incomplete video header.");
                    n += length;
                }
                boolean valid = webm
                        ? block[0] == 0x1a && block[1] == 0x45 && (block[2] & 255) == 0xdf && (block[3] & 255) == 0xa3
                        : block[4] == 'f' && block[5] == 't' && block[6] == 'y' && block[7] == 'p';
                if (!valid) throw new IOException("Unexpected video container.");
                saved.update(block, 0, n);
            }
            int n;
            while ((n = input.read(block)) != -1) saved.update(block, 0, n);
        }
        if (!MessageDigest.isEqual(digest.digest(), saved.digest())) throw new IOException("Audio mismatch.");
        checkTrack();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        if (resolver.update(uri, values, null, null) != 1) throw new IOException("Cannot publish media.");
        closed = true;
        return uri;
    }

    private void checkTrack() throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        try (ParcelFileDescriptor fd = resolver.openFileDescriptor(uri, "r")) {
            if (fd == null) throw new IOException("Cannot read media track.");
            extractor.setDataSource(fd.getFileDescriptor());
            if (video) {
                for (int i = 0; i < extractor.getTrackCount(); i++) {
                    MediaFormat track = extractor.getTrackFormat(i);
                    String codec = track.getString(MediaFormat.KEY_MIME);
                    if (codec == null || !codec.startsWith("video/")) continue;
                    if (webm && !codec.contains("vp8") && !codec.contains("vp9") && !codec.contains("av01")) {
                        throw new IOException("Unsupported WebM track.");
                    }
                    extractor.selectTrack(i);
                    if (track.getInteger(MediaFormat.KEY_WIDTH) <= 0 || track.getInteger(MediaFormat.KEY_HEIGHT) <= 0
                            || extractor.getSampleSize() <= 0) throw new IOException("Invalid video.");
                    return;
                }
                throw new IOException("No video track.");
            }
            if (extractor.getTrackCount() != 1) throw new IOException("Expected a single track.");
            MediaFormat format = extractor.getTrackFormat(0);
            extractor.selectTrack(0);
            if (!(mp3 ? "audio/mpeg" : "audio/raw").equals(format.getString(MediaFormat.KEY_MIME))
                    || format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) <= 0
                    || format.getInteger(MediaFormat.KEY_SAMPLE_RATE) <= 0
                    || extractor.getSampleSize() <= 0) throw new IOException("Invalid audio track.");
        } finally {
            extractor.release();
        }
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override
    public void close() {
        if (closed) return;
        closed = true;
        try {
            if (stream != null) stream.close();
        } catch (IOException | RuntimeException e) {
            Log.w("MediaWrite", "Failed closing pending media", e);
        }
        stream = null;
        try {
            resolver.delete(uri, null, null);
        } catch (RuntimeException e) {
            Log.w("MediaWrite", "Failed removing pending audio", e);
        }
    }
}
