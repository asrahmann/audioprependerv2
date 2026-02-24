const fs = require('fs');
const path = require('path');

const src = require.resolve('ffmpeg-static');
const platform = process.platform;

let destDir;
if (platform === 'darwin') {
  destDir = path.join(__dirname, '..', 'bin', 'mac');
} else if (platform === 'win32') {
  destDir = path.join(__dirname, '..', 'bin', 'win');
} else {
  console.error(`Unsupported platform: ${platform}`);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });

const binaryName = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const dest = path.join(destDir, binaryName);

fs.copyFileSync(src, dest);
fs.chmodSync(dest, 0o755);

console.log(`Copied ffmpeg to ${dest}`);
