// Write the actual output grid, independent of zoom level, monitor and preview.
async function encodePNG(frame, ink, paper) {
  const { bits, width, height, dot } = frame;
  const crcTable = Uint32Array.from({ length: 256 }, (_, k) => {
    for (let i = 0; i < 8; i++) k = (k & 1) ? (k >>> 1) ^ 0xedb88320 : k >>> 1;
    return k;
  });
  function chunk(name, data) {
    const output = new Uint8Array(data.length + 12);
    const view = new DataView(output.buffer);
    view.setUint32(0, data.length);
    output.set(new TextEncoder().encode(name), 4);
    output.set(data, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < output.length - 4; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ output[i]) & 255];
    }
    view.setUint32(output.length - 4, crc ^ 0xffffffff);
    return output;
  }

  const black = '#000000', white = '#ffffff';
  const inverted = ink === black && paper === white;
  const grayscale = inverted || (ink === white && paper === black);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 1;
  header[9] = grayscale ? 0 : 3;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header)
  ];
  if (!grayscale) {
    const rgb = hex => hex.slice(1).match(/../g).map(s => parseInt(s, 16));
    parts.push(chunk('PLTE', Uint8Array.from([...rgb(paper), ...rgb(ink)])));
  }

  const stride = 1 + Math.ceil(width / 8);
  const raw = new Uint8Array(stride * height);
  if (dot) {
    // Pack the enlarged dots directly into the 1-bit scanlines.
    dotBands(frame, 0, height, (top, bottom, inset, offset) => {
      const start = top * stride + 1;
      for (let x = 0, i = offset; x < width; x += dot.side, i += dot.size) {
        if (!bits[i]) continue;
        const end = Math.min(width, x + dot.side - inset);
        for (let p = x + inset; p < end; p++) raw[start + (p >> 3)] |= 128 >> (p & 7);
      }
      if (inverted) {
        for (let i = start; i < start + stride - 1; i++) raw[i] ^= 255;
        if (width & 7) raw[start + stride - 2] &= 255 << (8 - (width & 7));
      }
      for (let y = top + 1; y < bottom; y++) {
        raw.copyWithin(y * stride + 1, start, start + stride - 1);
      }
    });
  } else {
    for (let y = 0, i = 0; y < height; y++) {
      const start = y * stride + 1; // filter byte 0
      for (let x = 0; x < width; x++, i++) {
        raw[start + (x >> 3)] |= (bits[i] ^ Number(inverted)) << (7 - (x & 7));
      }
    }
  }
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  parts.push(chunk('IDAT', compressed), chunk('IEND', new Uint8Array()));
  return new Blob(parts, { type: 'image/png' });
}
