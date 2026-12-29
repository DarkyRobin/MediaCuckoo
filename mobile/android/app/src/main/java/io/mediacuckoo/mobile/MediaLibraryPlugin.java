package io.mediacuckoo.mobile;

import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;

@CapacitorPlugin(name = "MediaLibrary")
public class MediaLibraryPlugin extends Plugin {
    private MediaWrite pending;

    @PluginMethod
    public synchronized void begin(PluginCall call) {
        if (pending != null) {
            call.reject("A media save is already in progress.");
            return;
        }
        try {
            pending = new MediaWrite(getContext().getContentResolver(), call.getString("name"),
                    call.getString("type"), call.getInt("size", 0));
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Could not create the media file.", e);
        }
    }

    @PluginMethod
    public synchronized void append(PluginCall call) {
        String data = call.getString("base64");
        try {
            if (pending == null || data == null || data.length() > 524288) {
                throw new IOException("Invalid media chunk.");
            }
            pending.append(Base64.decode(data, Base64.NO_WRAP));
            call.resolve();
        } catch (IOException | RuntimeException e) {
            discard();
            call.reject("Could not write the media file.", e);
        }
    }

    @PluginMethod
    public synchronized void finish(PluginCall call) {
        try {
            if (pending == null) throw new IOException("Missing media file.");
            pending.publish();
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Could not verify the saved media.", e);
        } finally {
            discard();
        }
    }

    @PluginMethod
    public synchronized void abort(PluginCall call) {
        discard();
        call.resolve();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        discard();
    }

    private void discard() {
        if (pending != null) pending.close();
        pending = null;
    }
}
