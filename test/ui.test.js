// Drives the real app in Electron with stubbed file dialogs and an artificially
// slow ffmpeg, to catch races in the UI. Run with: npm test  (macOS/Linux)
// SHARD=1/3 runs every third test, so shards can run side by side.
const { app, dialog, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-prepender-test-'));
const p = (name) => path.join(tmp, name);
app.setPath('userData', p('profile'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Replace ffmpeg with a wrapper that waits for the number of seconds in `delay`.
const realFfmpeg = require('ffmpeg-static');
const wrapper = p('ffmpeg');
fs.writeFileSync(wrapper, `#!/bin/sh
case "$*" in *_ulaw*|*merged*|*SRC*|*src*) sleep "$(cat '${p('delay')}')";; esac
exec '${realFfmpeg}' "$@"
`, { mode: 0o755 });
require.cache[require.resolve('ffmpeg-static')].exports = wrapper;
const setDelay = (s) => fs.writeFileSync(p('delay'), String(s));
setDelay(0);

for (const [name, freq] of [['a.wav', 300], ['b.wav', 600], ['src.wav', 900]]) {
  execFileSync(realFfmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=1`, p(name)]);
}

// Dialog stubs
const dlg = { open: null, folder: null, save: null, delay: 0, opens: 0, saves: 0 };
dialog.showOpenDialog = async (_win, options) => {
  dlg.opens++;
  await sleep(dlg.delay);
  const picked = options.properties.includes('openDirectory') ? dlg.folder : dlg.open;
  return { canceled: !picked, filePaths: picked ? [].concat(picked) : [] };
};
dialog.showSaveDialog = async () => {
  dlg.saves++;
  await sleep(dlg.delay);
  return { canceled: !dlg.save, filePath: dlg.save };
};

const uncaught = [];
process.on('uncaughtException', (e) => uncaught.push(e.message));

require('../main.js');

let win;
const js = (code) => win.webContents.executeJavaScript(code);
const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).textContent`);
const hidden = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).classList.contains('hidden')`);
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(30); }
  throw new Error(`timed out waiting for ${what}`);
};
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
const reset = async () => {
  Object.assign(dlg, { open: null, folder: null, save: null, delay: 0, opens: 0, saves: 0 });
  setDelay(0);
  const loaded = new Promise((r) => win.webContents.once('did-finish-load', r));
  win.webContents.reload();
  await loaded;
};
const pick = async (zone, file) => {
  dlg.open = p(file);
  await click(zone);
  await until(async () => (await text(zone)).includes(file), `${file} in ${zone}`);
};
const convertDone = () => until(async () => (await text('#convert-message')).includes('success'), 'conversion');
const drop = async (sel, ...files) => {
  const { x, y } = await js(`(() => { const e = document.querySelector('${sel}'); e.scrollIntoView();
    const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const d = win.webContents.debugger;
  if (!d.isAttached()) d.attach('1.3');
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await d.sendCommand('Input.dispatchDragEvent', {
      type, x, y, data: { items: [], files: files.map(p), dragOperationsMask: 1 },
    });
  }
  await sleep(100);
};

const tests = {
  async 'convert and merge work'() {
    await pick('#convert-zone', 'a.wav');
    dlg.save = p('a_ulaw.wav');
    await click('#convert-btn');
    await convertDone();
    check(fs.statSync(dlg.save).size > 7000, 'no convert output');
    await pick('#zone1', 'a.wav');
    await pick('#zone2', 'b.wav');
    dlg.save = p('merged.wav');
    await click('#merge-btn');
    await until(async () => (await text('#message')).includes('success'), 'merge');
    check(fs.statSync(dlg.save).size > 23000, 'merge output is not ~3s long');
  },
  async 'dropping a file selects it'() {
    await drop('#convert-zone', 'b.wav');
    check((await text('#convert-zone')).includes('b.wav'), 'drop ignored');
  },
  async 'second conversion started quickly keeps its progress bar'() {
    await pick('#convert-zone', 'a.wav');
    dlg.save = p('a_ulaw.wav');
    await click('#convert-btn');
    await convertDone();
    setDelay(4);
    await click('#convert-btn');
    await sleep(2600);
    check(!(await hidden('#convert-progress-section')), 'progress vanished while still converting');
  },
  async 'second merge started quickly keeps its progress bar'() {
    await pick('#zone1', 'a.wav');
    await pick('#zone2', 'b.wav');
    dlg.save = p('merged.wav');
    await click('#merge-btn');
    await until(async () => (await text('#message')).includes('success'), 'merge');
    setDelay(4);
    await click('#merge-btn');
    await sleep(2600);
    check(!(await hidden('#progress-section')), 'progress vanished while still merging');
  },
  async 'missing source file does not leave progress stuck'() {
    fs.copyFileSync(p('a.wav'), p('gone.wav'));
    await pick('#convert-zone', 'gone.wav');
    fs.unlinkSync(p('gone.wav'));
    dlg.save = p('gone_ulaw.wav');
    await click('#convert-btn');
    await until(async () => (await text('#convert-message')) !== '', 'error message');
    check(await hidden('#convert-progress-section'), `stuck on "${await text('#convert-progress-text')}"`);
    check(!(await text('#convert-message')).includes('remote method'), `raw error: ${await text('#convert-message')}`);
  },
  async 'double-clicking convert opens one save dialog'() {
    await pick('#convert-zone', 'a.wav');
    dlg.delay = 200;
    await click('#convert-btn');
    await click('#convert-btn');
    await sleep(500);
    check(dlg.saves === 1, `${dlg.saves} save dialogs opened`);
    check(!(await js(`document.querySelector('#convert-btn').disabled`)), 'button stuck after cancel');
  },
  async 'double-clicking a zone opens one file dialog'() {
    dlg.delay = 200;
    await click('#convert-zone');
    await click('#convert-zone');
    await sleep(500);
    check(dlg.opens === 1, `${dlg.opens} open dialogs opened`);
  },
  async 'file cannot be changed while it is converting'() {
    await pick('#convert-zone', 'a.wav');
    setDelay(1);
    dlg.save = p('a_ulaw.wav');
    await click('#convert-btn');
    await sleep(300);
    await drop('#convert-zone', 'b.wav');
    check((await text('#convert-zone')).includes('a.wav'), 'drop swapped the file mid-conversion');
    await click('#convert-zone .remove-btn');
    check((await text('#convert-zone')).includes('a.wav'), 'file removed mid-conversion');
    await convertDone();
  },
  async 'choosing a new file clears the previous success message'() {
    await pick('#convert-zone', 'a.wav');
    dlg.save = p('a_ulaw.wav');
    await click('#convert-btn');
    await convertDone();
    await pick('#convert-zone', 'b.wav');
    check(await hidden('#convert-message'), 'old success message shown for the new file');
  },
  async 'saving over the source never damages it'() {
    fs.linkSync(p('src.wav'), p('src_link.wav'));
    for (const out of ['src.wav', 'SRC.WAV', 'src_link.wav']) {
      if (!fs.existsSync(p(out))) continue; // case-sensitive disk
      await reset();
      const before = fs.readFileSync(p('src.wav'));
      await pick('#convert-zone', 'src.wav');
      dlg.save = p(out);
      await click('#convert-btn');
      await until(async () => (await text('#convert-message')) !== '', 'a result');
      check(before.equals(fs.readFileSync(p('src.wav'))), `source overwritten via ${out}`);
      check((await text('#convert-message')).includes('different'), `unclear error: ${await text('#convert-message')}`);
    }
  },
  async 'dropping several files on a prepend box is refused'() {
    await drop('#zone1', 'a.wav');
    await drop('#zone1', 'b.wav', 'src.wav');
    check((await text('#zone1')).includes('a.wav'), 'existing choice was changed');
    check(!(await hidden('#message')) && (await text('#message')).includes('one file'), 'no warning shown');
    await drop('#zone1', 'b.wav');
    check(await hidden('#message'), 'warning did not clear after a valid drop');
  },
  async 'batch convert saves every file without overwriting'() {
    const out = p('out');
    fs.mkdirSync(out);
    fs.mkdirSync(p('other'));
    fs.copyFileSync(p('b.wav'), p('other/a.wav')); // same name, different folder
    fs.writeFileSync(path.join(out, 'b_ulaw.wav'), 'keep me');
    fs.writeFileSync(p('notes.txt'), 'x');
    await drop('#convert-zone', 'a.wav', 'other/a.wav', 'b.wav', 'notes.txt');
    check((await text('#convert-zone')).includes('3 files'), `zone shows: ${await text('#convert-zone')}`);
    check((await text('#convert-message')).includes('notes.txt'), 'skipped file not mentioned');
    dlg.folder = out;
    setDelay(0.4);
    await click('#convert-btn');
    await until(async () => (await text('#convert-progress-text')).includes('2 of 3'), 'batch progress');
    await until(async () => (await text('#convert-message')).includes('3 files'), 'batch result');
    check(dlg.saves === 0, 'save dialog opened for a batch');
    check(fs.readdirSync(out).sort().join() === 'a_ulaw (2).wav,a_ulaw.wav,b_ulaw (2).wav,b_ulaw.wav', fs.readdirSync(out).join());
    check(fs.readFileSync(path.join(out, 'b_ulaw.wav'), 'utf8') === 'keep me', 'existing file overwritten');
  },
  async 'one bad file does not stop the batch'() {
    const out = p('out2');
    fs.mkdirSync(out);
    fs.writeFileSync(p('bad.wav'), 'not audio');
    dlg.open = [p('a.wav'), p('bad.wav'), p('b.wav')];
    await click('#convert-zone');
    await until(async () => (await text('#convert-zone')).includes('3 files'), 'multi-select');
    dlg.folder = out;
    await click('#convert-btn');
    await until(async () => (await text('#convert-message')).includes('2 of 3'), 'batch result');
    check((await text('#convert-message')).includes('bad.wav'), 'failed file not named');
    check(fs.readdirSync(out).sort().join() === 'a_ulaw.wav,b_ulaw.wav', fs.readdirSync(out).join());
    check(!(await js(`document.querySelector('#convert-btn').disabled`)), 'button stuck');
  },
  // Must be last: destroys the window.
  async 'closing the window mid-conversion does not crash'() {
    app.quit = () => {};
    await pick('#convert-zone', 'a.wav');
    setDelay(1);
    dlg.save = p('a_ulaw.wav');
    await click('#convert-btn');
    await sleep(300);
    win.destroy();
    await sleep(1800);
    check(uncaught.length === 0, `uncaught: ${uncaught[0]}`);
  },
};

app.whenReady().then(async () => {
  let failed = 0;
  const [shard, shards] = (process.env.SHARD || '1/1').split('/').map(Number);
  const selected = Object.entries(tests).filter((_, i) => i % shards === shard - 1);
  await sleep(500);
  win = BrowserWindow.getAllWindows()[0];
  for (const [name, fn] of selected) {
    try {
      await reset();
      await fn();
      console.log(`ok    ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}: ${e.message}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${selected.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
});
