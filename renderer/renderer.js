const state = {
  file1: null,
  file2: null,
  processing: false,
  convertFiles: [],
  converting: false,
  dialogOpen: false,
};

// Only one file dialog at a time; returns null if one is already open.
async function openDialog(show) {
  if (state.dialogOpen) return null;
  state.dialogOpen = true;
  try {
    return await show();
  } finally {
    state.dialogOpen = false;
  }
}

const zone1 = document.getElementById('zone1');
const zone2 = document.getElementById('zone2');
const zone1Content = document.getElementById('zone1-content');
const zone2Content = document.getElementById('zone2-content');
const browse1 = document.getElementById('browse1');
const browse2 = document.getElementById('browse2');
const mergeBtn = document.getElementById('merge-btn');
const progressSection = document.getElementById('progress-section');
const progressBar = document.getElementById('progress-bar');
const progressText = document.getElementById('progress-text');
const messageEl = document.getElementById('message');

const ALLOWED_EXTENSIONS = ['wav', 'mp3', 'ogg', 'flac', 'aac', 'm4a', 'wma', 'aiff', 'opus'];

function getFileName(filePath) {
  return filePath.split(/[/\\]/).pop();
}

function isAllowedAudioFile(filePath) {
  const ext = filePath.split('.').pop().toLowerCase();
  return ALLOWED_EXTENSIONS.includes(ext);
}

function createPlaceholder(slot) {
  const div = document.createElement('div');
  div.className = 'zone-placeholder';

  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.textContent = '\u{1F4C4}';

  const span = document.createElement('span');
  span.textContent = 'Drag & drop or ';

  const btn = document.createElement('button');
  btn.className = 'browse-btn';
  btn.id = `browse${slot}`;
  btn.textContent = 'browse';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    selectFile(slot);
  });

  span.appendChild(btn);
  div.appendChild(icon);
  div.appendChild(span);
  return div;
}

function createFileInfo(slot, filePath) {
  const div = document.createElement('div');
  div.className = 'file-info';

  const nameSpan = document.createElement('span');
  nameSpan.className = 'file-name';
  nameSpan.title = filePath;
  nameSpan.textContent = getFileName(filePath);

  const removeBtn = document.createElement('button');
  removeBtn.className = 'remove-btn';
  removeBtn.title = 'Remove';
  removeBtn.textContent = '\u00D7';
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setFile(slot, null);
  });

  div.appendChild(nameSpan);
  div.appendChild(removeBtn);
  return div;
}

function updateZone(slot, filePath) {
  const content = slot === 1 ? zone1Content : zone2Content;
  const zone = slot === 1 ? zone1 : zone2;

  // Clear existing content safely
  while (content.firstChild) {
    content.removeChild(content.firstChild);
  }

  if (filePath) {
    zone.classList.add('has-file');
    content.appendChild(createFileInfo(slot, filePath));
  } else {
    zone.classList.remove('has-file');
    content.appendChild(createPlaceholder(slot));
  }
}

function updateMergeButton() {
  mergeBtn.disabled = !state.file1 || !state.file2 || state.processing;
  zone1.classList.toggle('locked', state.processing);
  zone2.classList.toggle('locked', state.processing);
}

// All changes to the merge inputs go through here; ignored while a merge is running.
function setFile(slot, filePath) {
  if (state.processing) return;
  if (slot === 1) state.file1 = filePath;
  else state.file2 = filePath;
  updateZone(slot, filePath);
  updateMergeButton();
  hideMessage();
}

async function selectFile(slot) {
  if (state.processing) return;
  const filePath = await openDialog(() => window.electronAPI.selectAudioFile());
  if (filePath) setFile(slot, filePath);
}

function showMessage(text, type) {
  messageEl.textContent = text;
  messageEl.className = `message ${type}`;
}

function hideMessage() {
  messageEl.className = 'message hidden';
}

// Click on zone to browse
zone1.addEventListener('click', (e) => {
  if (!e.target.closest('.remove-btn')) selectFile(1);
});
zone2.addEventListener('click', (e) => {
  if (!e.target.closest('.remove-btn')) selectFile(2);
});

// Initial browse button handlers
browse1.addEventListener('click', (e) => { e.stopPropagation(); selectFile(1); });
browse2.addEventListener('click', (e) => { e.stopPropagation(); selectFile(2); });

// Drag and drop
function setupDragDrop(zone, slot) {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.add('drag-over');
  });

  zone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('drag-over');
  });

  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('drag-over');

    if (state.processing) return;
    const files = e.dataTransfer.files;
    if (files.length > 1) {
      showMessage(`Please add one file at a time here. You dropped ${files.length}, so nothing was changed.`, 'error');
      return;
    }
    if (files.length > 0) {
      const filePath = window.electronAPI.getPathForFile(files[0]);
      if (!isAllowedAudioFile(filePath)) {
        showMessage('Unsupported file type. Use: ' + ALLOWED_EXTENSIONS.join(', '), 'error');
        return;
      }
      setFile(slot, filePath);
    }
  });
}

setupDragDrop(zone1, 1);
setupDragDrop(zone2, 2);

// Merge button
let progressHideTimer;

mergeBtn.addEventListener('click', async () => {
  if (!state.file1 || !state.file2 || state.processing || state.dialogOpen) return;

  // Lock before the save dialog opens so the inputs can't change underneath it
  state.processing = true;
  updateMergeButton();

  try {
    const outputPath = await openDialog(() => window.electronAPI.selectOutputFile());
    if (!outputPath) return;

    hideMessage();
    clearTimeout(progressHideTimer); // a previous job may be about to hide the progress bar
    progressSection.classList.remove('hidden');
    progressBar.style.width = '0%';
    progressText.textContent = 'Starting...';

    const result = await window.electronAPI.processAudio({
      file1: state.file1,
      file2: state.file2,
      outputPath,
    });
    if (!result.success) throw new Error(result.message);

    progressBar.style.width = '100%';
    progressText.textContent = 'Complete!';
    showMessage('Audio merged successfully!', 'success');
    progressHideTimer = setTimeout(() => {
      progressSection.classList.add('hidden');
    }, 2000);
  } catch (err) {
    progressSection.classList.add('hidden');
    showMessage(`Error: ${err.message}`, 'error');
  } finally {
    state.processing = false;
    updateMergeButton();
  }
});

// --- Convert to u-law section ---
const convertZone = document.getElementById('convert-zone');
const convertZoneContent = document.getElementById('convert-zone-content');
const browseConvert = document.getElementById('browse-convert');
const convertBtn = document.getElementById('convert-btn');
const convertProgressSection = document.getElementById('convert-progress-section');
const convertProgressBar = document.getElementById('convert-progress-bar');
const convertProgressText = document.getElementById('convert-progress-text');
const convertMessageEl = document.getElementById('convert-message');

function updateConvertZone(filePaths) {
  while (convertZoneContent.firstChild) {
    convertZoneContent.removeChild(convertZoneContent.firstChild);
  }

  if (filePaths.length > 0) {
    convertZone.classList.add('has-file');
    const div = document.createElement('div');
    div.className = 'file-info';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'file-name';
    nameSpan.title = filePaths.join('\n');
    const names = filePaths.map(getFileName).join(', ');
    nameSpan.textContent = filePaths.length > 1 ? `${filePaths.length} files: ${names}` : names;

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.title = 'Remove';
    removeBtn.textContent = '\u00D7';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setConvertFiles([]);
    });

    div.appendChild(nameSpan);
    div.appendChild(removeBtn);
    convertZoneContent.appendChild(div);
  } else {
    convertZone.classList.remove('has-file');
    const placeholder = document.createElement('div');
    placeholder.className = 'zone-placeholder';

    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.textContent = '\u{1F4C4}';

    const span = document.createElement('span');
    span.textContent = 'Drag & drop or ';

    const btn = document.createElement('button');
    btn.className = 'browse-btn';
    btn.textContent = 'browse';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectConvertFiles();
    });

    span.appendChild(btn);
    placeholder.appendChild(icon);
    placeholder.appendChild(span);
    convertZoneContent.appendChild(placeholder);
  }
}

function updateConvertButton() {
  convertBtn.disabled = state.convertFiles.length === 0 || state.converting;
  convertZone.classList.toggle('locked', state.converting);
}

// All changes to the convert input go through here; ignored while converting.
function setConvertFiles(filePaths) {
  if (state.converting) return;
  state.convertFiles = filePaths;
  updateConvertZone(filePaths);
  updateConvertButton();
  hideConvertMessage();
}

// Keeps the supported files and says which ones were left out.
function addConvertFiles(filePaths) {
  if (state.converting) return;
  const supported = filePaths.filter(isAllowedAudioFile);
  const skipped = filePaths.filter((f) => !isAllowedAudioFile(f));
  if (supported.length > 0) setConvertFiles(supported);
  if (skipped.length > 0) {
    showConvertMessage(`Skipped unsupported: ${skipped.map(getFileName).join(', ')}. Use: ${ALLOWED_EXTENSIONS.join(', ')}`, 'error');
  }
}

async function selectConvertFiles() {
  if (state.converting) return;
  const filePaths = await openDialog(() => window.electronAPI.selectAudioFiles());
  if (filePaths) addConvertFiles(filePaths);
}

function showConvertMessage(text, type) {
  convertMessageEl.textContent = text;
  convertMessageEl.className = `message ${type}`;
}

function hideConvertMessage() {
  convertMessageEl.className = 'message hidden';
}

convertZone.addEventListener('click', (e) => {
  if (!e.target.closest('.remove-btn')) selectConvertFiles();
});

browseConvert.addEventListener('click', (e) => { e.stopPropagation(); selectConvertFiles(); });

// Drag and drop for convert zone
convertZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  convertZone.classList.add('drag-over');
});
convertZone.addEventListener('dragleave', (e) => {
  e.preventDefault();
  e.stopPropagation();
  convertZone.classList.remove('drag-over');
});
convertZone.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation();
  convertZone.classList.remove('drag-over');
  if (state.converting) return;
  const files = Array.from(e.dataTransfer.files);
  if (files.length > 0) addConvertFiles(files.map((f) => window.electronAPI.getPathForFile(f)));
});

let convertHideTimer;
let convertLabel = 'Converting...';

// One file: ask for its exact name. Several: ask for a folder and name them automatically.
async function chooseConvertDestination(files) {
  if (files.length > 1) {
    const outputDir = await openDialog(() => window.electronAPI.selectOutputFolder());
    return outputDir && { outputDir };
  }
  const baseName = getFileName(files[0]).replace(/\.[^.]+$/, '');
  const outputPath = await openDialog(() => window.electronAPI.selectOutputFile(`${baseName}_ulaw.wav`));
  return outputPath && { outputPath };
}

convertBtn.addEventListener('click', async () => {
  if (state.convertFiles.length === 0 || state.converting || state.dialogOpen) return;

  // Lock before the save dialog opens so the inputs can't change underneath it
  state.converting = true;
  updateConvertButton();

  try {
    const files = state.convertFiles;
    const destination = await chooseConvertDestination(files);
    if (!destination) return;

    hideConvertMessage();
    clearTimeout(convertHideTimer); // a previous job may be about to hide the progress bar
    convertProgressSection.classList.remove('hidden');
    convertProgressBar.style.width = '0%';
    convertProgressText.textContent = 'Starting...';

    // One at a time; a file that fails doesn't stop the rest
    const failures = [];
    for (const [i, inputPath] of files.entries()) {
      convertLabel = files.length > 1 ? `Converting ${i + 1} of ${files.length}...` : 'Converting...';
      const result = await window.electronAPI.convertToUlaw({ inputPath, ...destination });
      if (!result.success) failures.push({ name: getFileName(inputPath), message: result.message });
    }

    if (failures.length > 0) {
      if (files.length === 1) throw new Error(failures[0].message);
      const names = failures.map((f) => f.name).join(', ');
      throw new Error(`converted ${files.length - failures.length} of ${files.length} files. Failed: ${names}`);
    }

    convertProgressBar.style.width = '100%';
    convertProgressText.textContent = 'Complete!';
    showConvertMessage(files.length > 1
      ? `Converted ${files.length} files to u-law WAV successfully!`
      : 'Converted to u-law WAV successfully!', 'success');
    convertHideTimer = setTimeout(() => {
      convertProgressSection.classList.add('hidden');
    }, 2000);
  } catch (err) {
    convertProgressSection.classList.add('hidden');
    showConvertMessage(`Error: ${err.message}`, 'error');
  } finally {
    state.converting = false;
    updateConvertButton();
  }
});

window.electronAPI.onConvertStatus((data) => {
  switch (data.stage) {
    case 'started':
      convertProgressText.textContent = convertLabel;
      convertProgressBar.style.width = '10%';
      break;
    case 'progress': {
      const pct = Math.max(10, Math.min(95, Math.round(data.percent)));
      convertProgressBar.style.width = `${pct}%`;
      convertProgressText.textContent = `${convertLabel} ${pct}%`;
      break;
    }
  }
});

// Processing status updates from main process
window.electronAPI.onProcessingStatus((data) => {
  switch (data.stage) {
    case 'started':
      progressText.textContent = 'Processing audio...';
      progressBar.style.width = '10%';
      break;
    case 'progress': {
      const pct = Math.max(10, Math.min(95, Math.round(data.percent)));
      progressBar.style.width = `${pct}%`;
      progressText.textContent = `Processing... ${pct}%`;
      break;
    }
  }
});
