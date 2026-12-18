// Keep the threshold grid unchanged. Extra samples give a small 1-bit square
// enough pixels to cut its corners without turning the whole dot gray.
function dotGeometry(width, height, { size, mode, corner }) {
  const max = Math.floor(Math.min(16384 / Math.max(width, height),
    Math.sqrt(134217728 / (width * height))));
  const factor = Math.min(Math.ceil(8 / size), max);
  const side = factor * size;
  const maxCorner = mode === 'round' || side < 4 ? 0 : side === 4 ? 1 : 2;
  const level = Math.min(corner, maxCorner);
  if (!level) return { width, height, factor:1, maxCorner };
  const cut = level === 1 ? Math.max(1, Math.round(side * .15)) : Math.max(2, Math.round(side * .28));
  return { width:width * factor, height:height * factor, factor, maxCorner,
    dot:{ size, side, cut, stride:width } };
}

// Each horizontal band has one inset on both sides of every active cell.
// Share this exact staircase between the on-screen preview and the PNG.
function dotBands({ height, dot }, from, to, visit) {
  const { side, cut, size, stride } = dot;
  const end = Math.min(height, to);
  for (let y = Math.max(0, from); y < end;) {
    const local = y % side;
    const inset = Math.max(0, cut - Math.min(local, side - 1 - local));
    const next = Math.min(end, y + (inset ? 1 : side - cut - local));
    visit(y, next, inset, Math.floor(y / side) * size * stride);
    y = next;
  }
}

// Integrate only the visible part of the bands at the current device scale.
// This also handles magnification without allocating a canvas at full PNG size.
function dotPreview(frame, w, h, left, top, totalW, totalH) {
  const { bits, dot, width, height } = frame;
  const { side, size } = dot;
  const sx = totalW / width, sy = totalH / height;
  const first = Math.floor(left / (side * sx));
  const last = Math.min(Math.ceil(width / side), Math.ceil((left+w) / (side * sx)));
  const sum = new Float32Array(w * h);
  const row = new Float32Array(w);
  dotBands(frame, Math.floor(top/sy), Math.ceil((top+h)/sy), (y0, y1, inset, offset) => {
    row.fill(0);
    for (let col = first; col < last; col++) {
      if (!bits[offset + col * size]) continue;
      const start = Math.max(0, (col * side + inset) * sx - left);
      const end = Math.min(w, ((col + 1) * side - inset) * sx - left);
      for (let x = Math.floor(start); x < end; x++) {
        row[x] += Math.min(x + 1, end) - Math.max(x, start);
      }
    }
    const start = Math.max(0, y0 * sy - top);
    const end = Math.min(h, y1 * sy - top);
    for (let y = Math.floor(start); y < end; y++) {
      const amount = Math.min(end, y + 1) - Math.max(start, y);
      const p = y * w;
      for (let x = 0; x < w; x++) sum[p + x] += amount * row[x];
    }
  });
  const values = new Uint8ClampedArray(sum.length);
  for (let i = 0; i < sum.length; i++) values[i] = sum[i] * 255;
  return values;
}
