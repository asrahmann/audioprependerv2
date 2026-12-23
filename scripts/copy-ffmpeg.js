const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// The module exports the binary's path (require.resolve would give its index.js)
const src = require('ffmpeg-static');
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

// Fail the build if what we copied isn't a working ffmpeg
execFileSync(dest, ['-version'], { stdio: 'ignore' });

console.log(`Copied ffmpeg to ${dest}`);
