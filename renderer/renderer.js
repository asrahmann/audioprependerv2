const state = {
  file1: null,
  file2: null,
  processing: false,
  convertFile: null,
  converting: false,
};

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
    if (slot === 1) state.file1 = null;
    else state.file2 = null;
    updateZone(slot, null);
    updateMergeButton();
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
}

async function selectFile(slot) {
  const filePath = await window.electronAPI.selectAudioFile();
  if (filePath) {
    if (slot === 1) state.file1 = filePath;
    else state.file2 = filePath;
    updateZone(slot, filePath);
    updateMergeButton();
  }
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
  if (!state.processing && !e.target.closest('.remove-btn')) selectFile(1);
});
zone2.addEventListener('click', (e) => {
  if (!state.processing && !e.target.closest('.remove-btn')) selectFile(2);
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

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const filePath = window.electronAPI.getPathForFile(files[0]);
      if (!isAllowedAudioFile(filePath)) {
        showMessage('Unsupported file type. Use: ' + ALLOWED_EXTENSIONS.join(', '), 'error');
        return;
      }
      if (slot === 1) state.file1 = filePath;
      else state.file2 = filePath;
      updateZone(slot, filePath);
      updateMergeButton();
    }
  });
}

setupDragDrop(zone1, 1);
setupDragDrop(zone2, 2);

// Merge button
mergeBtn.addEventListener('click', async () => {
  if (!state.file1 || !state.file2 || state.processing) return;

  const outputPath = await window.electronAPI.selectOutputFile();
  if (!outputPath) return;

  state.processing = true;
  updateMergeButton();
  hideMessage();
  progressSection.classList.remove('hidden');
  progressBar.style.width = '0%';
  progressText.textContent = 'Starting...';

  try {
    await window.electronAPI.processAudio({
      file1: state.file1,
      file2: state.file2,
      outputPath,
    });
  } catch (err) {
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

function updateConvertZone(filePath) {
  while (convertZoneContent.firstChild) {
    convertZoneContent.removeChild(convertZoneContent.firstChild);
  }

  if (filePath) {
    convertZone.classList.add('has-file');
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
      state.convertFile = null;
      updateConvertZone(null);
      updateConvertButton();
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
      selectConvertFile();
    });

    span.appendChild(btn);
    placeholder.appendChild(icon);
    placeholder.appendChild(span);
    convertZoneContent.appendChild(placeholder);
  }
}

function updateConvertButton() {
  convertBtn.disabled = !state.convertFile || state.converting;
}

async function selectConvertFile() {
  const filePath = await window.electronAPI.selectAudioFile();
  if (filePath) {
    state.convertFile = filePath;
    updateConvertZone(filePath);
    updateConvertButton();
  }
}

function showConvertMessage(text, type) {
  convertMessageEl.textContent = text;
  convertMessageEl.className = `message ${type}`;
}

function hideConvertMessage() {
  convertMessageEl.className = 'message hidden';
}

convertZone.addEventListener('click', (e) => {
  if (!state.converting && !e.target.closest('.remove-btn')) selectConvertFile();
});

browseConvert.addEventListener('click', (e) => { e.stopPropagation(); selectConvertFile(); });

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
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    const filePath = window.electronAPI.getPathForFile(files[0]);
    if (!isAllowedAudioFile(filePath)) {
      showConvertMessage('Unsupported file type. Use: ' + ALLOWED_EXTENSIONS.join(', '), 'error');
      return;
    }
    state.convertFile = filePath;
    updateConvertZone(state.convertFile);
    updateConvertButton();
  }
});

convertBtn.addEventListener('click', async () => {
  if (!state.convertFile || state.converting) return;

  const baseName = getFileName(state.convertFile).replace(/\.[^.]+$/, '');
  const outputPath = await window.electronAPI.selectOutputFile(`${baseName}_ulaw.wav`);
  if (!outputPath) return;

  state.converting = true;
  updateConvertButton();
  hideConvertMessage();
  convertProgressSection.classList.remove('hidden');
  convertProgressBar.style.width = '0%';
  convertProgressText.textContent = 'Starting...';

  try {
    await window.electronAPI.convertToUlaw({
      inputPath: state.convertFile,
      outputPath,
    });
  } catch (err) {
    showConvertMessage(`Error: ${err.message}`, 'error');
  } finally {
    state.converting = false;
    updateConvertButton();
  }
});

window.electronAPI.onConvertStatus((data) => {
  switch (data.stage) {
    case 'started':
      convertProgressText.textContent = 'Converting...';
      convertProgressBar.style.width = '10%';
      break;
    case 'progress': {
      const pct = Math.max(10, Math.min(95, Math.round(data.percent)));
      convertProgressBar.style.width = `${pct}%`;
      convertProgressText.textContent = `Converting... ${pct}%`;
      break;
    }
    case 'done':
      convertProgressBar.style.width = '100%';
      convertProgressText.textContent = 'Complete!';
      showConvertMessage('Converted to u-law WAV successfully!', 'success');
      setTimeout(() => {
        convertProgressSection.classList.add('hidden');
      }, 2000);
      break;
    case 'error':
      convertProgressSection.classList.add('hidden');
      showConvertMessage(`Error: ${data.message}`, 'error');
      break;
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
    case 'done':
      progressBar.style.width = '100%';
      progressText.textContent = 'Complete!';
      showMessage('Audio merged successfully!', 'success');
      setTimeout(() => {
        progressSection.classList.add('hidden');
      }, 2000);
      break;
    case 'error':
      progressSection.classList.add('hidden');
      showMessage(`Error: ${data.message}`, 'error');
      break;
  }
});
