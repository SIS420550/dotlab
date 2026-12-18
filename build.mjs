// Run with Node.js. No package installation or network connection is needed.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const read = name => readFileSync(join(root, 'src', name), 'utf8');
const sample = readFileSync(join(root, 'src/moonrise.webp')).toString('base64');
// Keep the offline copy synchronized with the repository license.
const license = readFileSync(join(root, 'LICENSE'), 'utf8').trim()
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replace(/^([一二三四五六七八九十]+、.+)$/gm, '<strong>$1</strong>');
const icons = {
  shield: '<path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6Z"/><path d="m8.6 11.8 2.3 2.3 4.6-4.6"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 3v12m5-5-5 5-5-5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m4 19 5-5 2 2 5-6 5 6"/>',
  grid: Array.from({length:9},(_,i)=>`<rect x="${3 + i%3*7}" y="${3 + Math.floor(i/3)*7}" width="4" height="4" rx=".65" fill="currentColor" stroke="none"/>`).join(''),
  compare: '<path d="M12 2v20M8 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><path d="M6 7v10"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4"/><rect x="7" y="8" width="10" height="8" rx="1"/>',
  expand: '<path d="M14 4h6v6m0-6-7 7m-3 9H4v-6m0 6 7-7"/>',
  shrink: '<path d="M20 10h-6V4m0 6 7-7M4 14h6v6m0-6-7 7"/>',
  help: '<circle cx="12" cy="12" r="9.25"/><path d="M9.3 9a2.7 2.7 0 1 1 4 2.35c-.92.54-1.3 1-1.3 2.15m0 3.2h.01"/>',
  sliders: '<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
  reset: '<path d="M3.5 4v5h5M4 8a8.5 8.5 0 1 1-.1 7.7"/>',
  swap: '<path d="M3 8h17l-4-4m5 12H4l4 4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  slide: '<path d="m9 7-5 5 5 5m6-10 5 5-5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
};

const dots = Array.from({ length:25 }, (_,i) => {
  const x = i%5, y = Math.floor(i/5);
  const r = Math.min(2.85, .65 + .52*(y+x));
  return `<circle cx="${3.5+x*7}" cy="${3.5+y*7}" r="${r}"/>`;
}).join('');
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 35 35" fill="#c4f96a">${dots}</svg>`;
const values = {
  logo,
  license,
  favicon:'data:image/svg+xml,' + encodeURIComponent(logo),
  sample:'data:image/webp;base64,' + sample,
  styles:read('style.css'),
  scripts:['dither.js','corners.js','png.js','app.js'].map(read).join('\n')
};
const page = read('page.html').replace(/\{\{([a-z]+)\}\}/g, (_, key) => {
  if (key in values) return values[key];
  if (!(key in icons)) throw Error('Unknown template key ' + key);
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[key]}</svg>`;
});
writeFileSync(join(root,'index.html'), page);
console.log('Built index.html (' + Math.round(Buffer.byteLength(page) / 1024) + ' KiB)');
