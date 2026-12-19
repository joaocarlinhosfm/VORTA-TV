import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  APP_NAME,
  APP_ID,
  APP_SLUG,
  APP_VERSION,
  escapeHtml,
  normalizeText,
  isAdultCategory,
  isValidHttpUrl
} from '../www/js/core/utils.js';
import {
  OTA_REPO,
  OTA_CURRENT_VERSION,
  OTA_ALLOWED_HOSTS,
  compareSemver,
  isAllowedOtaUrl
} from '../www/js/core/ota-config.js';
import {
  DB_NAME,
  DB_VERSION,
  DB_STORES,
  SECRET_FIELDS,
  sealProfileSecrets,
  unsealProfileSecrets,
  shouldPruneArtworkRecord
} from '../www/js/core/db.js';
import {
  COMPETITIONS,
  DEFAULT_COMPETITION_IDS,
  FEATURED_CLUBS,
  buildEspnDateRange
} from '../www/js/services/sports-artwork.js';
import {
  findProgramAtTime,
  matchChannelsForFixture,
  groupMatchesByCompetition
} from '../www/js/services/sports-matcher.js';
import {
  MAIN_FORMATIONS,
  generateDynamicFormation,
  detectInvertX,
  getPlayerCoords
} from '../www/js/services/formations.js';
import {
  OFFICIAL_YT_CHANNELS,
  isAllowedVideoEmbedUrl,
  isNoisyVideoTitle
} from '../www/js/services/match-videos.js';
import { parseStreamMeta } from '../www/js/services/cinema-service.js';
import { QUICK_SEARCH_CHIPS } from '../www/js/ui/search-tab.js';
import { hardenAndroidCsp, runPatch } from '../scripts/patch-android.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Identificadores e sincronizacao de versao entre package.json, utils.js, ota-config.js e workflow', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const cap = JSON.parse(fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8'));
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/build-apk.yml'), 'utf8');

  assert.equal(APP_NAME, 'VORTA TV');
  assert.equal(APP_ID, 'com.vortatv.app');
  assert.equal(APP_SLUG, 'vorta-tv');
  assert.equal(pkg.name, APP_SLUG);
  assert.equal(cap.appId, APP_ID);
  assert.equal(cap.appName, APP_NAME);
  assert.equal(cap.plugins.CapacitorHttp.enabled, false);
  assert.equal(pkg.version, APP_VERSION);
  assert.equal(OTA_CURRENT_VERSION, APP_VERSION);
  assert.match(wf, new RegExp(`APP_VERSION:\\s*"${APP_VERSION.replace(/\./g, '\\.')}"`));
  assert.equal(typeof runPatch, 'function');
});

test('IndexedDB schema v3 e protecao de TTL no pruneLegacyArtworkCache', () => {
  assert.equal(DB_NAME, 'app_db');
  assert.equal(DB_VERSION, 3);
  assert.equal(DB_STORES.length, 7);
  assert.equal(SECRET_FIELDS.length, 7);

  const now = Date.now();
  assert.equal(shouldPruneArtworkRecord({ key: 'stadium:sporting', expiresAt: now + 10000 }, now), false);
  assert.equal(shouldPruneArtworkRecord({ key: 'stadium:sporting', expiresAt: now - 1000 }, now), true);
  assert.equal(shouldPruneArtworkRecord({ key: 'roster:benfica', savedAt: now - 999999999 }, now), false);
  assert.equal(shouldPruneArtworkRecord({ key: 'legacy:old', savedAt: now - 10 * 24 * 3600 * 1000 }, now), true);
});

test('AndroidKeyStore bridge cifra segredos e bloqueia fallback plaintext em erro', async () => {
  const vault = new Map();
  const okBridge = {
    async setSecret(k, v) { vault.set(k, v); return { stored: true }; },
    async getSecret(k) { return { value: vault.get(k) || '', found: vault.has(k), failed: false }; }
  };

  const sample = {
    id: 'p1',
    password: 'secret-pass',
    tmdbToken: 'tok123',
    rdAddons: ['https://addon.example'],
    network: { wgConfig: '[Interface]', proxyPass: 'pxpass' }
  };
  const sealed = await sealProfileSecrets(sample, okBridge);
  assert.notEqual(sealed.password, 'secret-pass');
  assert.notEqual(sealed.network.proxyPass, 'pxpass');

  const unsealed = await unsealProfileSecrets(sealed, okBridge);
  assert.equal(unsealed.password, 'secret-pass');
  assert.deepEqual(unsealed.rdAddons, ['https://addon.example']);

  const failBridge = { async setSecret() { return { stored: false }; } };
  await assert.rejects(() => sealProfileSecrets(sample, failBridge));
});

test('OTA semver e allowlist GitHub Releases para joaocarlinhosfm/VORTA-TV', () => {
  assert.equal(OTA_REPO, 'joaocarlinhosfm/VORTA-TV');
  assert.ok(OTA_ALLOWED_HOSTS.includes('github.com'));
  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '2.0.0'), -1);
  assert.equal(isAllowedOtaUrl('https://github.com/joaocarlinhosfm/VORTA-TV/releases/download/latest/vorta-tv-v1.0.0.apk'), true);
  assert.equal(isAllowedOtaUrl('https://evil.example.com/vorta.apk'), false);
  assert.equal(isAllowedOtaUrl('http://github.com/joaocarlinhosfm/VORTA-TV/releases/download/latest/a.apk'), false);
});

test('Catalogo desportivo: 21 competicoes (11 ativas), 41 clubes e janela ESPN', () => {
  assert.equal(COMPETITIONS.length, 21);
  assert.equal(DEFAULT_COMPETITION_IDS.length, 11);
  assert.equal(FEATURED_CLUBS.length, 41);
  assert.equal(QUICK_SEARCH_CHIPS.length, 11);
  assert.match(buildEspnDateRange(new Date('2026-12-19T12:00:00Z')), /^\d{8}-\d{8}$/);
});

test('Matching EPG binario, direitos PT e agrupamento Dia -> Competicao', () => {
  const ts = Date.parse('2026-12-19T20:30:00Z');
  const progs = [
    { title: 'Jornal', start: ts - 7200000, stop: ts - 3600000 },
    { title: 'Sporting CP vs FC Porto', start: ts - 300000, stop: ts + 7200000 }
  ];
  assert.equal(findProgramAtTime(progs, ts)?.title, 'Sporting CP vs FC Porto');

  const channels = [
    { id: 'c1', name: 'Sport TV 1 FHD', epgId: 'sptv1' },
    { id: 'c2', name: 'BTV HD', epgId: 'btv' }
  ];
  const epgMap = new Map([['sptv1', progs]]);
  const match = {
    id: 'm1',
    competitionId: 'liga_portugal',
    competitionName: 'Liga Portugal',
    timestamp: ts,
    home: { name: 'Sporting CP', shortName: 'Sporting' },
    away: { name: 'FC Porto', shortName: 'Porto' }
  };
  const matched = matchChannelsForFixture(match, channels, epgMap);
  assert.equal(matched[0].id, 'c1');

  const benficaHome = {
    ...match,
    id: 'm2',
    home: { name: 'SL Benfica', shortName: 'Benfica' },
    away: { name: 'SC Braga', shortName: 'Braga' }
  };
  const btvMatch = matchChannelsForFixture(benficaHome, channels, new Map());
  assert.equal(btvMatch[0].id, 'c2');

  const grouped = groupMatchesByCompetition([match, benficaHome]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].competitions.length, 1);
  assert.equal(grouped[0].competitions[0].matches.length, 2);
});

test('Formacoes taticas: 10 principais, dinamica, invertX e getPlayerCoords', () => {
  assert.equal(Object.keys(MAIN_FORMATIONS).length, 10);
  const dyn = generateDynamicFormation('4-2-2-2');
  assert.equal(dyn.length, 11);
  assert.equal(detectInvertX([{ positionAbbr: 'LB', formationPlace: 2 }]), true);
  assert.equal(detectInvertX([{ positionAbbr: 'RB', formationPlace: 2 }]), false);

  const gkHome = getPlayerCoords('4-3-3', 1, { mode: 'full', side: 'home' });
  const gkAway = getPlayerCoords('4-3-3', 1, { mode: 'full', side: 'away' });
  assert.ok(gkHome.x < 20 && gkAway.x > 80);
});

test('Videos oficiais: 12 canais YT RSS, filtro anti-ruido e allowlist HTTPS de embeds', () => {
  assert.equal(OFFICIAL_YT_CHANNELS.length, 12);
  assert.equal(isNoisyVideoTitle('Conferência de imprensa do treinador'), true);
  assert.equal(isNoisyVideoTitle('Golo anulado por fora de jogo'), true);
  assert.equal(isNoisyVideoTitle('Sporting vs Porto 2-0 Resumo Oficial'), false);
  assert.equal(isAllowedVideoEmbedUrl('https://www.youtube-nocookie.com/embed/abc123'), true);
  assert.equal(isAllowedVideoEmbedUrl('https://www.scorebat.com/embed/g/123'), true);
  assert.equal(isAllowedVideoEmbedUrl('https://malicious.site/embed/123'), false);
});

test('Parser de metadados Real-Debrid (RD+) e utilitarios', () => {
  const meta = parseStreamMeta({ name: '[RD+] Torrentio 4K', title: 'Movie.2026.2160p.DV.Atmos.PT.mkv\n14.2 GB', url: 'https://rd.example/m.mkv' });
  assert.equal(meta.cached, true);
  assert.equal(meta.quality, '4K');
  assert.equal(meta.hasPt, true);
  assert.equal(meta.size, '14.2 GB');
  assert.equal(isAdultCategory('Canais XXX Adultos'), true);
  assert.equal(isAdultCategory('Desporto PT'), false);
  assert.equal(isValidHttpUrl('https://vorta.tv'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(escapeHtml('<script>'), '&lt;script&gt;');
  assert.equal(normalizeText('Taça de São João'), 'taca de sao joao');
});

test('Auditoria de seguranca CSP, HTML5 valido, escala CSS 4-pt e 21 @PluginMethod nativos', () => {
  const html = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
  assert.match(html, /script-src 'self' https:\/\/cdn\.jsdelivr\.net/);
  const hardened = hardenAndroidCsp(html);
  assert.doesNotMatch(hardened, /cdn\.jsdelivr\.net/);
  assert.match(hardened, /script-src 'self';/);

  // Zero inline onclick/onerror handlers
  assert.doesNotMatch(html, /\son(click|error)=/i);

  // Zero block elements inside <button> across index.html and all UI JS files
  const filesToCheck = [path.join(ROOT, 'www/index.html')];
  for (const f of fs.readdirSync(path.join(ROOT, 'www/js/ui'))) {
    if (f.endsWith('.js')) filesToCheck.push(path.join(ROOT, 'www/js/ui', f));
  }
  const btnRe = /<button\b[^>]*>([\s\S]*?)<\/button>/gi;
  for (const fp of filesToCheck) {
    const content = fs.readFileSync(fp, 'utf8');
    let m;
    while ((m = btnRe.exec(content)) !== null) {
      assert.doesNotMatch(m[1], /<(div|p|section|article|button)\b/i, `Elemento de bloco dentro de <button> em ${fp}`);
    }
  }

  // Strict 4-pt spacing scale across all CSS files
  const allowed = new Set([0, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128]);
  const cssDir = path.join(ROOT, 'www/css');
  for (const f of fs.readdirSync(cssDir)) {
    if (!f.endsWith('.css')) continue;
    const css = fs.readFileSync(path.join(cssDir, f), 'utf8');
    assert.doesNotMatch(css, /backdrop-filter\s*:/i, `backdrop-filter proibido em ${f}`);
    assert.doesNotMatch(css, /transition\s*:[^;]*\b(all|width)\b/i, `transition: all/width proibido em ${f}`);
    const declRe = /\b(padding|margin|gap)(?:-(?:top|right|bottom|left))?\s*:\s*([^;]+);/gi;
    let dm;
    while ((dm = declRe.exec(css)) !== null) {
      const val = dm[2];
      const pxMatches = val.match(/-?\d+(?:\.\d+)?px/g) || [];
      for (const px of pxMatches) {
        const num = Math.abs(parseFloat(px));
        assert.ok(allowed.has(num), `Espacamento fora da escala 4-pt (${dm[1]}: ${px}) em ${f}`);
      }
    }
  }

  // NativePlayerPlugin must expose all 21 @PluginMethod methods
  const pluginJava = fs.readFileSync(path.join(ROOT, 'scripts/native-templates/java/com/vortatv/app/NativePlayerPlugin.java'), 'utf8');
  const pluginMethods = pluginJava.match(/@PluginMethod/g) || [];
  assert.equal(pluginMethods.length, 21);
});

test('Ativos visuais de marca, icones Android Mobile/TV, banner Leanback e splash presentes e validos', () => {
  const requiredAssets = [
    'www/manifest.webmanifest',
    'www/assets/vorta-logo.svg',
    'www/assets/vorta-wordmark.svg',
    'www/assets/favicon.svg',
    'www/assets/favicon-32.png',
    'www/assets/apple-touch-icon.png',
    'www/assets/icon-192.png',
    'www/assets/icon-512.png',
    'www/assets/icon-1024.png',
    'www/assets/tv-stadium-bg.webp',
    'www/assets/cinema-placeholder.webp',
    'www/assets/channel-placeholder.svg',
    'www/assets/club-placeholder.svg',
    'scripts/native-templates/res/mipmap-anydpi-v26/ic_launcher.xml',
    'scripts/native-templates/res/mipmap-anydpi-v26/ic_launcher_round.xml',
    'scripts/native-templates/res/drawable/ic_launcher_background.xml',
    'scripts/native-templates/res/drawable/ic_launcher_foreground.xml',
    'scripts/native-templates/res/drawable/tv_banner.png',
    'scripts/native-templates/res/drawable-xhdpi/tv_banner.png',
    'scripts/native-templates/res/drawable-xxhdpi/tv_banner.png',
    'scripts/native-templates/res/drawable/splash.png',
    'scripts/native-templates/res/drawable-land-xxhdpi/splash.png',
    'scripts/native-templates/res/drawable-port-xxhdpi/splash.png',
    'scripts/native-templates/res/mipmap-mdpi/ic_launcher.png',
    'scripts/native-templates/res/mipmap-hdpi/ic_launcher.png',
    'scripts/native-templates/res/mipmap-xhdpi/ic_launcher.png',
    'scripts/native-templates/res/mipmap-xxhdpi/ic_launcher.png',
    'scripts/native-templates/res/mipmap-xxxhdpi/ic_launcher.png'
  ];

  for (const rel of requiredAssets) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Asset em falta: ${rel}`);
    const buf = fs.readFileSync(abs);
    assert.ok(buf.length > 80, `Asset vazio: ${rel}`);
    if (rel.endsWith('.png')) {
      assert.equal(buf.subarray(0, 4).toString('hex'), '89504e47', `Assinatura PNG invalida em ${rel}`);
    } else if (rel.endsWith('.webp')) {
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Assinatura WebP invalida em ${rel}`);
    }
  }

  const patchScript = fs.readFileSync(path.join(ROOT, 'scripts/patch-android.js'), 'utf8');
  assert.match(patchScript, /android:banner="@drawable\/tv_banner"/);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, APP_NAME);
});

test('Workflow CI moderno (Node 24 actions, SDK 34 sem tools legado, sem lockfile obrigatorio) e patch-android seguro', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/build-apk.yml'), 'utf8');
  assert.doesNotMatch(wf, /cache:\s*['"]npm['"]/);
  assert.doesNotMatch(wf, /setup-android@v3/);
  assert.match(wf, /package-manager-cache:\s*false/);
  assert.match(wf, /actions\/checkout@v6/);
  assert.match(wf, /actions\/setup-node@v6/);
  assert.match(wf, /actions\/setup-java@v5/);
  assert.match(wf, /actions\/upload-artifact@v6/);
  assert.match(wf, /platforms;android-34/);
  assert.match(wf, /build-tools;34\.0\.0/);
  const pa = fs.readFileSync(path.join(ROOT, 'scripts/patch-android.js'), 'utf8');
  assert.match(pa, /variables\.gradle/);
  assert.match(pa, /!xml\.includes\('androidx\.core\.content\.FileProvider'\)/);
});
