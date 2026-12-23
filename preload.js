const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getPathForFile: (file) => webUtils.getPathForFile(file),
  selectAudioFile: () => ipcRenderer.invoke('select-audio-file'),
  selectAudioFiles: () => ipcRenderer.invoke('select-audio-files'),
  selectOutputFolder: () => ipcRenderer.invoke('select-output-folder'),
  selectOutputFile: (defaultName) => ipcRenderer.invoke('select-output-file', defaultName),
  processAudio: (params) => ipcRenderer.invoke('process-audio', params),
  convertToUlaw: (params) => ipcRenderer.invoke('convert-to-ulaw', params),
  // H3: Clear previous listeners before registering new ones
  onProcessingStatus: (callback) => {
    ipcRenderer.removeAllListeners('processing-status');
    ipcRenderer.on('processing-status', (event, data) => callback(data));
  },
  onConvertStatus: (callback) => {
    ipcRenderer.removeAllListeners('convert-status');
    ipcRenderer.on('convert-status', (event, data) => callback(data));
  },
});
