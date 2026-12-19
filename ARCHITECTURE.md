# Arquitetura Técnica — VORTA TV

## 1. Visão Geral
`VORTA TV` combina uma WebView Vanilla ES Modules (zero frameworks, zero bundlers) com uma ponte nativa Capacitor 6 (`NativePlayerPlugin`) que delega reprodução de vídeo, rede resiliente, criptografia de credenciais, VPN WireGuard e atualizações OTA para código Java Android.

```
www/
├── index.html                 # Shell HTML5 válido, CSP base, nav Mobile/TV e modais globais
├── assets/tv-stadium-bg.webp  # Fundo editorial de estádio offline
├── fonts/*.woff2              # Space Grotesk (600/700) + Inter (400/500/600)
├── css/
│   ├── tokens.css             # Paleta Kinetic Stadium Editorial, tipografia, escala 4-pt, z-index
│   ├── base.css               # Reset, tipografia, utilitários e acessibilidade
│   ├── layout.css             # Dock flutuante mobile, topbar 10-Foot TV, overlays e modais
│   ├── components.css         # Botões, inputs, segmentos, cartões, listas e badges
│   ├── sports.css             # Hero de jogo, cartões colapsáveis, Centro de Jogo, relvado SVG
│   ├── cinema.css             # Hero VOD, faixas de poster, temporadas/episódios e fontes RD+
│   ├── player.css             # Fallback web do leitor
│   └── tv.css                 # Regras dedicadas body.tv-layout (>= 900px) e foco D-Pad
├── js/
│   ├── core/
│   │   ├── utils.js           # Constantes de versão, sanitização, datas, formatadores
│   │   ├── ota-config.js      # Endpoint GitHub Releases + comparação semver
│   │   ├── logger.js          # Ring buffer de diagnóstico em memória
│   │   ├── bridge.js          # Wrapper Capacitor NativePlayer (21 métodos + fallback Web)
│   │   ├── db.js              # IndexedDB app_db v3 (7 stores) + cifra AndroidKeyStore
│   │   └── focus.js           # Motor D-Pad 5-vias, memória por tab, Focus Groups, focus trap
│   ├── services/
│   │   ├── iptv-client.js     # Xtream Codes, M3U URL/local, XMLTV EPG + Web Workers
│   │   ├── sports-artwork.js  # 21 competições, 41 clubes, ESPN scoreboard/summary + TheSportsDB
│   │   ├── sports-matcher.js  # Matching EPG binário + fallback direitos televisivos PT
│   │   ├── sports-stadiums.js # Estádios oficiais + cache 30 dias
│   │   ├── formations.js      # 10 formações táticas + geração dinâmica + getPlayerCoords
│   │   ├── match-videos.js    # ScoreBat v3 + 12 canais YouTube RSS oficiais + filtro anti-ruído
│   │   ├── cinema-service.js  # TMDB, addons Real-Debrid/Stremio, OpenSubtitles v3
│   │   └── ota-service.js     # Verificação version.json + disparo de instalação nativa
│   └── ui/
│       ├── app.js             # Bootstrap, roteamento, tema, delegação data-img-fallback
│       ├── onboarding.js      # Wizard inicial de 4 passos
│       ├── profiles.js        # Gestão de perfis guardados
│       ├── home.js            # Hero 6 jogos + Jogos Hoje + faixas horizontais
│       ├── matches.js         # 6 dias, Ao vivo, cartões colapsáveis, Wizard 2 passos e Modal
│       ├── match-detail.js    # Centro de Jogo (5 submenus + atividade 3 camadas + 11 Inicial)
│       ├── cinema.js          # Ecrã VOD + pesquisa instantânea
│       ├── cinema-detail.js   # Detalhe filme/série, temporadas/episódios, fontes RD+
│       ├── workspace.js       # Coordenação Canais Mobile/TV
│       ├── channels-panel.js  # Gaveta mobile, sidebar TV e detalhes EPG
│       ├── virtual-channels.js# Virtualização 60fps (lista 76px mobile / grelha 3-5 cols TV)
│       ├── search-tab.js      # Pesquisa unificada + 11 chips rápidos
│       ├── profile-tab.js     # Perfil + tema + 6 subvistas
│       └── player-overlay.js  # Ponte nativa ExoPlayer + fallback web
└── workers/
    ├── m3u-worker.js          # Parsing M3U streaming em Web Worker
    └── epg-worker.js          # Parsing XMLTV em Web Worker
```

## 2. Segurança e Privacidade
- **AndroidKeyStore AES-256-GCM (`VortaKeyStore.java`):** cifra `password`, `m3uUrl`, `epgUrl`, `tmdbToken`, `rdAddons`, `network.wgConfig` e `network.proxyPass`. Leitura devolve `ReadResult(value, found, failed)`; escrita usa `SharedPreferences.Editor.commit()` síncrono; nunca elimina segredos após erro de leitura e recusa gravação em texto simples se a cifra falhar.
- **CSP:** `www/index.html` restringe frames a `youtube-nocookie.com`, `youtube.com` e `scorebat.com`. O script `scripts/patch-android.js` endurece o bundle Android para `script-src 'self'`.
- **Backup bloqueado:** `android:allowBackup="false"` e `android:fullBackupContent="false"` injetados no `AndroidManifest.xml`.
- **OTA verificado (`VortaOtaManager.java`):** `AtomicBoolean` anti-concorrência, allowlist estrita para `github.com/joaocarlinhosfm/VORTA-TV` e `objects.githubusercontent.com`, teto `MAX_OTA_APK_BYTES = 150 MB`, validação obrigatória de `SHA-256` e instalação via `FileProvider`.

## 3. Camada Nativa Android (`scripts/native-templates/`)
- `MainActivity.java`: registo de `NativePlayerPlugin`, fundo `#07090C` e configuração de barras do sistema.
- `NativePlayerPlugin.java`: 21 `@PluginMethod` com pools dedicados (8 IPTV / 12 Public API), limites `16 MB` em `httpGet` e `128 MB` em `downloadToCache`, e validação `getCanonicalFile()` em `deleteCacheFile`.
- `VortaHttpClient.java`: `1.1.1.1 DoH` + `AntiDpiSocketFactory` (Android 10+) para IPTV/streams, `SYSTEM_FIRST_DNS` sem Anti-DPI para APIs públicas e suporte a Proxy SOCKS5/HTTP.
- `VortaWireGuardManager.java`: gestão de túnel `.conf` em modo Split-Tunnel ou dispositivo completo.
- `ExoPlayerActivity.java` + `PlayerAdapters.java`: Media3 `1.3.1` + Jellyfin FFmpeg `1.3.1+2`, 4 zonas OSD, gestos táteis brilho/volume, gaveta de canais, sheet Jogos em Direto, sheet Definições (7 opções), seletor de faixas, HUD de diagnóstico, bloqueio de ecrã e cartão de erro.
