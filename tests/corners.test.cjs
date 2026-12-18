const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { inflateSync } = require('node:zlib');
const { join } = require('node:path');

const code = ['corners.js','png.js'].map(file => readFileSync(join(__dirname,'../src',file),'utf8')).join('\n');
const { dotGeometry, dotPreview, encodePNG } = new Function(code + '\nreturn { dotGeometry, dotPreview, encodePNG };')();

test('small square dots gain enough pixels for a cut, straight and round keep original dimensions', () => {
  const square = { size:2, mode:'ordered', corner:1 };
  const g = dotGeometry(1200,800,square);
  assert.equal(g.factor,4);
  assert.equal(g.dot.side,8);
  assert.equal(g.dot.cut,1);
  assert.equal(dotGeometry(1200,800,{ ...square, corner:2 }).dot.cut,2);
  assert.equal(dotGeometry(1200,800,{ ...square, mode:'round' }).factor,1);
  assert.equal(dotGeometry(1200,800,{ ...square, corner:0 }).factor,1);
  assert.equal(dotGeometry(1200,800,{ ...square, size:8 }).factor,1);
  assert.equal(dotGeometry(8192,3000,{ ...square, size:1 }).maxCorner,0);
  assert.equal(dotGeometry(8192,3000,{ ...square, size:2 }).maxCorner,1);
  assert.equal(dotGeometry(8192,3000,{ ...square, size:3 }).maxCorner,2);
});

test('preview and packed pixels match for cut squares, odd crop edges, inversion and color', async () => {
  const stride = 31, rows = 19;
  for (const size of [1,2,3,4,5,8,11,12]) for (const corner of [1,2]) {
    const bits = Uint8Array.from({ length:stride*rows }, (_,p) =>
      (Math.floor((p%stride)/size)+Math.floor(p/stride/size))%2 === 0 ? 1 : 0);
    const frame = { bits, ...dotGeometry(stride,rows,{size,corner,mode:'diffuse'}) };
    const { width, height, factor, dot } = frame;
    const preview = dotPreview(frame,width,height,0,0,width,height);
    const crop = dotPreview(frame,9,6,5,3,width,height);
    const zoom = dotPreview(frame,18,12,10,6,width*2,height*2);
    for (let y=0; y<6; y++) for (let x=0; x<9; x++) {
      const expected = preview[(y+3)*width+x+5];
      assert.equal(crop[y*9+x],expected);
      assert.equal(zoom[2*y*18+2*x],expected);
    }
    for (const [ink,paper,invert] of [['#ffffff','#000000',0],['#000000','#ffffff',1],['#aabbcc','#001122',0]]) {
      const png = Buffer.from(await (await encodePNG(frame,ink,paper)).arrayBuffer());
      assert.equal(png[24],1);
      const pos = png.indexOf('IDAT');
      const raw = inflateSync(png.subarray(pos+4,pos+4+png.readUInt32BE(pos-4)));
      for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
        const dx = Math.min(x%dot.side, dot.side-1-x%dot.side);
        const dy = Math.min(y%dot.side, dot.side-1-y%dot.side);
        const expected = dx+dy < dot.cut ? 0 : bits[Math.floor(y/factor)*stride+Math.floor(x/factor)];
        const offset = y*(Math.ceil(width/8)+1)+1+(x>>3);
        assert.equal((raw[offset]>>(7-(x&7)))&1,expected^invert);
        assert.equal(preview[y*width+x],expected*255);
      }
    }
  }
});

test('fractional zoom retains the covered area of a dot', () => {
  for (const corner of [1,2]) {
    const frame = { bits:new Uint8Array(4).fill(1), ...dotGeometry(2,2,{size:2,mode:'ordered',corner}) };
    for (const [w,h] of [[1,1],[3,4],[9,11]]) {
      const coverage = dotPreview(frame,w,h,0,0,w,h);
      const average = coverage.reduce((a,b)=>a+b,0)/(w*h*255);
      assert.ok(Math.abs(average-(corner===1 ? 60 : 52)/64)<.002);
    }
  }
});
