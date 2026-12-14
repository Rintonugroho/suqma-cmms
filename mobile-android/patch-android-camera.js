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
