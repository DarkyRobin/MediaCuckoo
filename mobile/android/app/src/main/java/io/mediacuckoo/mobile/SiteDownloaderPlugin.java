package io.mediacuckoo.mobile;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.*;

@CapacitorPlugin(name = "SiteDownloader")
public class SiteDownloaderPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor();
    private volatile SiteEngine active;

    @Override protected void handleOnNewIntent(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction()) || !"text/plain".equals(intent.getType())) return;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null || text.length() > 32768) return;
        JSObject data = new JSObject();
        data.put("text", text.toString());
        notifyListeners("shared", data, true);
    }

    @PluginMethod public void preview(PluginCall call) { start(call, true); }
    @PluginMethod public void begin(PluginCall call) { start(call, false); }

    private synchronized void start(PluginCall call, boolean preview) {
        if (active != null) {
            call.reject("Another site request is still running.");
            return;
        }
        try {
            SiteEngine task = new SiteEngine(getContext(), call.getString("token"), call.getString("url"),
                    call.getInt("height", 720), call.getBoolean("audio", false), call.getInt("limit", 0), preview);
            active = task;
            worker.execute(() -> run(call, task, preview));
        } catch (Exception error) {
            call.reject(error instanceof SiteEngine.Failure ? error.getMessage() : "Invalid website request.");
        }
    }

    private void run(PluginCall call, SiteEngine task, boolean preview) {
        ScheduledFuture<?> sizeCheck = clock.scheduleAtFixedRate(task::checkSpace, 1, 1, TimeUnit.SECONDS);
        ScheduledFuture<?> timeout = clock.schedule(() -> task.stop("Website timed out. Try again later."),
                preview ? 70 : 600, TimeUnit.SECONDS);
        try {
            JSObject data = task.execute(event -> notifyListeners("transfer", event));
            if (preview) finish(task);
            call.resolve(data);
        } catch (Exception | LinkageError error) {
            finish(task);
            call.reject(error instanceof SiteEngine.Failure ? error.getMessage()
                    : "The website extractor could not run. Check free storage or try another link.");
        } finally {
            sizeCheck.cancel(false);
            timeout.cancel(false);
        }
    }

    @PluginMethod public void read(PluginCall call) {
        SiteEngine task = active;
        if (task == null || !task.token.equals(call.getString("token"))) {
            call.reject("This transfer is no longer available.");
            return;
        }
        worker.execute(() -> {
            try {
                JSObject data = new JSObject();
                data.put("chunk", task.read());
                call.resolve(data);
            } catch (Exception error) {
                finish(task);
                call.reject("Could not read the completed download.");
            }
        });
    }

    private synchronized void finish(SiteEngine task) {
        if (active == task) {
            active = null;
            task.close();
        }
    }

    @PluginMethod public void release(PluginCall call) {
        SiteEngine task = active;
        if (task == null || !task.token.equals(call.getString("token"))) {
            call.resolve();
            return;
        }
        task.stop("Cancelled.");
        worker.execute(() -> { finish(task); call.resolve(); });
    }

    @Override protected void handleOnDestroy() {
        SiteEngine task = active;
        if (task != null) {
            task.stop("Cancelled.");
            worker.execute(() -> finish(task));
        }
        worker.shutdown();
        clock.shutdown();
    }
}
