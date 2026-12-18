const $ = id => document.getElementById(id);
const viewport = $('viewport');
const art = $('art');
const result = $('result');
const defaults = { mode:'ordered', size:2, corner:1, brightness:0, contrast:0, density:56 };
const params = { ...defaults };
const sliders = [
  ['size', '点阵大小', 1, 12, 'px'],
  ['brightness', '亮度', -100, 100, ''],
  ['contrast', '对比度', -100, 100, ''],
  ['density', '点阵密度', 1, 100, '%']
];
const palettes = [
  ['黑白', '#ffffff', '#000000'],
  ['荧光绿', '#c4f96a', '#162116'],
  ['冰蓝', '#77d9ff', '#102345'],
  ['薰衣草', '#c1a1ff', '#281842'],
  ['珊瑚橙', '#ff865e', '#361817'],
  ['暖纸', '#302a22', '#f5e4bd']
];

let source, frame, preview;
let view = 'matrix', peeking = false;
let fitting = true, scale = 1, fitScale = 1, dx = 0, dy = 0;
let split = 0.5, rect, drag;
let loadId = 0, loading = false, saving = false;
let toastTimer, busyTimer;

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3200);
}

function buildControls() {
  for (const [key, label, min, max, unit] of sliders) {
    const field = document.createElement('div');
    field.innerHTML = `
      <div class="row">
        <label class="range-label" for="${key}">${label}</label>
        <label class="number"><input type="number" id="${key}-value" min="${min}" max="${max}" step="1" aria-label="${label}数值"><span>${unit}</span></label>
      </div>
      <input type="range" id="${key}" min="${min}" max="${max}" step="1" title="双击恢复默认值">`;
    $('controls').append(field);
    const input = $(key), number = $(key + '-value');
    const set = value => {
      params[key] = Math.max(min, Math.min(max, Math.round(value)));
      showSlider(key);
      changed();
    };
    input.oninput = () => set(input.valueAsNumber);
    input.ondblclick = () => set(defaults[key]);
    number.onchange = () => Number.isFinite(number.valueAsNumber) ? set(number.valueAsNumber) : showSlider(key);
    number.onkeydown = e => {
      if (e.key === 'Enter') number.blur();
      if (e.key === 'Escape') { showSlider(key); number.blur(); }
    };
    number.onfocus = () => number.select();
  }

  const dither = createDither();
  for (const button of document.querySelectorAll('[data-mode]')) {
    const mode = button.dataset.mode;
    const canvas = button.querySelector('canvas');
    const w = canvas.width = 96, h = canvas.height = 48;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(w, h);
    for (let y = 0, p = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p += 4) {
        const gray = 12 + 215 * (0.74 * x / w + 0.26 * (h - y) / h);
        image.data[p] = image.data[p + 1] = image.data[p + 2] = gray;
        image.data[p + 3] = 255;
      }
    }
    const size = mode === 'ordered' ? 2 : 1;
    const grid = dither.sample(image.data, w, h, size);
    const bits = dither.render(grid, { ...defaults, mode, density:100, size });
    for (let i = 0; i < bits.length; i++) {
      image.data.fill(bits[i] ? 226 : 16, i * 4, i * 4 + 3);
    }
    ctx.putImageData(image, 0, 0);
    button.onclick = () => {
      params.mode = mode;
      showMode();
      changed();
    };
  }
  for (const button of document.querySelectorAll('[data-corner]')) {
    button.dataset.hint = button.title;
    button.onclick = () => {
      params.corner = Number(button.dataset.corner);
      changed();
    };
  }
  for (const [name, ink, paper] of palettes) {
    const button = document.createElement('button');
    button.title = name;
    button.setAttribute('aria-label', name);
    button.style.setProperty('--fg', ink);
    button.style.setProperty('--bg', paper);
    button.onclick = () => setColors(ink, paper);
    $('palettes').append(button);
  }
}

function showMode() {
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', button.dataset.mode === params.mode);
  }
}

function showSlider(key) {
  const input = $(key);
  input.value = $(key + '-value').value = params[key];
  const pct = (input.value - input.min) / (input.max - input.min) * 100;
  input.style.setProperty('--fill', pct + '%');
}

function setColors(ink, paper, reveal = true) {
  $('ink').value = ink;
  $('paper').value = paper;
  for (const input of [$('ink'), $('paper')]) {
    input.nextElementSibling.textContent = input.value.toUpperCase();
  }
  Array.from($('palettes').children).forEach((button, i) => {
    button.setAttribute('aria-pressed', palettes[i][1] === ink && palettes[i][2] === paper);
  });
  if (reveal && view === 'source') setView('matrix');
  if (frame) paint();
}

function resetControls() {
  Object.assign(params, defaults);
  $('resolution').value = '1200';
  for (const [key] of sliders) showSlider(key);
  showMode();
  setColors(palettes[0][1], palettes[0][2], false);
}

function outputDimensions() {
  const { width, height } = source;
  const requested = Number($('resolution').value);
  const limit = Math.min(1, 8192 / Math.max(width, height), Math.sqrt(32000000 / (width * height)));
  const factor = requested ? requested / Math.max(width, height) : limit;
  const w = Math.max(1, Math.round(width * factor));
  const h = Math.max(1, Math.round(height * factor));
  $('resolution').options[0].text = limit < 1 ? '最大尺寸' : '原图尺寸';
  const geometry = dotGeometry(w, h, params);
  $('corner-setting').hidden = params.mode === 'round';
  for (const button of document.querySelectorAll('[data-corner]')) {
    const value = Number(button.dataset.corner);
    button.disabled = value > geometry.maxCorner;
    button.title = button.disabled ? '请增大点阵大小或降低基准尺寸以启用此档' : button.dataset.hint;
    button.setAttribute('aria-pressed', value === Math.min(geometry.maxCorner, params.corner));
  }
  const label = requested === 1200 ? '参考尺寸' : $('resolution').selectedOptions[0].text;
  const multiple = geometry.factor > 1 ? ' ×' + geometry.factor : '';
  $('size-text').textContent = label + multiple;
  $('output-dim').textContent = geometry.width + ' × ' + geometry.height + ' px';
  $('resolution').title = '点阵基准 ' + w + ' × ' + h + ' px' + multiple + '，PNG 输出 ' + $('output-dim').textContent;
  return { width:w, height:h, geometry, limited:!requested && limit < 1 };
}

// Queue at most one waiting render. During a drag only the newest settings matter.
let worker, localRenderer, waitingImage, job, pending = false, scheduled = false;
function setupRenderer() {
  if (typeof OffscreenCanvas === 'function' && typeof Worker === 'function' && window.createImageBitmap) {
    const code = [createDither, createRenderer, runRenderer].map(fn => fn.toString()).join('\n') + '\nrunRenderer();';
    const url = URL.createObjectURL(new Blob([code], { type:'text/javascript' }));
    try {
      worker = new Worker(url);
      worker.onmessage = e => rendered(e.data);
      worker.onerror = () => {
        worker.terminate();
        worker = null;
        localRenderer = createRenderer();
        job = null;
        waitingImage = source?.element;
        schedule();
      };
    } catch {
      localRenderer = createRenderer();
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    localRenderer = createRenderer();
  }
}

function setActions() {
  const active = loading || !!job || pending;
  $('save').disabled = !frame || active || saving;
  if (!active) {
    clearTimeout(busyTimer);
    busyTimer = null;
    $('busy').hidden = true;
  } else if (!busyTimer) {
    busyTimer = setTimeout(() => { $('busy').hidden = false; }, 240);
  }
}

function changed() {
  if (view === 'source') setView('matrix');
  schedule();
}

function schedule() {
  if (!source) return;
  pending = true;
  setActions();
  if (!scheduled && !job) {
    scheduled = true;
    requestAnimationFrame(startRender);
  }
}

function startRender() {
  scheduled = false;
  if (!pending || job) return;
  const { width, height, geometry } = outputDimensions();
  const task = { image:waitingImage, width, height, params:{ ...params } };
  waitingImage = null;
  pending = false;
  job = geometry;
  try {
    if (worker) worker.postMessage(task, task.image ? [task.image] : []);
    else rendered({ bits:localRenderer(task) });
  } catch (error) {
    rendered({ error });
  }
}

function rendered({ bits, error }) {
  const completed = job;
  job = null;
  if (pending) return schedule();
  if (error) {
    console.error(error);
    frame = null;
    art.hidden = true;
    toast('无法处理这张图片，请选择较小的输出尺寸后重试。');
  } else {
    if (frame && completed.width / completed.factor === frame.width / frame.factor &&
        completed.height / completed.factor === frame.height / frame.factor) {
      scale *= frame.factor / completed.factor;
    } else fitting = true;
    frame = { ...completed, bits };
    preview = null;
    art.hidden = false;
    layout();
  }
  setActions();
}

// Integrate dot coverage at fractional zoom. Ordinary point or linear sampling
// can lose entire dot rows and introduce moire that is absent in the output.
function downsample({ bits, width, height }, w, h) {
  const sums = new Float32Array(w * h);
  const sx = w / width, sy = h / height;
  const column = new Uint32Array(width), first = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    column[x] = Math.floor(x * w / width);
    first[x] = Math.min(sx, column[x] + 1 - x * sx);
  }
  const row = new Float32Array(w);
  for (let y = 0, p = 0; y < height; y++) {
    row.fill(0);
    for (let x = 0; x < width; x++, p++) {
      if (!bits[p]) continue;
      const left = column[x];
      row[left] += first[x];
      if (left + 1 < w) row[left + 1] += sx - first[x];
    }
    const top = Math.floor(y * h / height);
    const amount = Math.min(sy, top + 1 - y * sy);
    const o = top * w;
    for (let x = 0; x < w; x++) sums[o + x] += row[x] * amount;
    if (top + 1 < h && amount < sy) {
      for (let x = 0; x < w; x++) sums[o + w + x] += row[x] * (sy - amount);
    }
  }
  const values = new Uint8ClampedArray(sums.length);
  for (let i = 0; i < sums.length; i++) values[i] = sums[i] * 255;
  return values;
}

function paint() {
  if (!frame || !rect) return;
  const dpr = window.devicePixelRatio || 1;
  const left = frame.dot ? Math.max(0, Math.round(-rect.x * dpr)) : 0;
  const top = frame.dot ? Math.max(0, Math.round(-rect.y * dpr)) : 0;
  const w = frame.dot ? Math.min(Math.ceil(viewport.clientWidth*dpr), rect.pixelsWide-left)
    : Math.min(frame.width, rect.pixelsWide);
  const h = frame.dot ? Math.min(Math.ceil(viewport.clientHeight*dpr), rect.pixelsHigh-top)
    : Math.min(frame.height, rect.pixelsHigh);
  const ink = $('ink').value, paper = $('paper').value;
  const region = frame.dot ? [left,top,rect.pixelsWide,rect.pixelsHigh,dpr].join('/') : '';
  if (!preview || preview.w !== w || preview.h !== h || preview.region !== region) {
    const fullSize = !frame.dot && w === frame.width && h === frame.height;
    const values = frame.dot ? dotPreview(frame, w, h, left, top, rect.pixelsWide, rect.pixelsHigh)
      : fullSize ? frame.bits : downsample(frame, w, h);
    preview = { w, h, values, region, steps:fullSize ? 1 : 255 };
    result.width = w;
    result.height = h;
    Object.assign(result.style, frame.dot ? {
      left:left / dpr + 'px', top:top / dpr + 'px', width:w / dpr + 'px', height:h / dpr + 'px'
    } : { left:'', top:'', width:'', height:'' });
    result.style.imageRendering = fullSize ? 'pixelated' : 'auto';
  }
  if (preview.ink === ink && preview.paper === paper) return;
  const { values, steps } = preview;
  const rgb = hex => hex.slice(1).match(/../g).map(s => parseInt(s,16));
  const a = rgb(paper), b = rgb(ink);
  const lut = new Uint8ClampedArray(4 * (steps + 1));
  for (let i = 0; i <= steps; i++) {
    for (let c = 0; c < 3; c++) lut[4*i+c] = a[c] + (b[c] - a[c]) * i / steps;
    lut[4*i+3] = 255;
  }
  const colors = new Uint32Array(lut.buffer);
  const ctx = result.getContext('2d', { alpha:false });
  const image = ctx.createImageData(w,h);
  const pixels = new Uint32Array(image.data.buffer);
  for (let i = 0; i < pixels.length; i++) pixels[i] = colors[values[i]];
  ctx.putImageData(image, 0, 0);
  preview.ink = ink;
  preview.paper = paper;
}

function setView(value) {
  view = value;
  viewport.dataset.view = peeking ? 'source' : view;
  for (const button of document.querySelectorAll('button[data-view]')) {
    button.setAttribute('aria-pressed', button.dataset.view === viewport.dataset.view);
  }
}

function clip(value) {
  split = Math.max(0, Math.min(1, value));
  if (!rect) return;
  const left = Math.max(0, rect.x), top = Math.max(0, rect.y);
  const right = Math.min(viewport.clientWidth, rect.x + rect.w);
  const bottom = Math.min(viewport.clientHeight, rect.y + rect.h);
  const x = left + (right - left) * split;
  art.style.setProperty('--split', (x - rect.x) + 'px');
  Object.assign($('divider').style, { left:x + 'px', top:top + 'px', height:(bottom - top) + 'px' });
  $('divider').setAttribute('aria-valuenow', Math.round(split * 100));
}

const clamp = (v,extent) => Math.max(-extent, Math.min(v,extent));
function layout() {
  if (!frame) return;
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  if (!vw || !vh) return;
  const dpr = window.devicePixelRatio || 1;
  const snap = v => Math.round(v * dpr) / dpr;
  const margin = vw < 600 ? 16 : Math.max(28, vw * 0.046);
  fitScale = Math.max(.001, Math.min((vw - 2 * margin) / frame.width, (vh - 24) / frame.height, 16));
  // Align the repeating 8-pixel reference tile to whole device pixels when
  // close to a fit. This prevents beat patterns in large flat areas.
  const limit = Math.min((vw - 24) / frame.width, (vh - 16) / frame.height, fitScale * 1.025);
  for (const period of [8 * frame.factor, 16 * frame.factor]) {
    const aligned = Math.floor(limit * period * dpr) / (period * dpr);
    if (aligned >= .905 * fitScale) { fitScale = aligned; break; }
  }
  if (fitting) { scale = fitScale; dx = dy = 0; }
  const pixelsWide = Math.max(1, Math.round(frame.width * scale * dpr));
  const pixelsHigh = Math.max(1, Math.round(frame.height * scale * dpr));
  const w = pixelsWide / dpr, h = pixelsHigh / dpr;
  const maxX = Math.max(0, (w - vw) / 2), maxY = Math.max(0, (h - vh) / 2);
  dx = clamp(dx, maxX);
  dy = clamp(dy, maxY);
  const x = snap((vw - w) / 2 + dx), y = snap((vh - h) / 2 + dy);
  rect = { x,y,w,h,pixelsWide,pixelsHigh };
  viewport.classList.toggle('pannable', !!(maxX || maxY));
  Object.assign(art.style, { width:w+'px', height:h+'px', left:x+'px', top:y+'px' });
  $('percent').textContent = (scale < .1 ? (scale * 100).toFixed(1) : Math.round(scale * 100)) + '%';
  $('minus').disabled = scale <= Math.min(.05, fitScale);
  $('plus').disabled = scale >= 32;
  clip(split);
  paint();
}

function zoom(requested, cx = 0, cy = 0) {
  if (!frame) return;
  fitting = !requested;
  const next = Math.min(32, Math.max(Math.min(.05, fitScale), requested || fitScale));
  dx = cx - (cx - dx) * next / scale;
  dy = cy - (cy - dy) * next / scale;
  scale = next;
  layout();
}

function zoomStep(direction) {
  const stops = [.05,.1,.125,.16,.2,.25,1/3,.5,2/3,.75,1,1.25,1.5,2,3,4,6,8,12,16,24,32,fitScale].sort((a,b)=>a-b);
  if (direction < 0) stops.reverse();
  zoom(stops.find(v => (v - scale) * direction > .001) || scale);
}

function moveSplit(e) {
  const pos = viewport.getBoundingClientRect();
  const left = Math.max(0, rect.x), right = Math.min(pos.width, rect.x + rect.w);
  clip((e.clientX - pos.left - left) / (right - left));
}

function focusMode(value) {
  document.body.classList.toggle('focus', value);
  $('expand').setAttribute('aria-pressed', value);
  $('expand').title = value ? '退出全屏 (Esc)' : '全屏预览 (F)';
  $('expand').setAttribute('aria-label', value ? '退出全屏' : '全屏预览');
  layout();
}

async function toggleFocus() {
  if (document.body.classList.contains('focus')) {
    focusMode(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  } else {
    focusMode(true);
    // The CSS focus view also works when the host disallows the fullscreen API.
    try { await document.documentElement.requestFullscreen?.(); } catch {}
  }
}

async function loadImage(file) {
  const id = ++loadId;
  loading = true;
  setActions();
  let url;
  try {
    const image = new Image();
    if (file) {
      if (file.type && !file.type.startsWith('image/')) throw new Error('Not an image');
      url = URL.createObjectURL(file);
    }
    image.src = url || $('sample').src;
    image.alt = '原图';
    image.draggable = false;
    await image.decode();
    if (id !== loadId) return;
    const bitmap = worker ? await createImageBitmap(image) : image;
    if (id !== loadId) { bitmap.close?.(); return; }
    const width = bitmap.width, height = bitmap.height;
    if (!width || !height) throw new Error('Empty image');
    const name = file ? file.name || 'image.png' : 'Moonrise.webp';
    if (source?.url) URL.revokeObjectURL(source.url);
    source = { width, height, name, url, element:image };
    url = undefined;
    $('original').replaceChildren(image);
    $('filename').textContent = name;
    $('replace').title = name + ' · 点击更换图片，也可以直接拖入或粘贴';
    $('example').hidden = !!file;
    $('dimensions').textContent = width + ' × ' + height + ' px';
    const thumb = $('thumb'), ctx = thumb.getContext('2d');
    ctx.clearRect(0,0,thumb.width,thumb.height);
    ctx.imageSmoothingQuality = 'high';
    const s = Math.max(thumb.width / width, thumb.height / height);
    ctx.drawImage(image, (thumb.width - width*s)/2, (thumb.height - height*s)/2, width*s, height*s);
    if (!file) resetControls();
    if (outputDimensions().limited) toast('原图较大，已按比例调整到安全输出尺寸。');
    fitting = true;
    split = .5;
    setView('matrix');
    art.hidden = true;
    waitingImage?.close?.();
    waitingImage = bitmap;
    schedule();
  } catch {
    if (id === loadId) toast('无法读取图片，请使用浏览器支持的 PNG、JPG 或 WebP 图片。');
  } finally {
    if (url) URL.revokeObjectURL(url);
    if (id === loadId) { loading = false; setActions(); }
  }
}

async function download() {
  if ($('save').disabled) return;
  saving = true;
  setActions();
  const filename = source.name.replace(/\.[^.]*$/, '') + '-dot.png';
  try {
    const blob = await encodePNG(frame, $('ink').value, $('paper').value);
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('已生成 ' + filename);
  } catch (error) {
    console.error(error);
    toast('导出失败，请尝试较小的尺寸或使用新版 Edge 或 Chrome。');
  } finally {
    saving = false;
    setActions();
  }
}

$('open').onclick = $('replace').onclick = () => $('file').click();
$('file').onchange = () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (file) loadImage(file);
};
$('save').onclick = download;
$('help').onclick = () => {
  $('license').open = false;
  $('guide').showModal();
  $('guide').scrollTop = 0;
};
$('close').onclick = () => $('guide').close();
$('demo').onclick = () => { $('guide').close(); loadImage(); };
$('guide').onclick = e => {
  if (e.target !== $('guide')) return;
  const r = $('guide').getBoundingClientRect();
  if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) $('guide').close();
};

document.addEventListener('dragover', e => {
  e.preventDefault();
  if (e.dataTransfer.types.includes('Files')) {
    e.dataTransfer.dropEffect = 'copy';
    $('drop').hidden = false;
  }
});
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) $('drop').hidden = true;
});
document.addEventListener('drop', e => {
  e.preventDefault();
  $('drop').hidden = true;
  const files = Array.from(e.dataTransfer.files);
  if (files.length) loadImage(files.find(f => f.type.startsWith('image/')) || files[0]);
});
document.addEventListener('paste', e => {
  const file = Array.from(e.clipboardData.files).find(f => f.type.startsWith('image/'));
  if (file) {
    e.preventDefault();
    loadImage(file);
  }
});

$('resolution').onchange = changed;
$('ink').oninput = $('paper').oninput = () => setColors($('ink').value, $('paper').value);
$('invert').onclick = () => setColors($('paper').value, $('ink').value);
$('reset').onclick = () => { resetControls(); fitting = true; changed(); };
document.querySelectorAll('button[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
$('plus').onclick = () => zoomStep(1);
$('minus').onclick = () => zoomStep(-1);
$('fit').onclick = () => zoom();
$('percent').onclick = () => zoom(scale === 1 ? 0 : 1);
$('expand').onclick = toggleFocus;
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) focusMode(false);
});
viewport.addEventListener('wheel', e => {
  if (!frame || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  const bounds = viewport.getBoundingClientRect();
  const factor = Math.exp(-clamp(e.deltaY * (e.deltaMode ? 32 : 1), 160) * .002);
  zoom(scale * factor, e.clientX - bounds.left - bounds.width/2, e.clientY - bounds.top - bounds.height/2);
}, { passive:false });

viewport.onpointerdown = e => {
  if (e.button !== 0 || !frame || drag) return;
  const divider = $('divider').contains(e.target);
  if (!divider && !viewport.classList.contains('pannable')) return;
  drag = { id:e.pointerId, divider, x:e.clientX-dx, y:e.clientY-dy };
  viewport.setPointerCapture(e.pointerId);
  if (divider) moveSplit(e);
  else viewport.classList.add('dragging');
};

viewport.onpointermove = e => {
  if (!drag || drag.id !== e.pointerId) return;
  if (drag.divider) return moveSplit(e);
  dx = e.clientX - drag.x;
  dy = e.clientY - drag.y;
  layout();
};
viewport.onlostpointercapture = () => {
  drag = null;
  viewport.classList.remove('dragging');
};
$('divider').onkeydown = e => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    clip(split + (e.key === 'ArrowRight' ? .02 : -.02));
  }
};

function stopPeek() {
  if (peeking) { peeking = false; setView(view); }
}
window.addEventListener('blur', stopPeek);
window.addEventListener('keyup', e => { if (e.code === 'Space') stopPeek(); });
window.addEventListener('keydown', e => {
  if ($('guide').open || e.altKey || e.ctrlKey || e.metaKey || e.target.matches('input[type=number],select')) return;
  if (e.code === 'Space') {
    if (e.target.matches('button:focus-visible') && !peeking && !e.repeat) return;
    e.preventDefault();
    if (!e.repeat) { peeking = true; setView(view); }
    return;
  }
  if (e.repeat) return;
  switch (e.key.toLowerCase()) {
    case 'escape': if (document.body.classList.contains('focus')) toggleFocus(); break;
    case 'f': toggleFocus(); break;
    case 'i': $('invert').click(); break;
    case '0': zoom(); break;
    case '1': zoom(1); break;
    case '-': zoomStep(-1); break;
    case '+': case '=': zoomStep(1); break;
  }
});

buildControls();
resetControls();
setupRenderer();
new ResizeObserver(layout).observe(viewport);
loadImage();
