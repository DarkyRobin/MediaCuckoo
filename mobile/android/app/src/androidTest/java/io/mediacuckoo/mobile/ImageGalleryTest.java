package io.mediacuckoo.mobile;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.net.Uri;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.UUID;
import org.junit.Test;
import static org.junit.Assert.*;

public class ImageGalleryTest {
    @Test
    public void createsSeparateImagesAndRejectsBadData() throws IOException {
        ContentResolver resolver = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        Bitmap image = Bitmap.createBitmap(12, 10, Bitmap.Config.ARGB_8888);
        assertTrue(image.compress(Bitmap.CompressFormat.PNG, 100, data));
        String name = "MediaCuckoo-" + UUID.randomUUID() + ".png";
        Uri first = null, second = null;
        try {
            first = ImageGalleryPlugin.publish(resolver, name, "image/png", data.toByteArray());
            second = ImageGalleryPlugin.publish(resolver, name, "image/png", data.toByteArray());
            assertNotEquals(first, second);
            assertThrows(IOException.class, () -> ImageGalleryPlugin.publish(resolver, name, "image/png", new byte[]{1}));
            assertThrows(IOException.class, () -> ImageGalleryPlugin.publish(resolver, "../" + name, "image/png", data.toByteArray()));
        } finally {
            if (second != null) resolver.delete(second, null, null);
            if (first != null) resolver.delete(first, null, null);
        }
    }
}
