const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { inflateSync } = require('node:zlib');
const { join } = require('node:path');

function load(file, fn) {
  const code = readFileSync(join(__dirname, '../src', file), 'utf8');
  return new Function(code + '\nreturn ' + fn)();
}

const dither = load('dither.js', 'createDither')();
const encodePNG = load('png.js', 'encodePNG');
const defaults = { mode:'ordered', size:2, brightness:0, contrast:0, density:56 };

function solid(luma, width = 8, height = 8, params = {}, alpha = 255) {
  const settings = { ...defaults, ...params };
  const source = new Uint8ClampedArray(width * height * 4).fill(luma);
  for (let i = 3; i < source.length; i += 4) source[i] = alpha;
  const size = settings.mode === 'round' ? 1 : settings.size;
  return dither.render(dither.sample(source, width, height, size), settings);
}

test('reference tiles, in growing order, normalized for the vertical crop', () => {
  const coords = [[0,0],[2,2],[2,0],[0,2],[1,1],[3,3],[3,1],[1,3],[1,0]];
  const expected = new Uint8Array(64);
  for (let dots = 1; dots <= coords.length; dots++) {
    const [x,y] = coords[dots - 1];
    const offset = y * 16 + x * 2;
    expected[offset] = expected[offset + 1] = expected[offset + 8] = expected[offset + 9] = 1;
    const gray = Math.min(255, Math.round(255 * dots / (16 * 0.56)));
    assert.deepEqual(solid(gray), expected);
  }
});

test('all modes preserve extremes, transparency and partial edge squares', () => {
  for (const mode of ['ordered','diffuse','round']) {
    const opts = { mode, density:100, size:3 };
    assert.ok(solid(0, 19, 13, opts).every(v => v === 0));
    assert.ok(solid(255, 19, 13, opts).every(v => v === 1));
    assert.ok(solid(255, 19, 13, { ...opts, brightness:100 }, 0).every(v => v === 0));
    const gray = solid(128, 257, 251, opts);
    assert.ok(Math.abs(gray.reduce((a,b) => a+b) / gray.length - 0.5) < 0.04);
  }
});

test('the final partial column is sampled independently', () => {
  const px = Uint8Array.of(0,0,0,255, 0,0,0,255, 255,255,255,255);
  const grid = dither.sample(px, 3, 1, 2);
  assert.deepEqual(Array.from(grid.gray), [0,255]);
  assert.deepEqual(dither.render(grid, { ...defaults, density:100 }), Uint8Array.of(0,0,1));
});

test('1-bit PNG rows, bit order, black/white inversion and palette', async () => {
  const frame = { bits:solid(100,13,7), width:13, height:7 };
  for (const [ink,paper,kind,flip] of [
    ['#ffffff','#000000',0,0], ['#000000','#ffffff',0,1], ['#ff6600','#010203',3,0]
  ]) {
    const file = Buffer.from(await (await encodePNG(frame, ink, paper)).arrayBuffer());
    assert.equal(file.readUInt32BE(16),13);
    assert.equal(file.readUInt32BE(20),7);
    assert.equal(file[24],1);
    assert.equal(file[25],kind);
    if (kind) assert.equal(file.subarray(41,47).toString('hex'), '010203ff6600');
    let pos = file.indexOf('IDAT');
    const raw = inflateSync(file.subarray(pos+4,pos+4+file.readUInt32BE(pos-4)));
    assert.equal(raw.length,3*7);
    for (let y=0; y<7; y++) {
      assert.equal(raw[3*y],0);
      for (let x=0; x<13; x++) {
        assert.equal((raw[3*y+1+(x>>3)] >> (7-(x&7))) & 1, frame.bits[y*13+x] ^ flip);
      }
    }
  }
});
