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
  await page.waitForTimeout(2200);
  console.log('GLOBE',name,await page.locator('.winter-globe-scene').getAttribute('data-globe'));
  console.log('SCENE',name,await page.locator('.supply-scene').getAttribute('data-scene'));
  await page.screenshot({path:'design-captures/'+name+'-hero.png'});await page.locator('.winter-brand').screenshot({path:'design-captures/'+name+'-globe.png'});await page.getByRole('button',{name:'Встряхнуть снежный шар'}).click();
  await page.locator('#how').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));await page.waitForTimeout(750);
  await page.getByRole('tab',{name:/03 \/ Закупка/}).click();await page.waitForTimeout(500);await page.screenshot({path:'design-captures/'+name+'-workflow.png'});
  await page.locator('#capabilities').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));await page.waitForTimeout(750);const nav=await page.locator('.landing-nav').boundingBox();if(Math.abs(nav.y)>2)throw Error('Navigation not pinned: '+nav.y);console.log('STICKY_OK',name);await page.screenshot({path:'design-captures/'+name+'-features.png'});
  await page.goto(url+'/app',{waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'Рабочая область закупки'}).waitFor({timeout:30000});
  await page.getByText('Backend API · rules',{exact:true}).first().waitFor({timeout:30000});
  await page.screenshot({path:'design-captures/'+name+'-cabinet.png'});
  await page.getByRole('button',{name:/Нужно 12 л пастеризованного молока/}).first().click();
  await page.getByText('1 980 ₽',{exact:true}).first().waitFor({timeout:30000});
  await page.waitForTimeout(700);
  await page.screenshot({path:'design-captures/'+name+'-calculated.png'});
  await page.reload();await page.getByText('1 980 ₽',{exact:true}).first().waitFor({timeout:30000});
  await page.goto(url+'/app?auth=register');await page.getByRole('dialog',{name:'Личный кабинет'}).waitFor({timeout:30000});
  await page.screenshot({path:'design-captures/'+name+'-register.png'});
  console.log('WORKSPACE_OK',name);
  await page.close();
 }
}finally{await browser.close();}
