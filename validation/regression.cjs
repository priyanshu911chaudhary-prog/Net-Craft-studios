'use strict';
const { chromium, devices } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');

const dist = path.resolve(process.argv[2] || 'dist');
const out = path.resolve(process.argv[3] || 'baseline-evidence');
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.webp':'image/webp','.json':'application/json'};
const checks = [], observations = {}, errors = [], failedRequests = [];
const framePattern = /\/assets\/(?:[1-9]\d{0,2})-[^/]+\.jpg$/i;
let browser, server, base, activeCheck = null;

async function check(name, fn) {
  activeCheck = name;
  try { await fn(); checks.push({name,status:'PASS'}); console.log('PASS:',name); }
  catch(e) { checks.push({name,status:'FAIL',error:String(e.message)}); console.log('FAIL:',name,'-',e.message); }
  finally { activeCheck = null; }
}
async function poll(fn, timeout=15000) {
  const end = Date.now()+timeout;
  let last;
  do { try { last=await fn(); if(last) return last; } catch(e){last=e.message;} await new Promise(r=>setTimeout(r,150)); } while(Date.now()<end);
  throw new Error('Condition not met within '+timeout+'ms; last='+String(last));
}
async function makePage(options,label) {
  const context=await browser.newContext(options);
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  const frames=new Set();
  const issued = new WeakMap();
  page.on('request',r=>{
    issued.set(r,{issuedOn:page.url(),issuedDuring:activeCheck,issuedAt:Date.now()});
    if(framePattern.test(new URL(r.url()).pathname)) frames.add(r.url());
  });
  page.on('pageerror',e=>errors.push({label,url:page.url(),error:e.message}));
  page.on('requestfailed',r=>{
    const start=issued.get(r);
    const issue={label,url:r.url(),error:r.failure()?.errorText,resourceType:r.resourceType(),issuedOn:start?.issuedOn,issuedDuring:start?.issuedDuring,failedOn:page.url(),failedDuring:activeCheck,elapsedMs:start?Date.now()-start.issuedAt:null};
    failedRequests.push(issue);
    console.log('REQUEST FAILURE TRACE:',JSON.stringify(issue));
  });
  page.on('response',r=>{if(r.status()>=400) failedRequests.push({label,url:r.url(),status:r.status(),pageUrl:page.url(),during:activeCheck});});
  return {context,page,frames};
}
async function open(page,route) {
  const r=await page.goto(base+route,{waitUntil:'domcontentloaded'});
  assert.equal(r.status(),200);
  await page.locator('nav').waitFor({state:'attached'});
}
// About route must be ready before deliberate navigation away. Never ignore request failures.
const previouslyAbortedAboutAssets = [
  "c-Dj4UtY9-.jpg",
  "b-DRSop5ZA.jpg",
  "e-BbFPGwoF.jpg",
  "atlassian_2024-logo_brandlogos.net_lqsq6-Vx9sMBB5.png",
  "cursor_code_editor-logo_brandlogos.net_rt3vi-vSJuFXD-.png",
  "paypal_2014-logo_brandlogos.net_r9meu-DT22E_yQ.png",
  "honda-logo_brandlogos.net_xhjei-CedLHh0Y.png",
  "google_photos_2025-logo_brandlogos.net_lxwt7-BXpvp1H9.png",
  "leetcode-logo_brandlogos.net_c4kgx-eeSeU5ll.png",
  "linkedin-logo-D-v2kiIr.png",
  "arcfox-logo_brandlogos.net_zhtz5-DROe1EWE.png",
  "replit-logo_brandlogos.net_afdxm-CMFJG2Ch.png",
  "youtube_2017-2024-logo_brandlogos.net_2nnlz-gMHh6yiY.png",
  "nike_just_do_it-logo_brandlogos.net_wp96x-CrVf-b1i.png",
  "facebook_2019-2023-logo_brandlogos.net_wgusz-B3cDhEP-.png"
];
async function waitAboutImages(page,label) {
  let last;
  try {
    await poll(async()=>{
      last=await page.evaluate(expected=>{
        const images=Array.from(document.images).map(img=>({url:img.currentSrc||img.src,ready:img.complete&&img.naturalWidth>0}));
        const matches=expected.map(name=>({name,ready:images.some(img=>{
          try { return new URL(img.url).pathname.endsWith('/'+name)&&img.ready; } catch {return false;}
        })}));
        return {route:location.pathname,ready:matches.filter(m=>m.ready).length,expected:expected.length,missing:matches.filter(m=>!m.ready).map(m=>m.name)};
      },previouslyAbortedAboutAssets);
      return last.route==='/about' && last.ready===last.expected;
    },45000);
    await page.waitForLoadState('networkidle',{timeout:30000});
  } finally {
    (observations.aboutImageReadiness??=[]).push({label,...last});
    console.log('ABOUT IMAGE READINESS:',label,JSON.stringify(last));
  }
}
async function waitHome(page,mobile=false) {
  await poll(()=>page.evaluate(()=>sessionStorage.getItem('home-loader-complete')==='1'),30000);
  if(mobile) {
    const button=page.getByRole('button',{name:'Continue Anyway'});
    if(await page.evaluate(()=>sessionStorage.getItem('mobile-overlay-dismissed')!=='1')) await button.click({timeout:15000});
  }
  await page.waitForTimeout(1800);
}
async function canvasSample(page) {
  return page.locator('canvas').evaluate(c=>{
    const tiny=document.createElement('canvas'); tiny.width=16; tiny.height=9;
    const ctx=tiny.getContext('2d'); ctx.drawImage(c,0,0,16,9);
    const p=ctx.getImageData(0,0,16,9).data;
    return p.some((v,i)=>i%4===3&&v>0)?Array.from(p).join(','):null;
  });
}
async function homeMetrics(page,frames,label) {
  // Request count includes requests issued, even if they have not completed.
  await page.waitForLoadState('networkidle',{timeout:15000}).catch(()=>{});
  const metrics=await page.evaluate(()=>{
    const resources=performance.getEntriesByType('resource');
    const hero=resources.filter(r=>/\/assets\/(?:[1-9]\d{0,2})-[^/]+\.jpg$/i.test(new URL(r.name).pathname));
    const sum=(items,key)=>items.reduce((n,r)=>n+(r[key]||0),0);
    return {completedHeroResources:hero.length,heroEncodedBodyBytes:sum(hero,'encodedBodySize'),heroTransferBytes:sum(hero,'transferSize'),allCompletedResourceTransferBytes:sum(resources,'transferSize'),viewportWidth:innerWidth,documentWidth:document.documentElement.scrollWidth};
  });
  observations[label]={heroRequestsIssued:frames.size,...metrics};
  console.log('METRIC:',label,JSON.stringify(observations[label]));
}
async function observeLoader(page) {
  await page.addInitScript(()=>{
    window.__loaderProbe=[];
    window.addEventListener('loaderComplete',()=>window.__loaderProbe.push({
      elapsedMs:Math.round(performance.now()),
      frameReady:Boolean(document.querySelector('canvas[data-hero-frame-ready="true"]')),
      sessionComplete:sessionStorage.getItem('home-loader-complete')==='1'
    }));
  });
}
async function delayedLoaderProbe(label,pattern,expectFrameReady) {
  const probe=await makePage({viewport:{width:800,height:900},deviceScaleFactor:1},'phase3d-delay-'+label);
  const page=probe.page;
  let release,held=false;
  const gate=new Promise(resolve=>{release=resolve;});
  try {
    await observeLoader(page);
    await page.route(pattern,async route=>{held=true;await gate;await route.continue();});
    await open(page,'/');
    await poll(()=>held,10000);
    // The intercepted response stays pending until we observe loaderComplete.
    await poll(()=>page.evaluate(()=>window.__loaderProbe.length===1),12000);
    const timing=await page.evaluate(()=>window.__loaderProbe[0]);
    assert.equal(timing.frameReady,expectFrameReady,JSON.stringify(timing));
    assert(timing.sessionComplete,'Session flag was not set');
    assert(timing.elapsedMs<10000,JSON.stringify(timing));
    observations['loaderDelay_'+label]=timing;
    console.log('LOADER DELAY:',label,JSON.stringify(timing));
    release();
    await poll(()=>page.evaluate(()=>Boolean(document.querySelector('canvas[data-hero-frame-ready="true"]'))),20000);
    await poll(()=>page.evaluate(()=>Array.from(document.images).every(img=>img.complete&&img.naturalWidth>0)),30000);
    await page.waitForLoadState('networkidle',{timeout:30000});
    assert.equal(await page.evaluate(()=>window.__loaderProbe.length),1);
    assert.equal(probe.frames.size,1);
  } finally {
    release();
    // Drain intercepted and ordinary requests before deliberate teardown.
    await page.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});
    await probe.context.close();
  }
}
async function main(){
  await fsp.access(path.join(dist,'index.html'));
  await fsp.mkdir(out,{recursive:true});
  // Local static SPA host with history fallback, equivalent to the project's _redirects rule.
  server=http.createServer(async(req,res)=>{
    try {
      const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      let target=path.resolve(dist,'.'+pathname);
      if(target!==dist&&!target.startsWith(dist+path.sep)){res.writeHead(403).end();return;}
      let info=await fsp.stat(target).catch(()=>null);
      if(!info?.isFile()) {
        if(path.extname(pathname)){res.writeHead(404).end();return;}
        target=path.join(dist,'index.html'); info=await fsp.stat(target);
      }
      res.writeHead(200,{'Content-Type':types[path.extname(target).toLowerCase()]||'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-store'});
      const stream=fs.createReadStream(target); stream.on('error',()=>res.destroy()); stream.pipe(res);
    }catch{if(!res.headersSent)res.writeHead(500);res.end();}
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening'); base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true});
  observations.browser=browser.version();
  console.log('BROWSER:',observations.browser,'HOST:',base);

  const desktop=await makePage({viewport:{width:1440,height:900},deviceScaleFactor:1},'desktop');
  const p=desktop.page;
  await check('Desktop home opens and preloader completes',async()=>{await open(p,'/');await waitHome(p);assert(await p.getByRole('heading',{name:'Design That Converts'}).isVisible());});
  await check('Desktop canvas draws a frame',async()=>{await poll(()=>canvasSample(p),20000);});
  await check('Desktop home has no horizontal document overflow',async()=>{assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));});
  await check('Desktop cold-home metrics collected',()=>homeMetrics(p,desktop.frames,'desktopColdHome'));
  await p.screenshot({path:path.join(out,'desktop-home.png'),timeout:15000}).catch(e=>console.log('Screenshot unavailable:',e.message));
  await check('Desktop canvas changes during pinned scroll',async()=>{
    const initial=await canvasSample(p); assert(initial);
    const end=await p.locator('canvas').evaluate(c=>{const pin=c.closest('.pin-spacer');return pin?pin.offsetHeight:0;});
    assert(end>900,'Hero pin spacer missing');
    await p.evaluate(y=>window.scrollTo(0,y),Math.round(end*0.65));
    await poll(async()=>{const s=await canvasSample(p);return s&&s!==initial;},20000);
  });
  await check('Seven project gallery entries are present',async()=>{
    for(const name of ['VELVET','SILLAGE','CROFT','AURUM','NOIR','BOTANICA','EMBER']) assert.equal(await p.getByText(name,{exact:true}).count(),1);
  });
  await check('Home reload retains completed preloader session',async()=>{await open(p,'/');assert.equal(await p.evaluate(()=>sessionStorage.getItem('home-loader-complete')),'1');await waitHome(p);});
  await check('Desktop custom cursor active',async()=>{await poll(()=>p.evaluate(()=>document.documentElement.classList.contains('custom-cursor-active')));});
  await check('Custom cursor responds to viewport resize',async()=>{
    await p.setViewportSize({width:800,height:900});
    await poll(()=>p.evaluate(()=>!document.documentElement.classList.contains('custom-cursor-active')));
    await p.setViewportSize({width:1440,height:900});
    await poll(()=>p.evaluate(()=>document.documentElement.classList.contains('custom-cursor-active')));
  });
  await check('Home to About via actual navbar transition',async()=>{
    await open(p,'/'); await waitHome(p);
    await p.locator('nav').getByRole('link',{name:'ABOUT',exact:true}).click();
    await p.waitForURL('**/about'); await p.getByText('Example Team Layout',{exact:true}).waitFor({state:'attached'});
    await waitAboutImages(p,'desktop-spa-about');
  });
  await check('Direct About route and three team cards',async()=>{await open(p,'/about');await p.getByText('Example Team Layout',{exact:true}).waitFor();assert.equal(await p.getByText('Marcus Sterling',{exact:false}).count(),1);assert.equal(await p.getByText('Julian Vance',{exact:false}).count(),1);assert.equal(await p.getByText('Elena Rostova',{exact:false}).count(),1);await waitAboutImages(p,'desktop-direct-about');});
  await check('Direct Contact route and live clock',async()=>{await open(p,'/contact');await p.getByText('Current Time',{exact:true}).waitFor();const clock=p.getByText(/\d{2}:\d{2}:\d{2}/).first();await clock.waitFor();const a=await clock.innerText();await poll(async()=>await clock.innerText()!==a,5000);});
  await check('Direct Portal route, back/forward, optional phone and completion',async()=>{
    await open(p,'/portal');await p.locator('#name').fill('Browser Test');await p.getByRole('button',{name:'OK',exact:true}).click();
    await p.locator('#email').fill('test@example.invalid');await p.getByRole('button',{name:'Back',exact:true}).click();
    await p.locator('#name').waitFor();assert.equal(await p.locator('#name').inputValue(),'Browser Test');
    await p.getByRole('button',{name:'OK',exact:true}).click();await p.locator('#email').waitFor();assert.equal(await p.locator('#email').inputValue(),'test@example.invalid');
    await p.getByRole('button',{name:'OK',exact:true}).click();await p.locator('#phone').waitFor();await p.getByRole('button',{name:'OK',exact:true}).click();
    await p.locator('#project').fill('Synthetic browser test');await p.getByRole('button',{name:'OK',exact:true}).click();await p.getByText('Thank you!',{exact:true}).waitFor();
    observations.portalPersistsDemoData=await p.evaluate(()=>Boolean(localStorage.getItem('clientPortalData')));
    assert.equal(observations.portalPersistsDemoData,false,'Demo data must not be persisted');
    await p.waitForURL(base+'/',{timeout:12000});
  });
  await desktop.context.close();

  const {defaultBrowserType: _browserType, ...mobileOptions}=devices['iPhone 13'];
  const mobile=await makePage(mobileOptions,'mobile');
  const m=mobile.page;
  await check('Mobile home completes loader and dismisses overlay',async()=>{await open(m,'/');await waitHome(m,true);assert(await m.getByRole('heading',{name:'Design That Converts'}).isVisible());});
  await check('Mobile canvas displays first frame',async()=>{await poll(()=>canvasSample(m),20000);});
  await check('Mobile has no custom cursor or horizontal document overflow',async()=>{assert(await m.evaluate(()=>!document.documentElement.classList.contains('custom-cursor-active')&&document.documentElement.scrollWidth<=innerWidth+1));});
  await check('Mobile cold-home metrics collected',()=>homeMetrics(m,mobile.frames,'mobileColdHome'));
  await m.screenshot({path:path.join(out,'mobile-home.png'),timeout:15000}).catch(e=>console.log('Screenshot unavailable:',e.message));
  await check('Mobile direct About, Contact and Portal routes',async()=>{
    for(const [route,text] of [['/about','Example Team Layout'],['/contact','Current Time'],['/portal','What is your name?']]){
      await open(m,route);await m.getByText(text,{exact:true}).waitFor({state:'attached'});
      if(route==='/about') await waitAboutImages(m,'mobile-direct-about');
    }
  });
  await check('Phase 3A: desktop still requests all 300 hero frames',async()=>{
    assert.equal(observations.desktopColdHome.heroRequestsIssued,300);
  });
  await check('Phase 3A: cold mobile requests only the first hero frame',async()=>{
    assert.equal(mobile.frames.size,1);
    assert.match([...mobile.frames][0],/\/assets\/1-[^/]+\.jpg$/i);
    assert.equal(observations.mobileColdHome.heroRequestsIssued,1);
    assert.equal(observations.mobileColdHome.completedHeroResources,1);
    assert(observations.mobileColdHome.heroEncodedBodyBytes>0);
  });
  await mobile.context.close();

  const narrow=await makePage({viewport:{width:800,height:900},deviceScaleFactor:1},'resize-from-narrow');
  const n=narrow.page;
  let firstFrame;
  try {
    await check('Phase 3A: narrow cold load draws only frame one',async()=>{
      await open(n,'/'); await waitHome(n,true);
      firstFrame=await poll(()=>canvasSample(n),20000);
      assert.equal(narrow.frames.size,1);
    });
    await check('Phase 3A: widening viewport enables all desktop frames and animation',async()=>{
      assert(firstFrame,'Initial frame unavailable');
      await n.setViewportSize({width:1440,height:900});
      await poll(()=>narrow.frames.size===300,30000);
      const pinHeight=await poll(()=>n.locator('canvas').evaluate(c=>{
        const h=c.closest('.pin-spacer')?.offsetHeight||0; return h>900?h:0;
      }));
      await n.evaluate(y=>window.scrollTo(0,y),Math.round(pinHeight*0.65));
      await poll(async()=>{const s=await canvasSample(n);return s&&s!==firstFrame;},30000);
    });
    await check('Phase 3A: narrowing again restores the static first frame',async()=>{
      assert(firstFrame,'Initial frame unavailable');
      await n.setViewportSize({width:800,height:900});
      await n.evaluate(()=>window.scrollTo(0,0));
      await poll(async()=>await canvasSample(n)===firstFrame,20000);
      await n.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});
      assert.equal(narrow.frames.size,300,'Resize should not introduce new frame URLs');
    });
  } finally { await narrow.context.close(); }
  const lifecycle=await makePage({viewport:{width:800,height:900},deviceScaleFactor:1},'phase3b-lifecycle');
  const l=lifecycle.page;
  async function navigateViaNav(name,route){
    await l.evaluate(()=>window.scrollTo(0,0));
    await l.locator('nav').getByRole('link',{name,exact:true}).click();
    await l.waitForURL(base+route);
    await l.waitForTimeout(1800);
    await l.waitForLoadState('networkidle',{timeout:30000});
  }
  try {
    await check('Phase 3B: repeated SPA home and about visits retain one mobile project pin',async()=>{
      await open(l,'/'); await waitHome(l,true);
      for(let i=0;i<2;i++){
        await poll(async()=>await l.locator('.pin-spacer').count()===1);
        await navigateViaNav('ABOUT','/about');
        await l.getByText('Example Team Layout',{exact:true}).waitFor();
        await poll(async()=>await l.locator('.pin-spacer').count()===0);
        await navigateViaNav('HOME','/'); await waitHome(l,true);
      }
      await poll(async()=>await l.locator('.pin-spacer').count()===1);
    });
    await check('Phase 3B: team pin is restored and removed across responsive resizes',async()=>{
      await navigateViaNav('ABOUT','/about');
      await l.setViewportSize({width:1100,height:900});
      await poll(async()=>await l.locator('.pin-spacer').count()===1);
      await l.setViewportSize({width:1000,height:900});
      await poll(async()=>await l.locator('.pin-spacer').count()===0);
      await l.setViewportSize({width:800,height:900});
    });
    await check('Phase 3B: contact remount and resize preserve live clock and icon resources',async()=>{
      for(let i=0;i<2;i++){
        await navigateViaNav('CONTACT','/contact');
        const clock=l.getByText(/\d{2}:\d{2}:\d{2}/).first();
        await clock.waitFor(); const a=await clock.innerText();
        await l.setViewportSize({width:810+i,height:900});
        await l.evaluate(()=>window.scrollTo(0,Math.max(0,document.documentElement.scrollHeight-innerHeight)));
        await poll(async()=>await clock.innerText()!==a,5000);
        await poll(()=>l.locator('img[alt="Contact icon"]').evaluateAll(imgs=>imgs.length===2&&imgs.every(img=>img.complete&&img.naturalWidth>0)));
        await l.evaluate(()=>window.scrollTo(0,0));
        await l.waitForTimeout(1500);
        await navigateViaNav('ABOUT','/about');
      }
      await poll(async()=>await l.locator('.pin-spacer').count()===0);
    });
  } finally { await lifecycle.context.close(); }
  await check('Phase 3C: seven gallery images decode on desktop and mobile',async()=>{
    const readiness=[];
    for(const [label,options,mobileMode] of [['desktop',{viewport:{width:1440,height:900},deviceScaleFactor:1},false],['mobile',mobileOptions,true]]){
      const gallery=await makePage(options,'phase3c-gallery-'+label);
      try {
        const g=gallery.page; await open(g,'/'); await waitHome(g,mobileMode);
        const read=()=>g.evaluate(()=>{
          const images=Array.from(document.images).filter(i=>/\/assets\/project-[1-7]-[^/]+\.jpg$/i.test(new URL(i.currentSrc||i.src).pathname));
          return images.map(i=>({url:new URL(i.currentSrc||i.src).pathname,ready:i.complete&&i.naturalWidth>0,width:i.naturalWidth,height:i.naturalHeight}));
        });
        const rows=await poll(async()=>{const r=await read();return r.length===7&&new Set(r.map(x=>x.url)).size===7&&r.every(x=>x.ready)?r:false;},45000);
        await g.evaluate(async()=>{
          const images=Array.from(document.images).filter(i=>/\/assets\/project-[1-7]-[^/]+\.jpg$/i.test(new URL(i.currentSrc||i.src).pathname));
          await Promise.all(images.map(i=>i.decode()));
        });
        await g.waitForLoadState('networkidle',{timeout:30000});
        readiness.push({label,images:rows});
        console.log('GALLERY READINESS:',label,JSON.stringify(rows));
      } finally { await gallery.context.close(); }
    }
    observations.galleryImageReadiness=readiness;
  });
  await check('Phase 3D: cold mobile loader completes and canvas matches the source frame',async()=>{
    const probe=await makePage(mobileOptions,'phase3d-first-frame');
    const q=probe.page;
    try {
      await observeLoader(q);
      await open(q,'/');
      await poll(()=>q.evaluate(()=>window.__loaderProbe.length===1),10000);
      const timing=await q.evaluate(()=>window.__loaderProbe[0]);
      assert(timing.frameReady,'Normal loader completed before the hero rendered');
      await waitHome(q,true);
      assert.equal(probe.frames.size,1);
      const frame=[...probe.frames][0];
      const match=await q.evaluate(async url=>{
        const source=new Image();source.src=url;await source.decode();
        const actual=document.querySelector('canvas[data-hero-frame-ready="true"]');
        const expected=document.createElement('canvas');expected.width=actual.width;expected.height=actual.height;
        expected.getContext('2d').drawImage(source,0,0,expected.width,expected.height);
        const sample=c=>{const t=document.createElement('canvas');t.width=64;t.height=36;const ctx=t.getContext('2d');ctx.drawImage(c,0,0,64,36);return ctx.getImageData(0,0,64,36).data;};
        const a=sample(actual),b=sample(expected);let diff=0,brightness=0;
        for(let i=0;i<a.length;i+=4){for(let j=0;j<3;j++){diff+=Math.abs(a[i+j]-b[i+j]);brightness+=b[i+j];}}
        return {meanAbsoluteRgbDifference:diff/(64*36*3),sourceMeanRgb:brightness/(64*36*3)};
      },frame);
      assert(match.meanAbsoluteRgbDifference<=0.5,JSON.stringify(match));
      observations.loaderColdMobile={...timing,...match};
      console.log('LOADER COLD MOBILE:',JSON.stringify(observations.loaderColdMobile));
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally { await probe.context.close(); }
  });
  await check('Phase 3D: pending gallery image does not block loader completion',async()=>{
    await delayedLoaderProbe('gallery',/\/assets\/project-6-[^/]+\.jpg$/i,true);
  });
  await check('Phase 3D: delayed hero frame uses bounded fallback and renders after release',async()=>{
    await delayedLoaderProbe('hero',/\/assets\/1-[^/]+\.jpg$/i,false);
  });
  await check('Phase 4A: invalid email cannot advance by button or Enter',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900}},'phase4a-email');
    const q=probe.page;
    try {
      await open(q,'/portal');
      await q.locator('#name').fill('Demo User');
      await q.getByRole('button',{name:'OK',exact:true}).click();
      const email=q.locator('#email');await email.waitFor();
      await email.fill('invalid-address');
      assert(await q.getByRole('button',{name:'OK',exact:true}).isDisabled());
      await email.press('Enter');await q.waitForTimeout(700);
      assert.equal(await email.count(),1);assert.equal(await q.locator('#phone').count(),0);
      assert.equal(await email.getAttribute('aria-invalid'),'true');
      await email.fill('demo@example.invalid');await email.press('Enter');
      await q.locator('#phone').waitFor();
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4A: burst navigation cannot skip or underflow steps',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900}},'phase4a-burst');
    const q=probe.page;
    try {
      await open(q,'/portal');await q.locator('#name').fill('Demo User');
      await q.locator('#name').evaluate(el=>{for(let i=0;i<8;i++)el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
      await q.locator('#email').waitFor();await q.waitForTimeout(750);
      assert.equal(await q.locator('#email').count(),1);assert.equal(await q.locator('#phone').count(),0);
      await q.getByRole('button',{name:'Back',exact:true}).evaluate(el=>{for(let i=0;i<8;i++)el.click();});
      await q.locator('#name').waitFor();await q.waitForTimeout(750);
      assert.equal(await q.locator('#name').inputValue(),'Demo User');
      assert.equal(await q.locator('#email').count(),0);
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4A: demo clears legacy draft, does not persist or transmit form data',async()=>{
    const probe=await makePage({viewport:{width:800,height:900}},'phase4a-privacy');
    const q=probe.page;
    const writes=[], unexpectedRequests=[];
    q.on('request',r=>{if(!['GET','HEAD'].includes(r.method()) || /demo%40example\.invalid|demo@example\.invalid|Synthetic%20privacy%20test/i.test(r.url()))unexpectedRequests.push({method:r.method(),url:r.url()});});
    try {
      await q.addInitScript(()=>{
        if(sessionStorage.getItem('phase4a-seeded')!=='1'){
          localStorage.setItem('clientPortalData',JSON.stringify({currentStep:3,formData:{name:'Old demo'},isCompleted:true}));
          localStorage.setItem('phase4a-unrelated','preserve');sessionStorage.setItem('phase4a-seeded','1');sessionStorage.setItem('mobile-overlay-dismissed','1');
        }
        window.__portalStorageWrites=[];
        const original=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){if(key==='clientPortalData'||String(value).includes('Synthetic privacy test')||String(value).includes('demo@example.invalid'))window.__portalStorageWrites.push(key);return original.call(this,key,value);};
      });
      await open(q,'/portal');await q.locator('#name').waitFor();
      await poll(()=>q.evaluate(()=>localStorage.getItem('clientPortalData')===null),5000);
      assert.equal(await q.locator('#name').inputValue(),'');
      assert.equal(await q.evaluate(()=>localStorage.getItem('phase4a-unrelated')),'preserve');
      await q.locator('#name').fill('Synthetic privacy test');
      assert.equal(await q.evaluate(()=>localStorage.getItem('clientPortalData')),null);
      writes.push(...await q.evaluate(()=>window.__portalStorageWrites));
      await q.waitForLoadState('networkidle',{timeout:30000});
      await open(q,'/portal');await q.locator('#name').waitFor();
      assert.equal(await q.locator('#name').inputValue(),'');
      await q.locator('#name').fill('Demo User');await q.getByRole('button',{name:'OK',exact:true}).click();
      await q.locator('#email').fill('demo@example.invalid');await q.getByRole('button',{name:'OK',exact:true}).click();
      await q.locator('#phone').waitFor();await q.getByRole('button',{name:'OK',exact:true}).click();
      await q.locator('#project').fill('Synthetic privacy test');await q.getByRole('button',{name:'OK',exact:true}).click();
      await q.getByText('Demo complete. No enquiry has been sent.',{exact:true}).waitFor();
      writes.push(...await q.evaluate(()=>window.__portalStorageWrites));
      assert.equal(await q.evaluate(()=>localStorage.getItem('clientPortalData')),null);
      await q.waitForURL(base+'/',{timeout:12000});await waitHome(q,true);await q.waitForLoadState('networkidle',{timeout:30000});
      await open(q,'/portal');await q.locator('#name').waitFor();
      assert.equal(await q.locator('#name').inputValue(),'');
      writes.push(...await q.evaluate(()=>window.__portalStorageWrites));
      assert.deepEqual(writes,[]);assert.deepEqual(unexpectedRequests,[]);
      observations.portalPrivacy={legacyDraftRemoved:true,unrelatedStoragePreserved:true,freshFormOnReturn:true,observedDraftWrites:writes.length,observedUnexpectedRequests:unexpectedRequests.length};
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4B.1: mobile dialog traps background focus and has an accessible name',async()=>{
    const probe=await makePage({viewport:{width:390,height:844},hasTouch:true,isMobile:true},'phase4b1-modal');
    const q=probe.page;
    try {
      await open(q,'/');
      const dialog=q.getByRole('dialog',{name:'Best on Desktop'});
      await dialog.waitFor();
      const button=dialog.getByRole('button',{name:'Continue Anyway'});
      await poll(()=>button.evaluate(el=>document.activeElement===el));
      assert(await dialog.evaluate(el=>el.matches(':modal')));
      await q.locator('nav a').first().evaluate(el=>el.focus());
      assert(await dialog.evaluate(el=>el.contains(document.activeElement)),'Background focus escaped modal');
      for(let i=0;i<3;i++){
        await q.keyboard.press('Tab');
        assert(await q.evaluate(()=>!document.activeElement?.closest('nav')));
      }
      await button.focus();
      await q.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
      assert.equal(await q.evaluate(()=>sessionStorage.getItem('mobile-overlay-dismissed')),'1');
      await poll(()=>q.evaluate(()=>document.body.style.overflow!=='hidden'));
      assert.equal(await q.locator('canvas').getAttribute('aria-label'),'Net-Craft studio visual showcase');
      await q.waitForLoadState('networkidle',{timeout:30000});
      await open(q,'/');await waitHome(q,true);
      assert.equal(await q.locator('dialog').count(),0);
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4B.1: keyboard focus and current route are exposed in primary navigation',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900}},'phase4b1-nav');
    const q=probe.page;
    try {
      await open(q,'/contact');
      await q.waitForLoadState('networkidle',{timeout:30000});
      const nav=q.getByRole('navigation',{name:'Primary navigation'});
      assert.equal(await nav.locator('[aria-current="page"]').count(),1);
      assert.equal(await nav.getByRole('link',{name:'CONTACT',exact:true}).getAttribute('aria-current'),'page');
      // Simulate the same inline hidden state used by the navbar animation.
      await nav.evaluate(el=>{el.style.opacity='0';el.style.transform='translateY(-20px)';});
      await q.keyboard.press('Tab');
      assert.equal(await nav.evaluate(el=>getComputedStyle(el).opacity),'1');
      assert.equal(await nav.evaluate(el=>getComputedStyle(el).transform),'none');
      const home=nav.getByRole('link',{name:'HOME',exact:true});
      await poll(()=>home.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
      assert(await home.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'&&parseFloat(getComputedStyle(el).outlineWidth)>=2));
      await q.keyboard.press('Tab');
      await q.keyboard.press('Tab');
      await q.keyboard.press('Tab');
      const portal=nav.getByRole('link',{name:'PORTAL',exact:true});
      assert(await portal.evaluate(el=>el===document.activeElement));
      await q.keyboard.press('Enter');
      await q.waitForURL(base+'/portal');
      await q.locator('#name').waitFor();
      assert.equal(await nav.getByRole('link',{name:'PORTAL',exact:true}).getAttribute('aria-current'),'page');
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4B.2: reduced-motion desktop uses a static hero, native scrolling and no custom cursor',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'},'phase4b2-reduced');
    const q=probe.page;
    try {
      await observeLoader(q);
      await open(q,'/');
      await poll(()=>q.evaluate(()=>window.__loaderProbe.length===1),10000);
      await poll(()=>canvasSample(q),20000);
      await q.waitForLoadState('networkidle',{timeout:30000});
      assert.equal(probe.frames.size,1);
      assert.match([...probe.frames][0],/\/assets\/1-[^/]+\.jpg$/i);
      assert.equal(await q.locator('canvas').evaluate(c=>Boolean(c.closest('.pin-spacer'))),false);
      assert.equal(await q.evaluate(()=>document.documentElement.classList.contains('lenis')),false);
      assert.equal(await q.evaluate(()=>document.documentElement.classList.contains('custom-cursor-active')),false);
      const timing=await q.evaluate(()=>window.__loaderProbe[0]);
      assert(timing.sessionComplete);
      assert(timing.frameReady);
      const first=await canvasSample(q);
      await q.evaluate(()=>window.scrollTo(0,400));
      await poll(()=>q.evaluate(()=>scrollY>100));
      assert.equal(await canvasSample(q),first);
      observations.reducedMotionColdDesktop={heroRequestsIssued:probe.frames.size,loader:timing,heroPinned:false,lenisActive:false,customCursorActive:false};
      console.log('REDUCED MOTION COLD:',JSON.stringify(observations.reducedMotionColdDesktop));
    } finally {await q.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});await probe.context.close();}
  });
  await check('Phase 4B.2: changing motion preference restores normal desktop hero and then static mode',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'},'phase4b2-motion-change');
    const q=probe.page;
    try {
      await open(q,'/');await waitHome(q);
      const first=await poll(()=>canvasSample(q),20000);
      assert.equal(probe.frames.size,1);
      await q.emulateMedia({reducedMotion:'no-preference'});
      await poll(()=>probe.frames.size===300,30000);
      await poll(()=>q.locator('canvas').evaluate(c=>Boolean(c.closest('.pin-spacer'))));
      await poll(()=>q.evaluate(()=>document.documentElement.classList.contains('lenis')&&document.documentElement.classList.contains('custom-cursor-active')));
      await q.waitForLoadState('networkidle',{timeout:30000});
      const h=await q.locator('canvas').evaluate(c=>c.closest('.pin-spacer').offsetHeight);
      await q.evaluate(y=>window.scrollTo(0,y),Math.round(h*.65));
      await poll(async()=>{const value=await canvasSample(q);return value&&value!==first;},30000);
      await q.emulateMedia({reducedMotion:'reduce'});
      await poll(()=>q.locator('canvas').evaluate(c=>!c.closest('.pin-spacer')));
      await poll(()=>q.evaluate(()=>!document.documentElement.classList.contains('lenis')&&!document.documentElement.classList.contains('custom-cursor-active')));
      await poll(async()=>await canvasSample(q)===first,20000);
      await q.evaluate(()=>window.scrollTo(0,0));
      await q.waitForLoadState('networkidle',{timeout:30000});
      assert.equal(probe.frames.size,300);
    } finally {await q.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});await probe.context.close();}
  });
  await check('Phase 4B.2: reduced-motion navigation bypasses the page transition wipe',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900},reducedMotion:'reduce'},'phase4b2-navigation');
    const q=probe.page;
    try {
      await open(q,'/contact');
      await q.waitForLoadState('networkidle',{timeout:30000});
      // Observe the transition overlay on every animation frame rather than assuming a fast navigation is motion-free.
      await q.evaluate(()=>{
        const overlay=document.querySelector('#root > div.fixed.inset-0');
        if(!overlay)throw new Error('Transition overlay missing');
        window.__wipeProbe={samples:0,active:0};
        const tick=()=>{window.__wipeProbe.samples++;if(getComputedStyle(overlay).pointerEvents==='auto')window.__wipeProbe.active++;window.__wipeRAF=requestAnimationFrame(tick);};
        tick();
      });
      await q.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'PORTAL',exact:true}).click();
      await q.waitForURL(base+'/portal');
      await q.locator('#name').waitFor();
      await q.waitForTimeout(1400);
      const wipe=await q.evaluate(()=>{cancelAnimationFrame(window.__wipeRAF);return window.__wipeProbe;});
      assert(wipe.samples>0);
      assert.equal(wipe.active,0);
      observations.reducedMotionNavigation=wipe;
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  // Read only existing production frame assets; compare 21 choices without changing the application.
  await check('Phase 4B.2: original hero poster options generated from existing frames',async()=>{
    const assets=path.join(dist,'assets');
    const names=await fsp.readdir(assets);
    const indices=[1,...Array.from({length:20},(_,i)=>(i+1)*15)];
    const items=[];
    for(const index of indices){
      const matches=names.filter(name=>new RegExp('^'+index+'-[^/]+\\.jpg$','i').test(name));
      assert.equal(matches.length,1,'Expected one built frame for '+index);
      const bytes=await fsp.readFile(path.join(assets,matches[0]));
      items.push({index,file:matches[0],bytes:bytes.length,src:'data:image/jpeg;base64,'+bytes.toString('base64')});
    }
    const context=await browser.newContext({viewport:{width:1200,height:900},deviceScaleFactor:1});
    try {
      const q=await context.newPage();
      await q.setContent('<!doctype html><html><head><meta charset="utf-8"><style>body{background:#151515;color:#eee;font:16px Arial;margin:24px}h1{font-size:26px}p{color:#bbb}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}figure{margin:0;background:#222;padding:8px}img{width:100%;aspect-ratio:16/9;object-fit:contain;background:black}figcaption{margin-top:6px;font-size:14px}</style></head><body><h1>Net-Craft | existing hero frame options</h1><p>Frame 1 is the current mobile image. All other frames are unchanged source assets. Select a number after visual review.</p><div class="grid">'+items.map(item=>`<figure><img src="${item.src}" alt="Frame ${item.index}"><figcaption>Frame ${item.index} | ${(item.bytes/1024).toFixed(1)} KiB</figcaption></figure>`).join('')+'</div></body></html>',{waitUntil:'load',timeout:30000});
      assert.equal(await q.evaluate(()=>Array.from(document.images).filter(i=>i.complete&&i.naturalWidth>0).length),items.length);
      await q.screenshot({path:path.join(out,'hero-poster-options.png'),fullPage:true,timeout:30000});
      await fsp.writeFile(path.join(out,'hero-poster-options.json'),JSON.stringify(items.map(({index,file,bytes})=>({index,file,bytes})),null,2));
      observations.posterOptions=items.length;
    } finally {await context.close();}
  });
  await check('Phase 4C: homepage identifies reference reel and concept projects without dummy links',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900},reducedMotion:'reduce'},'phase4c-home');
    const q=probe.page;
    try {
      await open(q,'/');await waitHome(q);
      assert.equal(await q.getByText('Third-party reference reel',{exact:true}).count(),1);
      assert.equal(await q.getByText(/not original client work/).count(),1);
      assert.equal(await q.getByText('CONCEPT STUDY',{exact:true}).count(),7);
      assert.equal(await q.locator('a[href="#works"]').count(),0);
      assert.equal(await q.locator('footer a[href="#"]').count(),0);
      assert.equal(await q.getByRole('link',{name:'Project source on GitHub'}).getAttribute('href'),'https://github.com/priyanshu911chaudhary-prog/Net-Craft-studios');
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('Phase 4C: About and Contact disclose illustrative content and disconnected contact channels',async()=>{
    const probe=await makePage({viewport:{width:1440,height:900},reducedMotion:'reduce'},'phase4c-content');
    const q=probe.page;
    try {
      await open(q,'/about');
      assert.equal(await q.getByText('Brand references (not a client list)',{exact:true}).count(),1);
      assert.equal(await q.getByText('Example Team Layout',{exact:true}).count(),1);
      assert.equal(await q.getByText(/not a verified team roster/).count(),1);
      await waitAboutImages(q,'phase4c-about');
      await open(q,'/contact');
      assert.equal(await q.getByText('Location reference',{exact:true}).count(),1);
      assert.equal(await q.getByText('Demo only',{exact:true}).count(),1);
      assert.equal(await q.getByText('Not connected',{exact:true}).count(),5);
      assert.equal(await q.getByText('Current Time',{exact:true}).count(),1);
      assert(!/thenetcraft\.studio|98765 43210/.test(await q.locator('main').innerText()));
      await q.waitForLoadState('networkidle',{timeout:30000});
    } finally {await probe.context.close();}
  });
  await check('No uncaught page errors',async()=>assert.equal(errors.length,0,JSON.stringify(errors)));
  await check('Phase 3A: no HTTP or unexpected request failures',async()=>assert.equal(failedRequests.length,0,JSON.stringify(failedRequests)));
  console.log('RESOURCE ISSUES:',JSON.stringify(failedRequests));
}
(async()=>{
  try{await main();}catch(e){checks.push({name:'Harness execution',status:'FAIL',error:e.stack});console.error(e);}
  finally{
    if(browser)await browser.close().catch(()=>{});
    if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
    await fsp.mkdir(out,{recursive:true});
    const summary={passed:checks.filter(c=>c.status==='PASS').length,failed:checks.filter(c=>c.status==='FAIL').length};
    const report={summary,checks,observations,errors,failedRequests};
    await fsp.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
    console.log('=== BASELINE SUMMARY ===');console.log(JSON.stringify(report,null,2));console.log('EVIDENCE:',out);
    process.exitCode=summary.failed?2:0;
  }
})();
