// Optional end-to-end check. Requires Playwright with Edge, and pngjs.
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');

function fixture(width, height, value = 56) {
  const png = new PNG({ width, height });
  png.data.fill(value);
  for (let i = 3; i < png.data.length; i+=4) png.data[i] = 255;
  return PNG.sync.write(png);
}

async function test() {
  const browser = await chromium.launch({channel:'msedge', headless:true});
  mkdirSync('tmp',{recursive:true});
  const page = await browser.newPage({viewport:{width:1440, height:900},acceptDownloads:true});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
  page.on('request',e=>{if(e.url().startsWith('http'))errors.push(e.url())});
  page.setDefaultTimeout(6000);
  const ready = () => page.waitForFunction(()=>!document.getElementById('save').disabled);
  const click = async s => { await page.click(s); await ready(); };
  const url = pathToFileURL(resolve('index.html')).href;
  async function download() {
    await ready();
    const event = page.waitForEvent('download');
    await page.click('#save');
    const file = await event;
    const data = readFileSync(await file.path());
    assert.equal(data[24],1);
    const {width,height,data:pixels} = PNG.sync.read(data, {checkCRC:true});
    return {name:file.suggestedFilename(),data,width,height,pixels};
  }
  try {
    await page.goto(url);
    await ready();
    const demo = await download();
    assert.equal(demo.width,4800);
    assert.equal(demo.height,3200);
    assert.equal(await page.textContent('#output-dim'),'4800 × 3200 px');
    assert.equal(await page.getAttribute('[data-corner="1"]','aria-pressed'),'true');
    assert.equal(demo.data[25],0);
    assert.equal(demo.name,'Moonrise-dot.png');
    writeFileSync('tmp/Moonrise-dot.png',demo.data);
    console.log('Initial 1-bit download',demo.name,demo.width,demo.height,demo.data.length);
    await click('button[data-view=source]');
    assert.ok(await page.isVisible('#original'));
    await click('button[data-view=compare]');
    const bar = await page.locator('#divider').boundingBox();
    await page.mouse.move(bar.x+bar.width/2,bar.y+bar.height/2);
    await page.mouse.down();
    await page.mouse.move(bar.x-180,bar.y+100,{steps:10});
    await page.mouse.up();
    assert.ok(Number(await page.getAttribute('#divider','aria-valuenow'))<40);
    await page.screenshot({path:'tmp/compare.png'});
    await page.keyboard.down('Space');
    assert.equal(await page.getAttribute('#viewport','data-view'),'source');
    await page.keyboard.up('Space');
    assert.equal(await page.getAttribute('#viewport','data-view'),'compare');
    await click('#percent');
    assert.equal(await page.textContent('#percent'),'100%');
    const before = await page.locator('#art').boundingBox();
    await page.mouse.move(540,390);
    await page.mouse.down();
    await page.mouse.move(640,480,{steps:5});
    await page.mouse.up();
    const after = await page.locator('#art').boundingBox();
    assert.ok(before.x !== after.x);
    assert.deepEqual((await download()).data,demo.data);
    await click('#fit');
    await click('#expand');
    await page.waitForFunction(()=>document.body.classList.contains('focus'));
    await click('#expand');
    await page.waitForFunction(()=>!document.body.classList.contains('focus'));
    console.log('Views, space, comparison drag, zoom/pan, fullscreen and export independence passed');
    await click('button[data-view=matrix]');
    await click('#percent');
    await page.screenshot({path:'tmp/zoomed-corners.png'});
    await click('[data-corner="2"]');
    const stronger = await download();
    assert.equal(stronger.width,4800);
    assert.notDeepEqual(stronger.data,demo.data);
    await click('[data-corner="0"]');
    const straight = await download();
    assert.equal(straight.width,1200);
    assert.equal(straight.height,800);
    assert.equal(await page.textContent('#output-dim'),'1200 × 800 px');
    for (let y=0; y<demo.height; y++) {
      for (let x=0; x<demo.width; x++) {
        const on = straight.pixels[4*((y>>2)*straight.width+(x>>2))];
        const distance = Math.min(x%8,7-x%8)+Math.min(y%8,7-y%8);
        const p = 4*(y*demo.width+x);
        if (demo.pixels[p] !== (distance>=1 ? on : 0) ||
            stronger.pixels[p] !== (distance>=2 ? on : 0)) throw Error('Corner mismatch at '+x+','+y);
      }
    }
    await click('#reset');
    console.log('All 15,360,000 pixels of both chamfer strengths verified against straight dots');
    await page.selectOption('#resolution','3840');
    await page.fill('#size-value','1');
    await page.keyboard.press('Enter');
    await ready();
    assert.ok(await page.isDisabled('[data-corner="2"]'));
    assert.ok(await page.isDisabled('[data-corner="1"]'));
    assert.equal(await page.getAttribute('[data-corner="0"]','aria-pressed'),'true');
    await click('#reset');
    assert.ok(await page.isEnabled('[data-corner="2"]'));

    for (const mode of ['round','diffuse']) {
      await click('button[data-mode='+mode+']');
      const changed = await download();
      assert.equal(await page.isVisible('#corner-setting'),mode!=='round');
      assert.equal(changed.width,mode==='round'?1200:4800);
      assert.notDeepEqual(changed.data,demo.data);
      await page.screenshot({path:'tmp/'+mode+'.png'});
    }
    await click('#palettes button:nth-child(2)');
    const palette = await download();
    assert.equal(palette.data[25],3);
    await click('#invert');
    const inverted = await download();
    assert.notDeepEqual(inverted.pixels,palette.pixels);
    await click('#reset');
    assert.deepEqual((await download()).data,demo.data);
    console.log('Other modes, palette, swap and reset passed');

    const load = async (name,buffer, mimeType='image/png') => {
      await page.setInputFiles('#file',{name,mimeType,buffer});
      await page.waitForFunction(expected=>document.getElementById('filename').textContent===expected,name);
      await ready();
    };
    await load('wide.png',fixture(160,90));
    await page.selectOption('#resolution','3840');
    await page.fill('#size-value','1');
    await page.keyboard.press('Enter');
    await ready();
    assert.ok(await page.isDisabled('[data-corner="2"]'));
    assert.ok(await page.isEnabled('[data-corner="1"]'));
    await click('#reset');
    await click('[data-corner="0"]');
    await load('odd.png',fixture(53,37));
    assert.equal(await page.textContent('#output-dim'),'1200 × 838 px');
    await page.selectOption('#resolution','0');
    const small = await download();
    assert.equal(small.width,53);
    assert.equal(small.height,37);
    for(let y=0;y<37;y++)for(let x=0;x<53;x++){
      const on = (x%8<2 && y%8<2) || (x%8>=4 && x%8<6 && y%8>=4 && y%8<6);
      const i = 4*(53*y+x);
      assert.equal(small.pixels[i],on?255:0);
      assert.equal(small.pixels[i+1],small.pixels[i]);
      assert.equal(small.pixels[i+2],small.pixels[i]);
      assert.equal(small.pixels[i+3],255);
    }
    console.log('Odd photo import and every output pixel of a 2-dot ordered tile passed');
    await page.fill('#size-value','7');
    await page.keyboard.press('Enter');
    await ready();
    assert.equal(await page.inputValue('#size'),'7');
    await page.evaluate(()=>{
      for (const [id,value] of [['contrast',40],['brightness',5],['density',70],['size',1],['size',4]]) {
        const el=document.getElementById(id);
        el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }
    });
    await ready();
    assert.equal(await page.inputValue('#size-value'),'4');
    assert.notDeepEqual((await download()).pixels,small.pixels);
    await page.setInputFiles('#file',{name:'bad.png',mimeType:'image/png',buffer:Buffer.from('non-image')});
    await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('无法读取'));
    await ready();
    assert.equal(await page.textContent('#filename'),'odd.png');
    await click('#reset');
    await click('[data-corner="0"]');
    console.log('Numeric and rapid range changes, invalid image recovery passed');
    for(const event of ['drop','paste']){
      const data=fixture(80,123);
      await page.evaluate(({event,bytes})=>{
        const dt=new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)],event+'.png',{type:'image/png'}));
        document.dispatchEvent(event==='drop' ? new DragEvent('drop',{dataTransfer:dt}) : new ClipboardEvent('paste',{clipboardData:dt}));
      },{event,bytes:[...data]});
      await page.waitForFunction(which=>document.getElementById('filename').textContent===which+'.png',event);
      await ready();
      const portrait=await download();
      assert.equal(portrait.width,780);
      assert.equal(portrait.height,1200);
    }
    console.log('File drop, paste and portrait proportions passed');
    await load('Big.png',fixture(4001,3001,114));
    await page.selectOption('#resolution','0');
    const large = await download();
    assert.equal(large.width,4001);
    assert.equal(large.height,3001);
    await click('#help');
    assert.equal(await page.getAttribute('meta[name="author"]','content'),'SIS420550');
    assert.ok((await page.textContent('#license summary')).includes('SIS420550'));
    await click('#license summary');
    assert.ok(await page.isVisible('#license-text'));
    assert.equal(await page.textContent('#license-text'),readFileSync('LICENSE','utf8').trim().replaceAll('\r\n','\n'));
    await page.screenshot({path:'tmp/license.png'});
    await page.setViewportSize({width:360,height:740});
    assert.ok(await page.locator('#guide').evaluate(d => d.scrollWidth <= d.clientWidth));
    await page.screenshot({path:'tmp/license-mobile.png'});
    await page.locator('#license-text').evaluate(el => el.scrollTop = el.scrollHeight);
    assert.ok(await page.locator('#license-text').evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1));
    await page.click('#license summary');
    assert.ok(await page.isVisible('#demo'));
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1440,height:900});
    await click('#help');
    assert.ok(!await page.isVisible('#license-text'));
    console.log('Offline author and license match LICENSE, including mobile layout');
    await click('#demo');
    await page.waitForFunction(()=>document.getElementById('filename').textContent==='Moonrise.webp');
    assert.deepEqual((await download()).data,demo.data);
    console.log('12 MP import, original size and sample restore passed');
    assert.deepEqual(errors,[]);
    console.log('No external requests or browser errors');
  } catch (e) {
    console.error('Browser errors',errors);
    await page.screenshot({path:'tmp/failure.png'});
    throw e;
  } finally {
    await browser.close();
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
