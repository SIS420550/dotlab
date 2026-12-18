// The same functions run in the page (mode thumbnails) and in the render worker.
function createDither() {
  const bayer = [
     0,  8,  2, 10,
    12,  4, 14,  6,
     3, 11,  1,  9,
    15,  7, 13,  5
  ];
  const screens = new Map();

  // Rank distances from the two centers of a repeating 45-degree halftone cell.
  function roundScreen(size) {
    const n = size * 8;
    if (screens.has(n)) return screens.get(n);
    const points = Array.from({ length: n * n }, (_, i) => {
      const x = Math.abs(i % n + 0.5 - n / 2);
      const y = Math.abs(Math.floor(i / n) + 0.5 - n / 2);
      return { i, r: Math.min(x*x + y*y, (n/2 - x)**2 + (n/2 - y)**2) };
    }).sort((a, b) => a.r - b.r);
    const screen = new Float32Array(n * n);
    for (let k = 0; k < points.length;) {
      let end = k + 1;
      while (end < points.length && points[end].r === points[k].r) end++;
      const t = (k + end) / (2 * points.length);
      while (k < end) screen[points[k++].i] = t;
    }
    screens.set(n, screen);
    return screen;
  }

  // One value per square, including partial squares on the right and bottom.
  // Average unpremultiplied luminance weighted by opacity. Keep alpha separate
  // so increasing exposure never fills transparent regions with dots.
  function sample(pixels, width, height, size) {
    const cols = Math.ceil(width / size);
    const rows = Math.ceil(height / size);
    const gray = new Uint8Array(cols * rows);
    const alpha = new Uint8Array(gray.length);
    let i = 0;
    for (let y = 0; y < height; y += size) {
      const bottom = Math.min(y + size, height);
      for (let x = 0; x < width; x += size) {
        const right = Math.min(x + size, width);
        let sum = 0, opacity = 0;
        for (let v = y; v < bottom; v++) {
          let p = (v * width + x) * 4;
          for (let u = x; u < right; u++, p += 4) {
            const a = pixels[p + 3];
            opacity += a;
            sum += (54 * pixels[p] + 183 * pixels[p + 1] + 19 * pixels[p + 2]) * a;
          }
        }
        gray[i] = opacity ? Math.round(sum / (opacity * 256)) : 0;
        alpha[i++] = Math.round(opacity / ((right - x) * (bottom - y)));
      }
    }
    return { gray, alpha, width, height, size, cols, rows };
  }

  function render(grid, { mode, size, brightness, contrast, density }) {
    const { gray, alpha, width, height, cols, rows } = grid;
    const gain = contrast > 0 ? 103 / (103 - contrast) : 1 + contrast / 100;
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const luma = (i / 255 - 0.5) * gain + 0.5 + brightness / 100;
      curve[i] = Math.min(1, Math.max(0, luma)) * density / (100 * 255);
    }
    const bits = new Uint8Array(width * height);
    if (mode === 'round') {
      const screen = roundScreen(size);
      const n = size * 8;
      for (let y = 0, i = 0; y < height; y++) {
        const row = (y % n) * n;
        for (let x = 0; x < width; x++, i++) {
          bits[i] = curve[gray[i]] * alpha[i] >= screen[row + x % n] ? 1 : 0;
        }
      }
      return bits;
    }

    const diffuse = mode === 'diffuse';
    // Two guard cells let error diffuse off either edge without wrapping.
    let current = new Float32Array(cols + 2);
    let next = new Float32Array(cols + 2);
    for (let y = 0; y < rows; y++) {
      const dir = diffuse && (y & 1) ? -1 : 1;
      const start = dir === 1 ? 0 : cols - 1;
      const line = y * size * width;
      for (let x = start; x >= 0 && x < cols; x += dir) {
        const i = y * cols + x;
        const tone = curve[gray[i]] * alpha[i];
        let on;
        if (diffuse) {
          const p = x + 1;
          const value = alpha[i] ? tone + current[p] : 0;
          on = value >= 0.5;
          const error = (value - Number(on)) / 16;
          current[p + dir] += 7 * error;
          next[p - dir] += 3 * error;
          next[p] += 5 * error;
          next[p + dir] += error;
        } else {
          on = tone * 16 >= bayer[(y & 3) * 4 + (x & 3)] + 0.5;
        }
        if (on) {
          const offset = x * size;
          if (size === 1) bits[line + x] = 1;
          else bits.fill(1, line + offset, line + Math.min(offset + size, width));
        }
      }
      const bottom = Math.min(height - y * size, size);
      for (let j = 1; j < bottom; j++) {
        bits.copyWithin(line + j * width, line, line + width);
      }
      if (diffuse) {
        [current, next] = [next, current];
        next.fill(0);
      }
    }
    return bits;
  }

  return { sample, render };
}

function createRenderer() {
  const dither = createDither();
  let source, grid;

  return function renderFrame({ image, width, height, params }) {
    if (image) {
      source?.close?.();
      source = image;
      grid = null;
    }
    const size = params.mode === 'round' ? 1 : params.size;
    if (!grid || grid.width !== width || grid.height !== height || grid.size !== size) {
      const canvas = typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(width, height) : document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      canvas.width = canvas.height = 1;
      grid = dither.sample(pixels, width, height, size);
    }
    return dither.render(grid, params);
  };
}

function runRenderer() {
  const renderFrame = createRenderer();
  self.onmessage = ({ data }) => {
    try {
      const bits = renderFrame(data);
      self.postMessage({ bits }, [bits.buffer]);
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  };
}
