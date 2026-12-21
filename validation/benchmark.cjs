'use strict';
const {chromium,devices}=require('@playwright/test');
const fs=require('node:fs'); const fsp=require('node:fs/promises');
const path=require('node:path'); const http=require('node:http');
const assert=require('node:assert/strict'); const {once}=require('node:events');
const [oldDist,newDist,out]=process.argv.slice(2).map(x=>path.resolve(x));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.webp':'image/webp','.json':'application/json'};
const heroPattern=/\/assets\/(?:[1-9]\d{0,2})-[^/]+\.jpg$/i;
const galleryPattern=/\/assets\/project-[1-7]-[^/]+\.jpg$/i;
async function serve(dist){
  const s=http.createServer(async(req,res)=>{
    try{
      const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      let target=path.resolve(dist,'.'+pathname);
      if(target!==dist&&!target.startsWith(dist+path.sep)){res.writeHead(403).end();return;}
      let info=await fsp.stat(target).catch(()=>null);
      if(!info?.isFile()){if(path.extname(pathname)){res.writeHead(404).end();return;}target=path.join(dist,'index.html');info=await fsp.stat(target);}
      res.writeHead(200,{'Content-Type':types[path.extname(target).toLowerCase()]||'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-store'});
      const stream=fs.createReadStream(target);stream.on('error',()=>res.destroy());stream.pipe(res);
    }catch{if(!res.headersSent)res.writeHead(500);res.end();}
  });
  s.listen(0,'127.0.0.1');await once(s,'listening');return s;
}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const keys=['heroRequests','heroCompleted','heroBodyBytes','heroTransferBytes','galleryBodyBytes','allResourceTransferBytes','navigationTransferBytes','loaderMs','networkSettledMs'];
async function sample(browser,server,variant,mode,trial){
  const {defaultBrowserType:unused,...mobile}=devices['iPhone 13'];
  const opts=mode==='mobile'?mobile:{viewport:{width:1440,height:900},deviceScaleFactor:1};
  const context=await browser.newContext({...opts,reducedMotion:mode==='reduced'?'reduce':'no-preference'});
  const page=await context.newPage();const issued=new Set(),finished=new Set(),errors=[];const pending=new Set();
  const base='http://127.0.0.1:'+server.address().port;
  const expected=variant==='baseline'||mode==='desktop'?300:1;
  const isHero=url=>heroPattern.test(new URL(url).pathname);
  page.on('request',r=>{pending.add(r);if(isHero(r.url()))issued.add(r.url());});
  page.on('requestfinished',r=>{pending.delete(r);if(isHero(r.url()))finished.add(r.url());});
  page.on('requestfailed',r=>{pending.delete(r);errors.push({url:r.url(),error:r.failure()?.errorText});});
  page.on('pageerror',e=>errors.push({error:e.message}));
  page.on('response',r=>{if(r.status()>=400)errors.push({url:r.url(),status:r.status()});});
  await page.addInitScript(()=>{performance.setResourceTimingBufferSize(2000);});
  try{
    const response=await page.goto(base+'/',{waitUntil:'domcontentloaded',timeout:60000});assert.equal(response.status(),200);
    await page.waitForFunction(()=>sessionStorage.getItem('home-loader-complete')==='1',null,{timeout:30000});
    const loaderMs=await page.evaluate(()=>performance.now());
    if(mode==='mobile')await page.getByRole('button',{name:'Continue Anyway'}).click({timeout:15000});
    await page.waitForFunction(()=>{const c=document.querySelector('canvas');if(!c)return false;const t=document.createElement('canvas');t.width=16;t.height=9;const x=t.getContext('2d');x.drawImage(c,0,0,16,9);return x.getImageData(0,0,16,9).data.some((v,i)=>i%4===3&&v>0);},null,{timeout:30000});
    const end=Date.now()+90000;
    while(Date.now()<end){if(errors.length)throw Error(JSON.stringify(errors));if(issued.size===expected&&finished.size===expected&&pending.size===0)break;await page.waitForTimeout(100);}
    assert.equal(issued.size,expected,'hero requests');assert.equal(finished.size,expected,'hero completions');assert.equal(pending.size,0,'pending requests');
    await page.waitForLoadState('networkidle',{timeout:30000});
    await page.waitForFunction(()=>{const imgs=[...document.querySelectorAll('img.project-img')];return imgs.length===7&&imgs.every(i=>i.complete&&i.naturalWidth>0);},null,{timeout:30000});
    const data=await page.evaluate(({heroSource,gallerySource})=>{
      const resources=performance.getEntriesByType('resource');const hero=resources.filter(r=>new RegExp(heroSource,'i').test(new URL(r.name).pathname));const gallery=resources.filter(r=>new RegExp(gallerySource,'i').test(new URL(r.name).pathname));const sum=(a,k)=>a.reduce((n,r)=>n+(r[k]||0),0);
      return {heroCompleted:hero.length,heroBodyBytes:sum(hero,'encodedBodySize'),heroTransferBytes:sum(hero,'transferSize'),galleryCompleted:gallery.length,galleryBodyBytes:sum(gallery,'encodedBodySize'),allResourceTransferBytes:sum(resources,'transferSize'),navigationTransferBytes:performance.getEntriesByType('navigation')[0]?.transferSize||0,networkSettledMs:Math.round(performance.now()),viewportWidth:innerWidth,documentWidth:document.documentElement.scrollWidth};
    },{heroSource:heroPattern.source,gallerySource:galleryPattern.source});
    assert.equal(data.heroCompleted,expected);assert.equal(data.galleryCompleted,7);assert(data.heroBodyBytes>0&&data.galleryBodyBytes>0);assert(data.documentWidth<=data.viewportWidth+1);assert.equal(errors.length,0,JSON.stringify(errors));
    const row={variant,mode,trial,heroRequests:issued.size,loaderMs:Math.round(loaderMs),...data};console.log('BENCHMARK:',JSON.stringify(row));return row;
  }finally{await context.close();}
}
(async()=>{
 const servers=[];let browser;const rows=[];const report={method:'Three fresh Chromium contexts per configuration; unthrottled loopback, no-store; resource timing buffer 2000; all expected hero and gallery resources completed; loader timing is observed session flag; settled time includes overlay dismissal and readiness polling; navigation bytes separate. Baseline is Phase 2B (security/cursor corrected), not pristine original.',rows};
 try{servers.push(await serve(oldDist));servers.push(await serve(newDist));browser=await chromium.launch({headless:true});report.browser=browser.version();
  for(let trial=1;trial<=3;trial++){
    for(const mode of ['mobile','desktop']){
      for(const v of (trial%2?['baseline','candidate']:['candidate','baseline']))rows.push(await sample(browser,servers[v==='baseline'?0:1],v,mode,trial));
    }
    rows.push(await sample(browser,servers[1],'candidate','reduced',trial));
  }
  report.medians={};for(const r of rows){const id=r.variant+'_'+r.mode;if(!report.medians[id]){const group=rows.filter(x=>x.variant===r.variant&&x.mode===r.mode);assert.equal(group.length,3);report.medians[id]=Object.fromEntries(keys.map(k=>[k,median(group.map(x=>x[k]))]));}}
  report.mobileReductionPercent=Object.fromEntries(['heroRequests','heroBodyBytes','galleryBodyBytes','allResourceTransferBytes','loaderMs'].map(k=>[k,100*(1-report.medians.candidate_mobile[k]/report.medians.baseline_mobile[k])]));
  assert.equal(rows.length,15);assert(report.mobileReductionPercent.heroRequests>99);assert(report.mobileReductionPercent.galleryBodyBytes>=50);report.status='PASS';console.log('BENCHMARK MEDIANS:',JSON.stringify(report.medians,null,2));console.log('MOBILE REDUCTIONS:',JSON.stringify(report.mobileReductionPercent,null,2));
 }catch(e){report.status='FAIL';report.error=e.stack;console.error(e);process.exitCode=2;}
 finally{if(browser)await browser.close();for(const s of servers){s.closeAllConnections();await new Promise(r=>s.close(r));}await fsp.writeFile(path.join(out,'benchmark.json'),JSON.stringify(report,null,2));}
})();