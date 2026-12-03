// Exercise the built entry point and its real renderer without exposing a test IPC.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';

app.setPath('userData', mkdtempSync(join(tmpdir(), 'icon-mekuri-smoke-')));
const deadline = setTimeout(() => {
  console.error('Desktop smoke test timed out');
  app.exit(1);
}, 20000);

async function verify(window) {
  const web = window.webContents;
  const preferences = web.getLastWebPreferences();
  assert.equal(preferences.sandbox, true);
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.nodeIntegration, false);
  while (!await web.executeJavaScript("Boolean(document.querySelector('input[type=file]'))")) {
    await delay(50);
  }
  assert.equal(await web.executeJavaScript('typeof window.require'), 'undefined');
  await web.executeJavaScript(`(async () => {
    const canvas = document.createElement('canvas');
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const selection = new DataTransfer();
    selection.items.add(new File([png], 'preview.png', {type: 'image/png'}));
    const input = document.querySelector('input[type=file]');
    input.files = selection.files;
    input.dispatchEvent(new Event('change', {bubbles: true}));
  })()`);
  while (!await web.executeJavaScript("Boolean(document.querySelector('img')?.naturalWidth)")) {
    await delay(50);
  }
}

app.once('browser-window-created', (_event, window) => {
  // The hidden CI window still needs Chromium frames to decode the selected image.
  window.webContents.setBackgroundThrottling(false);
  window.hide();
  window.webContents.once('did-finish-load', async () => {
    try {
      await verify(window);
      console.log('Desktop smoke test passed');
      clearTimeout(deadline);
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
await import('../dist/main/main.js');
