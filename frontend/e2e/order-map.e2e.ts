import { expect,test } from '@playwright/test';
test('order map uses actual API quote and shows supplier, list fallback and motion',async({page},info)=>{
 await page.goto('/app');await expect(page.getByRole('heading',{name:'Рабочая область закупки'})).toBeVisible();
 await expect(page.getByText(/Backend · rules|Backend API · rules/i).first()).toBeVisible();
 const open=page.getByRole('button',{name:'Открыть помощника'});if(await open.isVisible())await open.click();
 await page.getByRole('textbox',{name:'Сообщение для помощника'}).fill('750 г сливочного масла 82,5%; 12 л пастеризованного молока 3,2%; 60 яиц С1');
 await page.getByRole('button',{name:/Отправить/}).click();
 const close=page.getByRole('button',{name:'Закрыть помощника'});if(await close.isVisible())await close.click();
 const map=page.getByTestId('order-map');await expect(map).toBeVisible();await expect(map.getByTestId('product-node')).toHaveCount(3);
 await expect(map.locator('.om-center')).toContainText('2 900 ₽');
 await map.getByTestId('product-node').filter({hasText:'Масло'}).click();await expect(map.getByLabel('Подробности товара')).toContainText('P022');
 await expect(map.getByLabel('Подробности товара')).toContainText('S5');
 await page.screenshot({path:info.outputPath('neural-order-map.png'),fullPage:true});
 await map.getByRole('button',{name:'Редактировать в списке'}).click();await expect(page.locator('.order-table tbody tr')).toHaveCount(3);
 await page.getByRole('button',{name:'Карта заказа'}).click();await expect(map).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
