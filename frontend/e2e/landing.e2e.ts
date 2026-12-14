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
