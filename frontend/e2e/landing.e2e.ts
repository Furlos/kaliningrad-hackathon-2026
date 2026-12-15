import {test,expect} from '@playwright/test';
test('landing, tabs, responsive layout and direct workspace navigation',async({page})=>{
 await page.goto('/');await expect(page.getByRole('heading',{name:'Закупка. Без рутины.'})).toBeVisible();
 await expect(page.getByRole('link',{name:'Начать закупку'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 await page.getByRole('tab',{name:/03 \/ Закупка/}).click();await expect(page.locator('.demo-ui-total strong')).toHaveText('1 980 ₽');
 await page.getByRole('link',{name:'Начать закупку'}).click();await expect(page).toHaveURL(/\/app$/);await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 await page.goto('/');await page.getByRole('link',{name:'Регистрация',exact:false}).first().click();await expect(page.getByRole('dialog',{name:'Личный кабинет'})).toBeVisible();await expect(page.getByRole('button',{name:'Создать аккаунт'})).toBeVisible();
 await page.goto('/');await page.getByRole('link',{name:'Войти',exact:true}).click();await expect(page.getByRole('dialog',{name:'Личный кабинет'})).toBeVisible();await expect(page.getByRole('button',{name:'Войти',exact:true})).toBeVisible();
});

test('winter navigation stays pinned and registration remains accessible',async({page})=>{
 await page.goto('/');await expect(page.getByRole('button',{name:'Встряхнуть снежный шар'})).toBeVisible();
 await page.getByRole('button',{name:'Встряхнуть снежный шар'}).click();
 await page.locator('#capabilities').evaluate(e=>e.scrollIntoView({block:'start'}));
 await expect.poll(async()=>Math.abs((await page.locator('.landing-nav').boundingBox())?.y??999)).toBeLessThan(2);
 await expect(page.getByRole('link',{name:'Регистрация',exact:false}).first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
});

test('scroll story follows scroll in both directions and can be skipped',async({page})=>{
 await page.goto('/');const story=page.locator('#story');
 const move=async(p:number)=>{await story.evaluate((el,p)=>{const s=el.querySelector<HTMLElement>('.story-sticky')!,nav=document.querySelector<HTMLElement>('.landing-nav')!;window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-nav.offsetHeight+(el.clientHeight-s.clientHeight)*p,behavior:'instant'});},p);};
 await move(.43);await expect(story).toHaveAttribute('data-chapter','2');await expect(page.getByRole('heading',{name:'Свежесть в деталях.'})).toBeVisible();
 await move(.82);await expect(story).toHaveAttribute('data-chapter','4');
 await move(.20);await expect(story).toHaveAttribute('data-chapter','1');
 await move(0);await expect(story).toHaveAttribute('data-chapter','0');
 await page.getByRole('link',{name:'Пропустить'}).click();await expect(page.locator('#how')).toBeInViewport();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
});
test('reduced motion uses direct chapter controls',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');await page.getByRole('button',{name:/Этап 3:/}).click();await expect(page.getByRole('heading',{name:'Свежесть в деталях.'})).toBeVisible();await page.getByRole('button',{name:/Этап 1:/}).click();await expect(page.getByRole('heading',{name:'Закупка. Без рутины.'})).toBeVisible();
});

test('Blender MP4 is served with byte ranges', async ({request})=>{
 const url='/motion/autosnab-scrub-hd-v2.mp4';
 const head=await request.head(url);expect(head.status()).toBe(200);
 expect(head.headers()['content-type']).toContain('video/mp4');
 expect(head.headers()['accept-ranges']).toBe('bytes');
 if(process.env.PLAYWRIGHT_BASE_URL){
  const ttl=/\bmax-age=(\d+)/.exec(head.headers()['cache-control']??'');
  expect(Number(ttl?.[1])).toBeGreaterThanOrEqual(45*86400);
 }else expect(head.headers()['cache-control']).toContain('immutable');
 const size=Number(head.headers()['content-length']);expect(size).toBeGreaterThan(1000000);
 const range=await request.get(url,{headers:{Range:'bytes=0-31'}});
 expect(range.status()).toBe(206);expect(range.headers()['content-range']).toBe('bytes 0-31/'+size);
 expect((await range.body()).length).toBe(32);
 const invalid=await request.get(url,{headers:{Range:'bytes='+size+'-'}});
 expect(invalid.status()).toBe(416);
});
test('Blender render seeks forward and backward without autoplay',async({page})=>{
 await page.goto('/');
 const supported=await page.evaluate(()=>Boolean(document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"')));
 test.skip(!supported,'Browser build lacks H.264 decoding');
 const scene=page.locator('.story-scene');
 await expect(scene).toHaveAttribute('data-preload','complete',{timeout:30000});
 await expect(scene).toHaveAttribute('data-media','video',{timeout:30000});
 expect(await scene.locator('video').evaluate(v=>(v as HTMLVideoElement).currentSrc.startsWith('blob:'))).toBeTruthy();
 await page.getByRole('button',{name:/Этап 5:/}).click();
 await expect.poll(async()=>Number(await scene.getAttribute('data-video-time')),{timeout:15000}).toBeGreaterThan(11);
 await page.getByRole('button',{name:/Этап 2:/}).click();
 await expect.poll(async()=>Number(await scene.getAttribute('data-video-time')),{timeout:15000}).toBeLessThan(4);
 expect(await scene.locator('video').evaluate(v=>(v as HTMLVideoElement).paused&&(v as HTMLVideoElement).muted)).toBeTruthy();
});

test('catalog uses the Blender product render',async({page})=>{await page.goto('/');const image=page.locator('.feature-milk .catalog-render');await image.scrollIntoViewIfNeeded();await expect.poll(()=>image.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);});
