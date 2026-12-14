import {chromium} from '@playwright/test';import {mkdir} from 'node:fs/promises';import assert from 'node:assert/strict';
await mkdir('scroll-captures',{recursive:true});const browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const stops=[0,.20,.43,.65,.82,1];
try{for(const [name,viewport] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844}]]){
 const page=await browser.newPage({viewport,deviceScaleFactor:1});
 await page.goto(process.env.SITE,{waitUntil:'domcontentloaded',timeout:90000});await page.locator('.story-scene[data-scene="ready"]').waitFor({timeout:40000,state:'attached'});
 const move=async p=>{await page.locator('#story').evaluate((el,p)=>{const s=el.querySelector('.story-sticky'),nav=document.querySelector('.landing-nav');window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-nav.offsetHeight+(el.offsetHeight-s.offsetHeight)*p,behavior:'instant'});},p);await page.waitForFunction(p=>Math.abs(Number(document.querySelector('.story-scene').dataset.renderedProgress)-p)<.012,p,{timeout:10000});};
 for(let i=0;i<stops.length;i++){await move(stops[i]);await page.waitForTimeout(500);const chapter=Number(await page.locator('#story').getAttribute('data-chapter'));assert.equal(chapter,i);const nav=await page.locator('.landing-nav').boundingBox();assert(Math.abs(nav.y)<2);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));await page.screenshot({path:'scroll-captures/'+name+'-'+i+'.png'});}
 await move(.43);assert.equal(await page.locator('#story').getAttribute('data-chapter'),'2');await move(0);assert.equal(await page.locator('#story').getAttribute('data-chapter'),'0');
 console.log('SCROLL_FORWARD_REVERSE_OK',name);await page.getByRole('link',{name:'Начать закупку'}).click();await page.getByRole('heading',{name:'Рабочая область закупки'}).waitFor({timeout:30000});console.log('WORKSPACE_OK',name);await page.close();
}}finally{await browser.close();}
