import {chromium} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
const url=process.env.SITE;
await mkdir('design-captures',{recursive:true});
const browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 for(const [name,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]){
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
  await page.getByRole('heading',{name:'Закупка. Без рутины.'}).waitFor({timeout:30000});
  await page.locator('.supply-scene').evaluate(el=>new Promise(resolve=>{let i=0;const timer=setInterval(()=>{if(el.dataset.scene||++i>=30){clearInterval(timer);resolve();}},200)}));
  await page.waitForTimeout(500);
  console.log('SCENE',name,await page.locator('.supply-scene').getAttribute('data-scene'));
  await page.screenshot({path:'design-captures/'+name+'-hero.png'});
  await page.locator('#how').scrollIntoViewIfNeeded();await page.waitForTimeout(750);
  await page.getByRole('tab',{name:/03 \/ Закупка/}).click();await page.waitForTimeout(500);await page.screenshot({path:'design-captures/'+name+'-workflow.png'});
  await page.locator('#capabilities').scrollIntoViewIfNeeded();await page.waitForTimeout(750);await page.screenshot({path:'design-captures/'+name+'-features.png'});
  await page.goto(url+'/app',{waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'Рабочая область закупки'}).waitFor({timeout:30000});
  await page.screenshot({path:'design-captures/'+name+'-cabinet.png'});
  await page.close();
 }
}finally{await browser.close();}
