import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const APP_DIR = path.join(ANDROID_DIR, 'app');
const MAIN_DIR = path.join(APP_DIR, 'src/main');
const TEMPLATES_DIR = path.join(__dirname, 'native-templates');

export function hardenAndroidCsp(html) {
  return String(html).replace(
    /script-src\s+'self'\s+https:\/\/cdn\.jsdelivr\.net/g,
    "script-src 'self'"
  );
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function patchVariablesGradle() {
  const file = path.join(ANDROID_DIR, 'variables.gradle');
  if (!fs.existsSync(file)) return;
  let content = fs.readFileSync(file, 'utf8');
  content = content.replace(/minSdkVersion\s*=\s*\d+/g, 'minSdkVersion = 24');
  fs.writeFileSync(file, content, 'utf8');
}

function patchRootBuildGradle() {
  const file = path.join(ANDROID_DIR, 'build.gradle');
  if (!fs.existsSync(file)) return;
  let content = fs.readFileSync(file, 'utf8');
  const mirror = 'maven { url "https://maven-central.storage-download.googleapis.com/maven2" }';
  if (!content.includes('maven-central.storage-download.googleapis.com')) {
    content = content.replace(/mavenCentral\(\)/g, `${mirror}\n        mavenCentral()`);
    fs.writeFileSync(file, content, 'utf8');
  }
}

function patchAppBuildGradle(pkgVersion) {
  const file = path.join(APP_DIR, 'build.gradle');
  if (!fs.existsSync(file)) return;
  let content = fs.readFileSync(file, 'utf8');
  const parts = pkgVersion.split('.').map((n) => parseInt(n, 10) || 0);
  const versionCode = (parts[0] || 1) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);

  content = content.replace(/minSdkVersion\s+\d+/g, 'minSdkVersion 24');
  content = content.replace(/versionCode\s+\d+/g, `versionCode ${versionCode}`);
  content = content.replace(/versionName\s+"[^"]+"/g, `versionName "${pkgVersion}"`);

  if (!content.includes('coreLibraryDesugaringEnabled true')) {
    content = content.replace(
      /android\s*\{/,
      `android {
    compileOptions {
        coreLibraryDesugaringEnabled true
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
    signingConfigs {
        release {
            def ksFile = file("vorta-release.keystore")
            if (ksFile.exists()) {
                storeFile ksFile
                storePassword System.getenv("VORTA_KEYSTORE_PASSWORD") ?: ""
                keyAlias System.getenv("VORTA_KEY_ALIAS") ?: ""
                keyPassword System.getenv("VORTA_KEY_PASSWORD") ?: ""
            }
        }
    }`
    );
  }

  if (!content.includes('signingConfig signingConfigs.release')) {
    content = content.replace(/buildTypes\s*\{[\s\S]*?release\s*\{/, (m) => `${m}
            if (file("vorta-release.keystore").exists()) {
                signingConfig signingConfigs.release
            }`);
  }

  const vortaDeps = `
    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.0.4'
    implementation 'androidx.media3:media3-exoplayer:1.3.1'
    implementation 'androidx.media3:media3-exoplayer-hls:1.3.1'
    implementation 'androidx.media3:media3-exoplayer-dash:1.3.1'
    implementation 'androidx.media3:media3-ui:1.3.1'
    implementation 'androidx.media3:media3-datasource-okhttp:1.3.1'
    implementation 'org.jellyfin.media3:media3-ffmpeg-decoder:1.3.1+2'
    implementation 'com.squareup.okhttp3:okhttp:4.12.0'
    implementation 'com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0'
    implementation 'com.wireguard.android:tunnel:1.0.20260102'
    implementation 'androidx.recyclerview:recyclerview:1.3.2'
`;
  if (!content.includes('media3-ffmpeg-decoder')) {
    content = content.replace(/dependencies\s*\{/, `dependencies {\n${vortaDeps}`);
  }
  fs.writeFileSync(file, content, 'utf8');
}

function patchAndroidManifest() {
  const file = path.join(MAIN_DIR, 'AndroidManifest.xml');
  if (!fs.existsSync(file)) return;
  let xml = fs.readFileSync(file, 'utf8');

  if (!xml.includes('android:allowBackup="false"')) {
    xml = xml.replace(/android:allowBackup="true"/g, 'android:allowBackup="false"');
    if (!xml.includes('android:allowBackup=')) xml = xml.replace('<application', '<application android:allowBackup="false"');
  }
  if (!xml.includes('android:fullBackupContent="false"')) {
    xml = xml.replace('<application', '<application android:fullBackupContent="false"');
  }
  if (!xml.includes('android:usesCleartextTraffic=')) {
    xml = xml.replace('<application', '<application android:usesCleartextTraffic="true"');
  }
  if (!xml.includes('android:banner=')) {
    xml = xml.replace('<application', '<application android:banner="@drawable/tv_banner"');
  }
  if (!xml.includes('android:icon="@mipmap/ic_launcher"')) {
    xml = xml.replace(/android:icon="[^"]*"/g, 'android:icon="@mipmap/ic_launcher"');
  }
  if (!xml.includes('android:roundIcon="@mipmap/ic_launcher_round"')) {
    xml = xml.replace(/android:roundIcon="[^"]*"/g, 'android:roundIcon="@mipmap/ic_launcher_round"');
  }

  const extraPerms = `
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-feature android:name="android.software.leanback" android:required="false" />
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
`;
  if (!xml.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    xml = xml.replace('<application', `${extraPerms}\n    <application`);
  }
  if (!xml.includes('LEANBACK_LAUNCHER')) {
    xml = xml.replace(
      '<category android:name="android.intent.category.LAUNCHER" />',
      '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />'
    );
  }

  const playerActivity = `
        <activity
            android:name="com.vortatv.app.ExoPlayerActivity"
            android:configChanges="screenSize|smallestScreenSize|screenLayout|orientation|keyboardHidden"
            android:exported="false"
            android:launchMode="singleTop"
            android:resizeableActivity="true"
            android:supportsPictureInPicture="true"
            android:theme="@style/Theme.AppCompat.NoActionBar" />
`;
  if (!xml.includes('com.vortatv.app.ExoPlayerActivity')) {
    xml = xml.replace('</application>', `${playerActivity}\n    </application>`);
  }

  const fileProvider = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
`;
  if (!xml.includes('androidx.core.content.FileProvider')) {
    xml = xml.replace('</application>', `${fileProvider}\n    </application>`);
  }
  fs.writeFileSync(file, xml, 'utf8');
}

function cleanDefaultCapacitorIcons() {
  const stalePaths = [
    path.join(MAIN_DIR, 'res/drawable-v24/ic_launcher_foreground.xml'),
    path.join(MAIN_DIR, 'res/values/ic_launcher_background.xml')
  ];
  for (const p of stalePaths) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

function patchBundledWebCsp() {
  const indexHtml = path.join(MAIN_DIR, 'assets/public/index.html');
  if (!fs.existsSync(indexHtml)) return;
  fs.writeFileSync(indexHtml, hardenAndroidCsp(fs.readFileSync(indexHtml, 'utf8')), 'utf8');
}

export function runPatch() {
  if (!fs.existsSync(ANDROID_DIR)) {
    console.warn('[patch-android] Pasta android/ nao encontrada. Execute npx cap add android primeiro.');
    return;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  patchVariablesGradle();
  patchRootBuildGradle();
  patchAppBuildGradle(pkg.version || '1.0.0');
  patchAndroidManifest();
  cleanDefaultCapacitorIcons();
  copyRecursive(path.join(TEMPLATES_DIR, 'java'), path.join(MAIN_DIR, 'java'));
  copyRecursive(path.join(TEMPLATES_DIR, 'res'), path.join(MAIN_DIR, 'res'));
  patchBundledWebCsp();
  console.log(`[patch-android] VORTA TV v${pkg.version} patched com sucesso.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPatch();
}
