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

function showAudioDialog(title, properties) {
  return dialog.showOpenDialog(mainWindow, {
    title,
    filters: [
      { name: 'Audio Files', extensions: ['wav', 'mp3', 'ogg', 'flac', 'aac', 'm4a', 'wma', 'aiff', 'opus'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties,
  });
}

// IPC: Pick one audio file (prepending)
ipcMain.handle('select-audio-file', async () => {
  const result = await showAudioDialog('Select Audio File', ['openFile']);
  return result.canceled ? null : result.filePaths[0];
});

// IPC: Pick one or more audio files (converting)
ipcMain.handle('select-audio-files', async () => {
  const result = await showAudioDialog('Select Audio Files', ['openFile', 'multiSelections']);
  return result.canceled ? null : result.filePaths;
});

// IPC: Pick the folder a batch conversion saves into
ipcMain.handle('select-output-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose where to save the converted files',
    buttonLabel: 'Save Here',
    properties: ['openDirectory', 'createDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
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

// Batch output name: "<input>_ulaw.wav", numbered if taken. Picking a folder gives
// no overwrite prompt, so existing files must never be replaced.
function batchOutputPath(inputPath, outputDir) {
  const base = `${path.parse(inputPath).name}_ulaw`;
  let candidate = path.join(outputDir, `${base}.wav`);
  for (let n = 2; fs.existsSync(candidate); n++) {
    candidate = path.join(outputDir, `${base} (${n}).wav`);
  }
  return candidate;
}

// ffmpeg truncates the output before it finishes reading, so writing onto an
// input (including via a link or different letter case) would destroy it.
function assertNotAnInput(outputPath, inputPaths) {
  if (!fs.existsSync(outputPath)) return;
  const out = fs.statSync(outputPath, { bigint: true });
  for (const inputPath of inputPaths) {
    const input = fs.statSync(inputPath, { bigint: true });
    if (input.dev === out.dev && input.ino === out.ino) {
      throw new Error('The output would overwrite a source file. Please choose a different name.');
    }
  }
}

// Runs a command, sending progress on `channel`. The outcome is reported only
// through the returned promise, so the renderer has one place to finish a job.
function runFfmpeg(command, sender, channel, failureMessage) {
  const send = (data) => {
    // The window may have been closed while ffmpeg was running
    if (!sender.isDestroyed()) sender.send(channel, data);
  };

  return new Promise((resolve, reject) => {
    command
      .on('start', () => send({ stage: 'started' })) // H2: Don't leak FFmpeg command to renderer
      .on('progress', (progress) => send({ stage: 'progress', percent: progress.percent || 0 }))
      .on('end', () => resolve())
      .on('error', (err) => {
        // L1: Don't leak raw FFmpeg errors to renderer
        console.error('FFmpeg error:', err.message);
        reject(new Error(failureMessage));
      })
      .run();
  });
}

// Registers a job handler that always resolves to { success, message? }.
// (Rejections reach the renderer wrapped in "Error invoking remote method ...".)
function handleJob(channel, job) {
  ipcMain.handle(channel, async (event, params) => {
    try {
      await job(event.sender, params);
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message };
    }
  });
}

// IPC: Process audio files (C1: validated)
handleJob('process-audio', (sender, { file1, file2, outputPath }) => {
  const safeFile1 = validateInputPath(file1);
  const safeFile2 = validateInputPath(file2);
  const safeOutput = validateOutputPath(outputPath);
  assertNotAnInput(safeOutput, [safeFile1, safeFile2]);

  const command = ffmpeg()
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
    .output(safeOutput);

  return runFfmpeg(command, sender, 'processing-status', 'Audio processing failed. Please check your input files.');
});

// IPC: Convert one file to u-law WAV (C2: validated). Takes either an exact
// outputPath, or an outputDir to name the file automatically (batches).
handleJob('convert-to-ulaw', (sender, { inputPath, outputPath, outputDir }) => {
  const safeInput = validateInputPath(inputPath);
  const safeOutput = validateOutputPath(outputDir ? batchOutputPath(safeInput, outputDir) : outputPath);
  assertNotAnInput(safeOutput, [safeInput]);

  const command = ffmpeg()
    .input(safeInput)
    .outputOptions([
      '-acodec', 'pcm_mulaw',
      '-ar', '8000',
      '-ac', '1',
    ])
    .output(safeOutput);

  return runFfmpeg(command, sender, 'convert-status', 'Conversion failed. Please check your input file.');
});
