package com.vortatv.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePlayerPlugin.class);
        super.onCreate(savedInstanceState);
        applyDarkSystemChrome();
    }

    private void applyDarkSystemChrome() {
        Window window = getWindow();
        if (window == null) return;
        int darkBg = Color.parseColor("#07090C");
        window.setStatusBarColor(darkBg);
        window.setNavigationBarColor(darkBg);
        window.getDecorView().setBackgroundColor(darkBg);
        WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
        ctrl.setAppearanceLightStatusBars(false);
        ctrl.setAppearanceLightNavigationBars(false);
    }
}
