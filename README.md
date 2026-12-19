# VORTA TV (`vorta-tv`)

Aplicação híbrida de **IPTV, Futebol em Direto e Cinema/Séries** para **Android Mobile** e **Android TV (10-Foot UI)** a partir de um único código-fonte Vanilla ES Modules empacotado em **Capacitor 6** com leitor nativo **Media3 ExoPlayer 1.3.1 + Jellyfin FFmpeg**, cifra **AndroidKeyStore AES-256-GCM**, rede **DoH 1.1.1.1 + Anti-DPI / WireGuard / Proxy SOCKS5-HTTP** e atualizações **OTA via GitHub Releases**.

## Identificadores
- **Nome:** `VORTA TV`
- **Application ID:** `com.vortatv.app`
- **Slug:** `vorta-tv`
- **Prefixo Nativo / CI:** `Vorta` / `VORTA`
- **Repositório OTA:** `https://github.com/joaocarlinhosfm/VORTA-TV`

## Linguagem Visual — *Kinetic Stadium Editorial*
- **Modo Escuro (padrão mobile e obrigatório na Android TV em `auto`):** `#07090c` (*Carbon Ink*), `#101318`, `#181d24`, `#c8ff32` (*Electric Volt*), `#ff3b30` (*Signal Vermilion*).
- **Modo Claro Editorial:** `#f3f4f6` (*Alabaster Stone*), `#ffffff`, `#116d36` (*Stadium Pine*), `#dc2626`.
- **Tipografia local (zero CDNs):** `Space Grotesk` (600, 700) + `Inter` (400, 500, 600) em `www/fonts/*.woff2`.
- **Escala espacial estrita de 4 pontos:** todos os `padding`, `margin` e `gap` usam `{0, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128}px`.

## Execução Local e Testes
```bash
npm install
npm test
```

## Build Android & OTA
```bash
npm run android:prepare
cd android && ./gradlew assembleDebug
```
Para publicar atualização OTA automática, inclui `[ota]` na mensagem de commit em `main` ou cria uma tag `v*`. Secrets opcionais para assinatura release em GitHub Actions:
- `VORTA_KEYSTORE_BASE64`
- `VORTA_KEYSTORE_PASSWORD`
- `VORTA_KEY_ALIAS`
- `VORTA_KEY_PASSWORD`
