const fs = require('fs');
const path = require('path');

// 1. Patch AndroidManifest.xml
const manifestPath = path.join('mobile-android', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  throw new Error(`AndroidManifest.xml tidak ditemukan di ${manifestPath}`);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');
const additions = [];

if (!manifest.includes('android.hardware.camera"')) {
  additions.push('    <uses-feature android:name="android.hardware.camera" android:required="false" />');
}
if (!manifest.includes('android.hardware.camera.autofocus')) {
  additions.push('    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />');
}
if (!manifest.includes('android.permission.CAMERA')) {
  additions.push('    <uses-permission android:name="android.permission.CAMERA" />');
}

if (additions.length > 0) {
  if (!manifest.includes('<application')) {
    throw new Error('Tag <application tidak ditemukan di AndroidManifest.xml');
  }
  manifest = manifest.replace('<application', `${additions.join('\n')}\n\n    <application`);
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}
console.log('PATCHED MANIFEST OK:', manifestPath);

// 2. Cari MainActivity.java
const javaRoot = path.join('mobile-android', 'android', 'app', 'src', 'main', 'java');
function findMainActivity(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const hit = findMainActivity(full);
      if (hit) return hit;
    } else if (ent.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(javaRoot);
if (!mainActivityPath) {
  throw new Error(`MainActivity.java tidak ditemukan di bawah ${javaRoot}`);
}

let javaSrc = fs.readFileSync(mainActivityPath, 'utf8');

if (!javaSrc.includes('setupWebViewCameraPermissions')) {
  const neededImports = [
    'import android.Manifest;',
    'import android.content.pm.PackageManager;',
    'import android.os.Bundle;',
    'import android.webkit.PermissionRequest;',
    'import androidx.core.content.ContextCompat;',
    'import com.getcapacitor.Bridge;',
    'import com.getcapacitor.BridgeWebChromeClient;',
  ];

  const missingImports = neededImports.filter((imp) => !javaSrc.includes(imp));
  if (missingImports.length > 0) {
    javaSrc = javaSrc.replace(
      /(package\s+[^;]+;\s*)/,
      `$1\n${missingImports.join('\n')}\n`
    );
  }

  const helperMethod = `
    private void setupWebViewCameraPermissions() {
        final Bridge capBridge = getBridge();
        if (capBridge == null || capBridge.getWebView() == null) {
            return;
        }
        capBridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        capBridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(capBridge) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (request == null) {
                    return;
                }
                boolean wantsVideo = false;
                for (String res : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                        wantsVideo = true;
                        break;
                    }
                }
                if (wantsVideo
                        && request.getResources().length == 1
                        && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                == PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> request.grant(new String[]{ PermissionRequest.RESOURCE_VIDEO_CAPTURE }));
                    return;
                }
                super.onPermissionRequest(request);
            }
        });
    }
`;

  const emptyClassRe = /public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{\s*\}/;
  if (emptyClassRe.test(javaSrc)) {
    javaSrc = javaSrc.replace(
      emptyClassRe,
      `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupWebViewCameraPermissions();
    }
${helperMethod}}`
    );
  } else if (/super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/.test(javaSrc)) {
    javaSrc = javaSrc.replace(
      /super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/,
      'super.onCreate(savedInstanceState);\n        setupWebViewCameraPermissions();'
    );
    const lastBrace = javaSrc.lastIndexOf('}');
    javaSrc = javaSrc.slice(0, lastBrace) + helperMethod + javaSrc.slice(lastBrace);
  } else {
    const lastBrace = javaSrc.lastIndexOf('}');
    javaSrc =
      javaSrc.slice(0, lastBrace) +
      `
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupWebViewCameraPermissions();
    }
${helperMethod}` +
      javaSrc.slice(lastBrace);
  }

  fs.writeFileSync(mainActivityPath, javaSrc, 'utf8');
}
console.log('PATCHED MAINACTIVITY OK:', mainActivityPath);
