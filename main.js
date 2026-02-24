const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const ffmpeg = require('fluent-ffmpeg');

// Resolve the correct ffmpeg binary for the current platform
function getFfmpegPath() {
  if (app.isPackaged) {
    // In packaged app, use the platform-specific binary from extraResources
    const binaryName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    return path.join(process.resourcesPath, 'bin', binaryName);
  }
  // In development, use ffmpeg-static
  return require('ffmpeg-static');
}

ffmpeg.setFfmpegPath(getFfmpegPath());

let mainWindow;

// --- Input validation (C1, C2, M3) ---
const ALLOWED_AUDIO_EXTS = ['.wav', '.mp3', '.ogg', '.flac', '.aac', '.m4a', '.wma', '.aiff', '.opus'];

function validateInputPath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    throw new Error('Invalid file path');
  }
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error('File does not exist');
  }
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_AUDIO_EXTS.includes(ext)) {
    throw new Error('Unsupported audio file type');
  }
  return resolved;
}

function validateOutputPath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    throw new Error('Invalid output path');
  }
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (ext !== '.wav') {
    throw new Error('Output must be a .wav file');
  }
  // Ensure the parent directory exists
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    throw new Error('Output directory does not exist');
  }
  return resolved;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 700,
    height: 850,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,        // H1: Enable OS-level sandbox
      webSecurity: true,    // M2: Explicitly enforce same-origin
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // M5: Prevent navigation to external URLs
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  // M5: Prevent opening new windows
  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC: Open file dialog for selecting audio files
ipcMain.handle('select-audio-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Audio File',
    filters: [
      { name: 'Audio Files', extensions: ['wav', 'mp3', 'ogg', 'flac', 'aac', 'm4a', 'wma', 'aiff', 'opus'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled) return null;
  return result.filePaths[0];
});

// IPC: Open save dialog for output file (H4: sanitize defaultName)
ipcMain.handle('select-output-file', async (event, defaultName) => {
  const safeName = defaultName ? path.basename(String(defaultName)) : 'merged_output.wav';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Audio',
    defaultPath: safeName,
    filters: [
      { name: 'WAV File', extensions: ['wav'] },
    ],
  });

  if (result.canceled) return null;
  return result.filePath;
});

// IPC: Process audio files (C1: validated)
ipcMain.handle('process-audio', async (event, { file1, file2, outputPath }) => {
  const safeFile1 = validateInputPath(file1);
  const safeFile2 = validateInputPath(file2);
  const safeOutput = validateOutputPath(outputPath);

  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(safeFile1)
      .input(safeFile2)
      .complexFilter([
        '[0:a]aformat=sample_fmts=s16:sample_rates=8000:channel_layouts=mono[a1]',
        'anullsrc=r=8000:cl=mono[silence]',
        '[silence]atrim=duration=1[s]',
        '[1:a]aformat=sample_fmts=s16:sample_rates=8000:channel_layouts=mono[a2]',
        '[a1][s][a2]concat=n=3:v=0:a=1[out]',
      ])
      .outputOptions([
        '-map', '[out]',
        '-acodec', 'pcm_mulaw',
        '-ar', '8000',
        '-ac', '1',
      ])
      .output(safeOutput)
      .on('start', () => {
        // H2: Don't leak FFmpeg command to renderer
        mainWindow.webContents.send('processing-status', { stage: 'started' });
      })
      .on('progress', (progress) => {
        mainWindow.webContents.send('processing-status', { stage: 'progress', percent: progress.percent || 0 });
      })
      .on('end', () => {
        mainWindow.webContents.send('processing-status', { stage: 'done' });
        resolve({ success: true });
      })
      .on('error', (err) => {
        // L1: Don't leak raw FFmpeg errors to renderer
        console.error('FFmpeg merge error:', err.message);
        mainWindow.webContents.send('processing-status', { stage: 'error', message: 'Audio processing failed. Please check your input files.' });
        reject(new Error('Audio processing failed'));
      })
      .run();
  });
});

// IPC: Convert single file to u-law WAV (C2: validated)
ipcMain.handle('convert-to-ulaw', async (event, { inputPath, outputPath }) => {
  const safeInput = validateInputPath(inputPath);
  const safeOutput = validateOutputPath(outputPath);

  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(safeInput)
      .outputOptions([
        '-acodec', 'pcm_mulaw',
        '-ar', '8000',
        '-ac', '1',
      ])
      .output(safeOutput)
      .on('start', () => {
        mainWindow.webContents.send('convert-status', { stage: 'started' });
      })
      .on('progress', (progress) => {
        mainWindow.webContents.send('convert-status', { stage: 'progress', percent: progress.percent || 0 });
      })
      .on('end', () => {
        mainWindow.webContents.send('convert-status', { stage: 'done' });
        resolve({ success: true });
      })
      .on('error', (err) => {
        // L1: Don't leak raw FFmpeg errors to renderer
        console.error('FFmpeg convert error:', err.message);
        mainWindow.webContents.send('convert-status', { stage: 'error', message: 'Conversion failed. Please check your input file.' });
        reject(new Error('Conversion failed'));
      })
      .run();
  });
});
