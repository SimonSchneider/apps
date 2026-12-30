import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCREENS } from '../tools/startup-images.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url));

test('every iPhone screen has a startup image of exactly its size', () => {
  // The new frontend has its own copies.
  const places = [['', 'index.html', 'startup/'], ['web/static', 'web/static/index.html', '/startup-']];
  for (const [folder, page, prefix] of places) {
    const html = read(page).toString();
    for (const [w, h, ratio] of SCREENS) {
      const file = `${prefix}${w * ratio}x${h * ratio}.png`;
      const media =
        `(device-width: ${w}px) and (device-height: ${h}px) and ` +
        `(-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`;
      assert.ok(html.includes(`<link rel="apple-touch-startup-image" media="${media}" href="${file}" />`), file);
      const image = read(folder + file);
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [w * ratio, h * ratio], file);
    }
  }
});
