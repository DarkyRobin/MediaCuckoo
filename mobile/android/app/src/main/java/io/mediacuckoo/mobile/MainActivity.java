package io.mediacuckoo.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ImageGalleryPlugin.class);
        registerPlugin(MediaLibraryPlugin.class);
        registerPlugin(SiteDownloaderPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
