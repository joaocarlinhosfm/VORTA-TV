package com.vortatv.app;

import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

@OptIn(markerClass = UnstableApi.class)
public class ExoPlayerActivity extends AppCompatActivity {
    private static final long OSD_TIMEOUT_MS = 4500L;

    private ExoPlayer player;
    private PlayerView playerView;
    private View osdView, drawerView, sheetView, errorCard, lockOverlay;
    private ProgressBar centerSpinner, idleSpinner, epgProgress;
    private TextView diagHud, gesturePill, txtTitle, txtEpgNow, txtEpgNext, txtSheetTitle;
    private SeekBar vodSeek;
    private Button btnPlayPause, btnAspect, btnFav, btnMatches;
    private RecyclerView drawerRecycler, sheetRecycler;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<PlayerAdapters.ChannelItem> channels = new ArrayList<>();
    private final List<PlayerAdapters.SheetRow> liveMatches = new ArrayList<>();
    private PlayerAdapters.ChannelDrawerAdapter drawerAdapter;

    private String currentUrl = "", currentTitle = "VORTA TV", currentChannelId = "", lastChannelId = "", streamFormat = "m3u8", subtitleUrl = "";
    private boolean isLive = true, isFavorite = false, screenLocked = false, diagVisible = false, landscapeLocked = true;
    private int aspectIdx = 0;
    private float touchStartY = 0f, touchStartX = 0f;

    private final Runnable hideOsdTask = () -> { if (osdView != null) osdView.setVisibility(View.GONE); };
    private final Runnable hideGesturePillTask = () -> { if (gesturePill != null) gesturePill.setVisibility(View.GONE); };

    private final Runnable diagTicker = new Runnable() {
        @Override
        public void run() {
            if (player != null && diagVisible) {
                Format vf = player.getVideoFormat();
                Format af = player.getAudioFormat();
                String vInfo = vf != null ? vf.width + "x" + vf.height + " @ " + Math.round(vf.frameRate) + "fps (" + vf.sampleMimeType + ")" : "Video: --";
                String aInfo = af != null ? af.sampleMimeType + " " + af.channelCount + "ch" : "Audio: --";
                long bufMs = Math.max(0L, player.getBufferedPosition() - player.getCurrentPosition());
                diagHud.setText(vInfo + "\n" + aInfo + "\nBuffer: " + bufMs + " ms · " + streamFormat.toUpperCase());
            }
            if (player != null && !isLive && vodSeek != null && player.getDuration() > 0) {
                vodSeek.setProgress((int) ((player.getCurrentPosition() * 100L) / player.getDuration()));
            }
            handler.postDelayed(this, 1000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#07090C"));
        getWindow().setNavigationBarColor(Color.parseColor("#07090C"));
        setContentView(R.layout.activity_exo_player);

        bindViews();
        readIntentExtras(getIntent());
        setupPlayer();
        bindControls();
        loadCurrentMedia();
        showOsd();
        handler.post(diagTicker);
    }

    private void bindViews() {
        playerView = findViewById(R.id.exo_player_view);
        osdView = findViewById(R.id.exo_osd);
        drawerView = findViewById(R.id.exo_drawer);
        sheetView = findViewById(R.id.exo_sheet);
        errorCard = findViewById(R.id.exo_error_card);
        lockOverlay = findViewById(R.id.exo_lock_overlay);
        centerSpinner = findViewById(R.id.exo_center_spinner);
        idleSpinner = findViewById(R.id.exo_idle_spinner);
        diagHud = findViewById(R.id.exo_diag_hud);
        gesturePill = findViewById(R.id.exo_gesture_pill);
        txtTitle = findViewById(R.id.txt_exo_title);
        txtEpgNow = findViewById(R.id.txt_exo_epg_now);
        txtEpgNext = findViewById(R.id.txt_exo_epg_next);
        epgProgress = findViewById(R.id.exo_epg_progress);
        vodSeek = findViewById(R.id.exo_vod_seek);
        btnPlayPause = findViewById(R.id.btn_exo_play_pause);
        btnAspect = findViewById(R.id.btn_exo_aspect);
        btnFav = findViewById(R.id.btn_exo_fav);
        btnMatches = findViewById(R.id.btn_exo_matches);
        txtSheetTitle = findViewById(R.id.txt_sheet_title);
        drawerRecycler = findViewById(R.id.exo_drawer_list);
        sheetRecycler = findViewById(R.id.exo_sheet_list);
        drawerRecycler.setLayoutManager(new LinearLayoutManager(this));
        sheetRecycler.setLayoutManager(new LinearLayoutManager(this));
    }

    private void readIntentExtras(Intent intent) {
        if (intent == null) return;
        currentUrl = intent.getStringExtra("url") != null ? intent.getStringExtra("url") : "";
        currentTitle = intent.getStringExtra("title") != null ? intent.getStringExtra("title") : "VORTA TV";
        currentChannelId = intent.getStringExtra("channelId") != null ? intent.getStringExtra("channelId") : "";
        lastChannelId = intent.getStringExtra("lastChannelId") != null ? intent.getStringExtra("lastChannelId") : "";
        streamFormat = intent.getStringExtra("streamFormat") != null ? intent.getStringExtra("streamFormat") : "m3u8";
        subtitleUrl = intent.getStringExtra("subtitleUrl") != null ? intent.getStringExtra("subtitleUrl") : "";
        isLive = intent.getBooleanExtra("isLive", true);
        isFavorite = intent.getBooleanExtra("isFavorite", false);

        txtTitle.setText(currentTitle);
        findViewById(R.id.badge_exo_live).setVisibility(isLive ? View.VISIBLE : View.GONE);
        String epgNow = intent.getStringExtra("epgNow");
        String epgNext = intent.getStringExtra("epgNext");
        txtEpgNow.setText(epgNow != null && !epgNow.isEmpty() ? "Agora: " + epgNow : currentTitle);
        txtEpgNext.setText(epgNext != null && !epgNext.isEmpty() ? "A seguir: " + epgNext : "");
        epgProgress.setProgress(intent.getIntExtra("epgProgress", 0));
        epgProgress.setVisibility(isLive ? View.VISIBLE : View.GONE);
        vodSeek.setVisibility(isLive ? View.GONE : View.VISIBLE);
        btnFav.setTextColor(isFavorite ? Color.parseColor("#FACC15") : Color.parseColor("#F5F7FA"));
        parseChannelsJson(intent.getStringExtra("channelsJson"));
        parseLiveMatchesJson(intent.getStringExtra("liveMatchesJson"));
        btnMatches.setVisibility(liveMatches.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private void parseChannelsJson(String raw) {
        channels.clear();
        if (raw == null) return;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                channels.add(new PlayerAdapters.ChannelItem(o.optString("id"), o.optString("name"), o.optString("url"), o.optString("epgNow")));
            }
        } catch (Exception ignored) {}
    }

    private void parseLiveMatchesJson(String raw) {
        liveMatches.clear();
        if (raw == null) return;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                liveMatches.add(new PlayerAdapters.SheetRow(o.optString("id"), o.optString("title"), o.optString("clock")));
            }
        } catch (Exception ignored) {}
    }

    private void setupPlayer() {
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER);
        OkHttpDataSource.Factory httpFactory = new OkHttpDataSource.Factory(VortaHttpClient.getIptvClient())
                .setUserAgent("VORTA-TV/1.0");
        player = new ExoPlayer.Builder(this, renderers)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
                .build();
        playerView.setPlayer(player);

        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                boolean buffering = playbackState == Player.STATE_BUFFERING;
                boolean osdVisible = osdView.getVisibility() == View.VISIBLE;
                centerSpinner.setVisibility(buffering && osdVisible ? View.VISIBLE : View.GONE);
                btnPlayPause.setText(buffering && osdVisible ? "" : (player.isPlaying() ? "❚❚" : "▶"));
                idleSpinner.setVisibility(buffering && !osdVisible ? View.VISIBLE : View.GONE);
                if (playbackState == Player.STATE_READY) errorCard.setVisibility(View.GONE);
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (centerSpinner.getVisibility() != View.VISIBLE) btnPlayPause.setText(isPlaying ? "❚❚" : "▶");
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                TextView detail = findViewById(R.id.txt_exo_error_detail);
                detail.setText("Sem sinal (" + error.getErrorCodeName() + ").");
                errorCard.setVisibility(View.VISIBLE);
            }
        });
    }

    private void loadCurrentMedia() {
        if (player == null || currentUrl == null || currentUrl.isEmpty()) return;
        errorCard.setVisibility(View.GONE);
        MediaItem.Builder mb = new MediaItem.Builder().setUri(Uri.parse(currentUrl));
        if (subtitleUrl != null && subtitleUrl.startsWith("http")) {
            MediaItem.SubtitleConfiguration sub = new MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
                    .setMimeType(MimeTypes.APPLICATION_SUBRIP).setLanguage("pt").setSelectionFlags(C.SELECTION_FLAG_DEFAULT).build();
            mb.setSubtitleConfigurations(Collections.singletonList(sub));
        }
        player.setMediaItem(mb.build());
        player.prepare();
        player.play();
    }

    private void bindControls() {
        findViewById(R.id.btn_exo_back).setOnClickListener(v -> finish());
        btnPlayPause.setOnClickListener(v -> { if (player.isPlaying()) player.pause(); else player.play(); showOsd(); });
        findViewById(R.id.btn_exo_prev).setOnClickListener(v -> zapChannel(-1));
        findViewById(R.id.btn_exo_next).setOnClickListener(v -> zapChannel(1));
        findViewById(R.id.btn_exo_channels).setOnClickListener(v -> openChannelDrawer());
        findViewById(R.id.btn_drawer_close).setOnClickListener(v -> drawerView.setVisibility(View.GONE));
        findViewById(R.id.btn_sheet_close).setOnClickListener(v -> sheetView.setVisibility(View.GONE));
        findViewById(R.id.btn_exo_settings).setOnClickListener(v -> openOptionsSheet());
        btnAspect.setOnClickListener(v -> cycleAspectMode());
        findViewById(R.id.btn_exo_pip).setOnClickListener(v -> enterPipMode());
        findViewById(R.id.btn_exo_lock).setOnClickListener(v -> toggleScreenLock(true));
        findViewById(R.id.btn_exo_unlock).setOnClickListener(v -> toggleScreenLock(false));
        btnFav.setOnClickListener(v -> {
            isFavorite = !isFavorite;
            btnFav.setTextColor(isFavorite ? Color.parseColor("#FACC15") : Color.parseColor("#F5F7FA"));
            Toast.makeText(this, isFavorite ? "Adicionado aos favoritos" : "Removido dos favoritos", Toast.LENGTH_SHORT).show();
        });
        btnMatches.setOnClickListener(v -> openLiveMatchesSheet());
        findViewById(R.id.btn_exo_last_ch).setOnClickListener(v -> switchToLastChannel());
        findViewById(R.id.btn_err_retry).setOnClickListener(v -> loadCurrentMedia());
        findViewById(R.id.btn_err_proto).setOnClickListener(v -> toggleStreamProtocol());
        findViewById(R.id.btn_err_vlc).setOnClickListener(v -> openInExternalVlc());

        vodSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar sb, int progress, boolean fromUser) {
                if (fromUser && player != null && player.getDuration() > 0) player.seekTo((player.getDuration() * progress) / 100L);
            }
            @Override public void onStartTrackingTouch(SeekBar sb) {}
            @Override public void onStopTrackingTouch(SeekBar sb) {}
        });
        playerView.setOnTouchListener((v, ev) -> handleTouchGesture(ev));
    }

    private boolean handleTouchGesture(MotionEvent ev) {
        if (screenLocked) { lockOverlay.setVisibility(View.VISIBLE); return true; }
        if (ev.getAction() == MotionEvent.ACTION_DOWN) { touchStartY = ev.getY(); touchStartX = ev.getX(); return true; }
        if (ev.getAction() == MotionEvent.ACTION_MOVE) {
            float dy = touchStartY - ev.getY();
            if (Math.abs(dy) > 32f && osdView.getVisibility() != View.VISIBLE) {
                if (touchStartX < (playerView.getWidth() / 2f)) adjustBrightness(dy > 0 ? 0.05f : -0.05f);
                else adjustVolume(dy > 0 ? 1 : -1);
                touchStartY = ev.getY();
                return true;
            }
        }
        if (ev.getAction() == MotionEvent.ACTION_UP && Math.abs(ev.getY() - touchStartY) < 18f) { toggleOsd(); return true; }
        return false;
    }

    private void adjustBrightness(float delta) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        float next = Math.max(0.05f, Math.min(1.0f, (lp.screenBrightness < 0f ? 0.5f : lp.screenBrightness) + delta));
        lp.screenBrightness = next;
        getWindow().setAttributes(lp);
        showGesturePill("Brilho " + Math.round(next * 100) + "%");
    }

    private void adjustVolume(int step) {
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int next = Math.max(0, Math.min(max, am.getStreamVolume(AudioManager.STREAM_MUSIC) + step));
        am.setStreamVolume(AudioManager.STREAM_MUSIC, next, 0);
        showGesturePill("Volume " + Math.round((next * 100f) / Math.max(1, max)) + "%");
    }

    private void showGesturePill(String text) {
        gesturePill.setText(text);
        gesturePill.setVisibility(View.VISIBLE);
        handler.removeCallbacks(hideGesturePillTask);
        handler.postDelayed(hideGesturePillTask, 1200L);
    }

    private void toggleOsd() {
        if (osdView.getVisibility() == View.VISIBLE) { osdView.setVisibility(View.GONE); handler.removeCallbacks(hideOsdTask); }
        else showOsd();
    }

    private void showOsd() {
        if (screenLocked) return;
        osdView.setVisibility(View.VISIBLE);
        idleSpinner.setVisibility(View.GONE);
        handler.removeCallbacks(hideOsdTask);
        handler.postDelayed(hideOsdTask, OSD_TIMEOUT_MS);
    }

    private void toggleScreenLock(boolean locked) {
        screenLocked = locked;
        if (locked) { osdView.setVisibility(View.GONE); lockOverlay.setVisibility(View.VISIBLE); }
        else { lockOverlay.setVisibility(View.GONE); showOsd(); }
    }

    private void openChannelDrawer() {
        if (channels.isEmpty()) { Toast.makeText(this, "Lista de canais vazia.", Toast.LENGTH_SHORT).show(); return; }
        drawerAdapter = new PlayerAdapters.ChannelDrawerAdapter(channels, currentChannelId, (item, pos) -> {
            switchToChannel(item);
            drawerView.setVisibility(View.GONE);
        });
        drawerRecycler.setAdapter(drawerAdapter);
        drawerView.setVisibility(View.VISIBLE);
        for (int i = 0; i < channels.size(); i++) {
            if (channels.get(i).id.equals(currentChannelId)) { drawerRecycler.scrollToPosition(i); break; }
        }
    }

    private void openLiveMatchesSheet() {
        txtSheetTitle.setText("Jogos em Direto");
        sheetRecycler.setAdapter(new PlayerAdapters.SheetListAdapter(liveMatches, (row, pos) -> {
            Toast.makeText(this, row.title, Toast.LENGTH_SHORT).show();
            sheetView.setVisibility(View.GONE);
        }));
        sheetView.setVisibility(View.VISIBLE);
    }

    private void openOptionsSheet() {
        txtSheetTitle.setText("Definições");
        List<PlayerAdapters.SheetRow> opts = new ArrayList<>();
        opts.add(new PlayerAdapters.SheetRow("tracks", "Áudio, Legendas e Qualidade", "FFmpeg"));
        opts.add(new PlayerAdapters.SheetRow("aspect", "Ajuste de Ecrã", aspectLabel()));
        opts.add(new PlayerAdapters.SheetRow("proto", "Protocolo de Stream", streamFormat.toUpperCase()));
        opts.add(new PlayerAdapters.SheetRow("pip", "Janela Flutuante (PiP)", "Ativar"));
        opts.add(new PlayerAdapters.SheetRow("orient", "Orientação do Ecrã", landscapeLocked ? "Horizontal" : "Auto"));
        opts.add(new PlayerAdapters.SheetRow("diag", "Diagnóstico de Stream", diagVisible ? "Ativo" : "Desligado"));
        opts.add(new PlayerAdapters.SheetRow("vlc", "Abrir no VLC / Externo", "Externo"));

        sheetRecycler.setAdapter(new PlayerAdapters.SheetListAdapter(opts, (row, pos) -> {
            sheetView.setVisibility(View.GONE);
            switch (row.id) {
                case "tracks": openTrackSelectorSheet(); break;
                case "aspect": cycleAspectMode(); break;
                case "proto": toggleStreamProtocol(); break;
                case "pip": enterPipMode(); break;
                case "orient": toggleOrientation(); break;
                case "diag": diagVisible = !diagVisible; diagHud.setVisibility(diagVisible ? View.VISIBLE : View.GONE); break;
                case "vlc": openInExternalVlc(); break;
            }
        }));
        sheetView.setVisibility(View.VISIBLE);
    }

    private void openTrackSelectorSheet() {
        txtSheetTitle.setText("Áudio, Legendas e Qualidade");
        List<PlayerAdapters.SheetRow> rows = new ArrayList<>();
        final List<TrackSelectionOverride> overrides = new ArrayList<>();
        Tracks tracks = player.getCurrentTracks();
        for (Tracks.Group g : tracks.getGroups()) {
            TrackGroup tg = g.getMediaTrackGroup();
            String prefix = g.getType() == C.TRACK_TYPE_VIDEO ? "Vídeo" : (g.getType() == C.TRACK_TYPE_AUDIO ? "Áudio" : "Legenda");
            for (int i = 0; i < tg.length; i++) {
                Format f = tg.getFormat(i);
                String desc = g.getType() == C.TRACK_TYPE_VIDEO
                        ? (f.width + "x" + f.height)
                        : ((f.language != null ? f.language.toUpperCase() : "FAIXA") + " · " + (f.sampleMimeType != null ? f.sampleMimeType : ""));
                rows.add(new PlayerAdapters.SheetRow("trk_" + overrides.size(), prefix + " · " + desc, g.isTrackSelected(i) ? "Ativa" : ""));
                overrides.add(new TrackSelectionOverride(tg, i));
            }
        }
        if (rows.isEmpty()) rows.add(new PlayerAdapters.SheetRow("none", "Sem faixas alternativas reportadas", ""));
        sheetRecycler.setAdapter(new PlayerAdapters.SheetListAdapter(rows, (row, pos) -> {
            if (pos < overrides.size()) {
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setOverrideForType(overrides.get(pos)).build());
                Toast.makeText(this, "Faixa selecionada: " + row.title, Toast.LENGTH_SHORT).show();
            }
            sheetView.setVisibility(View.GONE);
        }));
        sheetView.setVisibility(View.VISIBLE);
    }

    private String aspectLabel() { return aspectIdx == 1 ? "Preencher" : (aspectIdx == 2 ? "Esticar" : "Original"); }

    private void cycleAspectMode() {
        aspectIdx = (aspectIdx + 1) % 3;
        int mode = aspectIdx == 1 ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM : (aspectIdx == 2 ? AspectRatioFrameLayout.RESIZE_MODE_FILL : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        playerView.setResizeMode(mode);
        btnAspect.setText("Proporção · " + aspectLabel());
    }

    private void toggleStreamProtocol() {
        if (currentUrl.endsWith(".m3u8")) { currentUrl = currentUrl.substring(0, currentUrl.length() - 5) + ".ts"; streamFormat = "ts"; }
        else if (currentUrl.endsWith(".ts")) { currentUrl = currentUrl.substring(0, currentUrl.length() - 3) + ".m3u8"; streamFormat = "m3u8"; }
        Toast.makeText(this, "Protocolo: " + streamFormat.toUpperCase(), Toast.LENGTH_SHORT).show();
        loadCurrentMedia();
    }

    private void toggleOrientation() {
        landscapeLocked = !landscapeLocked;
        setRequestedOrientation(landscapeLocked ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    }

    private void enterPipMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            osdView.setVisibility(View.GONE);
            enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build());
        }
    }

    private void openInExternalVlc() {
        if (currentUrl == null || (!currentUrl.startsWith("http://") && !currentUrl.startsWith("https://"))) {
            Toast.makeText(this, "Esquema de URL bloqueado.", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(Uri.parse(currentUrl), "video/*");
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "Nenhum leitor externo instalado.", Toast.LENGTH_SHORT).show();
        }
    }

    private void zapChannel(int delta) {
        if (channels.size() < 2) return;
        int idx = 0;
        for (int i = 0; i < channels.size(); i++) { if (channels.get(i).id.equals(currentChannelId)) { idx = i; break; } }
        switchToChannel(channels.get((idx + delta + channels.size()) % channels.size()));
    }

    private void switchToLastChannel() {
        if (lastChannelId == null || lastChannelId.isEmpty()) return;
        for (PlayerAdapters.ChannelItem item : channels) { if (item.id.equals(lastChannelId)) { switchToChannel(item); return; } }
    }

    private void switchToChannel(PlayerAdapters.ChannelItem item) {
        lastChannelId = currentChannelId;
        currentChannelId = item.id;
        currentTitle = item.name;
        currentUrl = item.url;
        txtTitle.setText(item.name);
        txtEpgNow.setText(item.epgNow == null || item.epgNow.isEmpty() ? item.name : "Agora: " + item.epgNow);
        if (drawerAdapter != null) drawerAdapter.setActiveChannelId(currentChannelId);
        loadCurrentMedia();
        showOsd();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if ((keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) && osdView.getVisibility() != View.VISIBLE) {
            showOsd();
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (sheetView.getVisibility() == View.VISIBLE) { sheetView.setVisibility(View.GONE); return true; }
            if (drawerView.getVisibility() == View.VISIBLE) { drawerView.setVisibility(View.GONE); return true; }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        handler.removeCallbacksAndMessages(null);
        if (player != null) { player.release(); player = null; }
    }
}
