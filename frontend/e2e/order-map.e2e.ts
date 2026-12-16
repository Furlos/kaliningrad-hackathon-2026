import { expect,test } from '@playwright/test';
const sample='750 г сливочного масла 82,5%; 12 л пастеризованного молока 3,2%; 60 яиц С1';
const cases=[{width:360,height:800},{width:390,height:844},{width:430,height:932},{width:768,height:1024},{width:1024,height:768},{width:1440,height:1000},{width:1920,height:1080}];
for(const viewport of cases)test('responsive neural map '+viewport.width,async({page},info)=>{
 test.skip(info.project.name!=='desktop-chromium','explicit viewport matrix');
 await page.setViewportSize(viewport);
 await page.goto('/app');await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 await expect(page.getByText(/Backend · rules|Backend API · rules/i).first()).toBeVisible();
 await expect(page.locator('.getting-started,.example-list')).toHaveCount(0);
 const open=page.getByRole('button',{name:'Открыть помощника'});if(await open.isVisible())await open.click();
 await page.locator('.assistant-examples summary').click();
 await page.getByRole('button',{name:'Масло, молоко и яйца',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Сообщение для помощника'})).toHaveValue(sample+'.');
 await page.locator('.assistant-examples summary').click();
 await page.getByRole('textbox',{name:'Сообщение для помощника'}).fill(sample);
 await page.getByRole('button',{name:/Отправить/}).click();
 const close=page.getByRole('button',{name:'Закрыть помощника'});if(await close.isVisible())await close.click();
 const map=page.getByTestId('order-map');await expect(map).toBeVisible();await expect(map.getByTestId('product-node')).toHaveCount(3);
 await expect(map.locator('.om-center')).toContainText('2 900 ₽');
 await expect(map.locator('canvas[data-ready=true]')).toHaveCount(3,{timeout:15000});
 const stage=map.locator('.om-stage');await stage.scrollIntoViewIfNeeded();
 if(viewport.width<=900){const mobile=await page.evaluate(()=>{const trigger=document.querySelector('.mobile-chat-trigger')!,bar=document.querySelector('.topbar')!,footer=document.querySelector('.workspace-footer')!,stage=document.querySelector('.om-stage')!;const a=trigger.getBoundingClientRect(),b=bar.getBoundingClientRect();return {buttonInHeader:bar.contains(trigger)&&a.left>=b.left&&a.right<=b.right+1&&a.top>=b.top&&a.bottom<=b.bottom+1,footerBelow:footer.getBoundingClientRect().top>=stage.getBoundingClientRect().bottom-1,buttonPosition:getComputedStyle(trigger).position,footerPosition:getComputedStyle(footer).position};});expect(mobile).toEqual({buttonInHeader:true,footerBelow:true,buttonPosition:'static',footerPosition:'static'});}
 const layout=await stage.evaluate(el=>{
  const parent=el.getBoundingClientRect(),circles=[...el.querySelectorAll('.om-node,.om-center')].map(e=>e.getBoundingClientRect());
  return {overflow:document.documentElement.scrollWidth>innerWidth,clipped:circles.some(r=>r.left<parent.left-1||r.right>parent.right+1||r.top<parent.top-1||r.bottom>parent.bottom+1),overlap:circles.some((a,i)=>circles.slice(i+1).some(b=>Math.hypot((a.left+a.width/2)-(b.left+b.width/2),(a.top+a.height/2)-(b.top+b.height/2))<(a.width+b.width)/2-2))};
 });
 expect(layout).toEqual({overflow:false,clipped:false,overlap:false});
 if(viewport.width===390||viewport.width===1440){
  const graph=map.getByTestId('order-signal');await expect(graph).toHaveCount(1);
  await expect.poll(async()=>graph.locator('[data-signal-path]').evaluateAll(paths=>paths.every(p=>(p.getAttribute('data-rest-d')??'').includes('L')&&p.getAttribute('data-rest-d')!==p.getAttribute('data-base-d')))).toBe(true);
  // Watch actual connector geometry, not an overlay animation.
  const metrics=await graph.evaluate(async el=>{
   const frames:{edge:string;d:string;progress:number;bend:number}[]=[];
   const start=performance.now();let rest=false,multiple=false,stableInactive=true;
   while(performance.now()-start<5500){
    await new Promise<void>(r=>requestAnimationFrame(()=>r()));
    const active=el.querySelectorAll('[data-active=true]');
    multiple ||= active.length>1;
    stableInactive &&= Array.from(el.querySelectorAll('[data-signal-path]:not([data-active])')).every(p=>p.getAttribute('d')===p.getAttribute('data-rest-d'));
    if(el.getAttribute('data-phase')==='pause'&&active.length===0)rest=true;
    if(active.length===1)frames.push({edge:el.getAttribute('data-cycle-index')??'',d:active[0].getAttribute('d')??'',progress:Number(el.getAttribute('data-progress')),bend:Number(el.getAttribute('data-bend'))});
   }
   const shapeChanges=frames.some((a,i)=>frames.slice(i+1).some(b=>a.edge===b.edge&&b.progress-a.progress>.15&&a.d!==b.d&&Math.abs(a.bend-b.bend)>2));
   return {rest,multiple,stableInactive,shapeChanges,peak:Math.max(0,...frames.map(f=>f.bend)),latePeak:Math.max(0,...frames.filter(f=>f.progress>.85).map(f=>f.bend)),lateFrames:frames.filter(f=>f.progress>.85).length,edges:new Set(frames.map(f=>f.edge)).size};
  });expect(metrics.rest).toBe(true);expect(metrics.stableInactive).toBe(true);expect(metrics.multiple).toBe(false);expect(metrics.shapeChanges).toBe(true);expect(metrics.peak).toBeGreaterThan(2);expect(metrics.lateFrames).toBeGreaterThan(0);expect(metrics.latePeak).toBeLessThan(metrics.peak*.45);expect(metrics.edges).toBeGreaterThan(1);
 }
 await map.getByTestId('product-node').filter({hasText:'Масло'}).click();await expect(map.getByLabel('Подробности товара')).toContainText('P022');
 await expect(map.getByLabel('Подробности товара')).toContainText('S5');
 await stage.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('neural-'+viewport.width+'.png')});
 await map.getByRole('button',{name:'Редактировать в списке'}).click();await expect(page.locator('.order-table tbody tr')).toHaveCount(3);
 await page.getByRole('button',{name:'Карта заказа'}).click();await expect(map).toBeVisible();
});
