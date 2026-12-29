package io.mediacuckoo.mobile;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "ImageGallery")
public class ImageGalleryPlugin extends Plugin {
    private static final int MAX_BYTES = 12 * 1024 * 1024;

    // Capacitor dispatches this method on its plugin thread. The web layer never
    // supplies a path or an existing destination URI.
    @PluginMethod
    public void save(PluginCall call) {
        try {
            String payload = call.getString("base64");
            if (payload == null || payload.length() > MAX_BYTES * 4 / 3) {
                throw new IOException("Missing or oversized photo");
            }
            publish(getContext().getContentResolver(), call.getString("name"), call.getString("type"),
                Base64.decode(payload, Base64.NO_WRAP));
            call.resolve();
        } catch (IOException | RuntimeException error) {
            call.reject("Could not save the image to Pictures.");
        }
    }

    static Uri publish(ContentResolver resolver, String name, String type, byte[] bytes) throws IOException {
        String extension = switch (type == null ? "" : type) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/webp" -> ".webp";
            default -> throw new IOException("Unsupported image type");
        };
        if (name == null || name.length() > 120 || !name.endsWith(extension)
                || name.contains("/") || name.contains("\\") || name.startsWith(".")
                || bytes.length == 0 || bytes.length > MAX_BYTES) {
            throw new IOException("Invalid output");
        }
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (!type.equals(bounds.outMimeType) || bounds.outWidth <= 0 || bounds.outHeight <= 0
                || (long) bounds.outWidth * bounds.outHeight > 12000000L) {
            throw new IOException("Invalid image data");
        }

        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Images.Media.MIME_TYPE, type);
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MediaCuckoo");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri created = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
        if (created == null) throw new IOException("Cannot create photo");
        boolean published = false;
        try {
            try (OutputStream out = resolver.openOutputStream(created)) {
                if (out == null) throw new IOException("Cannot write photo");
                out.write(bytes);
            }
            try (InputStream in = resolver.openInputStream(created)) {
                if (in == null) throw new IOException("Cannot verify photo");
                byte[] buffer = new byte[16384];
                int offset = 0;
                int count;
                while ((count = in.read(buffer)) != -1) {
                    for (int i = 0; i < count; i++) {
                        if (offset >= bytes.length || bytes[offset++] != buffer[i]) {
                            throw new IOException("Photo data mismatch");
                        }
                    }
                }
                if (offset != bytes.length) throw new IOException("Incomplete photo");
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            if (resolver.update(created, values, null, null) != 1) throw new IOException("Cannot publish photo");
            published = true;
            return created;
        } finally {
            if (!published) resolver.delete(created, null, null);
        }
    }
}
