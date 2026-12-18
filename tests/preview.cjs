const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');
const {mkdirSync} = require('node:fs');

(async() => {
  mkdirSync('tmp', {recursive:true});
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const p = await browser.newPage({viewport:{width:1440,height:900}});
    p.on('pageerror',e=>console.log('ERROR:',e));
    p.on('console',msg=>{if (msg.type()==='error')console.log(msg.text())});
    await p.goto(pathToFileURL(resolve('index.html')).href);
    await p.waitForFunction(()=>!document.getElementById('save').disabled,null,{timeout:6000}).catch(()=>console.log('initialization failed'));
    // Capture the same portion of the live canvas at the same apparent scale.
    await p.click('#percent');
    for (let i=0;i<3;i++) await p.click('#plus');
    const samples=[];
    for (const corner of [0,1,2]) {
      await p.click('[data-corner="'+corner+'"]');
      await p.waitForFunction(()=>!document.getElementById('save').disabled);
      await p.mouse.move(0,0);
      const art=await p.locator('#art').boundingBox();
      const clip={x:art.x+art.width/2-112,y:art.y+art.height/2-64,width:224,height:128};
      samples.push(await p.screenshot({clip}));
    }
    const details=await browser.newPage({viewport:{width:736,height:196}});
    const labels=['直角','轻微 · 默认','明显'];
    await details.setContent(`<body style="background:#191a1d;color:#eee;display:flex;gap:16px;margin:16px;text-align:center;font:15px/36px Microsoft YaHei,sans-serif">
      ${labels.map((label,i)=>`<div style="color:${i===1?'#c4f96a':'#e2e3e6'}">${label}<img style="display:block" src="data:image/png;base64,${samples[i].toString('base64')}"></div>`).join('')}</body>`);
    await details.screenshot({path:'tmp/corner-comparison.png'});
    await details.close();
    await p.click('#reset');
    await p.waitForFunction(()=>!document.getElementById('save').disabled);
    await p.mouse.move(0,0);
    for (const [width,height] of [[1440,900],[1366,768],[1280,720],[1280,800],[1536,864],[1024,768],[390,844],[320,650],[1920,1080]]) {
      await p.setViewportSize({width,height});
      await p.waitForTimeout(120);
      console.log(width,height,await p.evaluate(()=>{
        const info = s=>{const el=document.querySelector(s);return [el.offsetWidth,el.offsetHeight,el.scrollHeight].join('/')};
        return [info('aside'),info('#art'),document.body.scrollWidth,document.body.scrollHeight,document.querySelector('#percent').textContent];
      }));
      await p.screenshot({path:'tmp/screen-'+width+'-'+height+'.png',fullPage:true});
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
