import { expect, test, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';
import { readFile } from 'node:fs/promises';

async function openApp(page: Page) {
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Рабочая область закупки' })).toBeVisible();
  await expect(page.getByText(/Backend · rules|Backend API · rules/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Список', exact: true }).click();
}

async function navigate(page: Page, section: string) {
  const closeAssistant = page.getByRole('button', { name: 'Закрыть помощника' });
  if (await closeAssistant.isVisible()) await closeAssistant.click();
  const menu = page.getByRole('button', { name: 'Открыть меню' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible();
}

async function ask(page: Page, text: string, keepAssistantOpen = false) {
  const mobileAssistant = page.getByRole('button', { name: 'Открыть помощника' });
  if (await mobileAssistant.isVisible()) await mobileAssistant.click();
  await page.getByRole('textbox', { name: 'Сообщение для помощника' }).fill(text);
  await page.getByRole('button', { name: /Отправить/ }).click();
  if (!keepAssistantOpen) {
    const close = page.getByRole('button', { name: 'Закрыть помощника' });
    if (await close.isVisible()) await close.click();
  }
}

test('русский контрольный запрос, предложение, излишек и скриншот рабочего стола', async ({ page }, info) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Одна позиция' }).click();
  await ask(page, '750 г сливочного масла 82,5%');
  await expect(page.getByText('P022', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('920 ₽', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/излишек 250 г/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('desktop-purchase.png'), fullPage: true });
  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт CSV' }).click();
  expect((await csvDownload).suggestedFilename()).toBe('autosnab-zakupka.csv');
  await page.getByRole('button', { name: 'Сравнить' }).click();
  const comparison = page.getByRole('dialog', { name: 'Сравнение допустимых предложений' });
  await expect(comparison).toBeVisible();
  await expect(comparison.getByText(/P022/).first()).toBeVisible();
});

test('полная корзина, контекстное уточнение количества и сохранение истории', async ({ page }) => {
  await openApp(page);
  await ask(page, 'Нужно 12 л молока 3,2% пастеризованного и 45 яиц С1');
  await expect(page.getByText('1 980 ₽', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/P043/).first()).toBeVisible();
  await expect(page.getByText(/излишек 45 шт/)).toBeVisible();
  await ask(page, 'измени количество яиц до 90 шт');
  await expect(page.getByText(/излишек 0 шт/)).toBeVisible();
  await expect(page.getByText(/12 л/).first()).toBeVisible();
  await navigate(page, 'История');
  await expect(page.getByText('1 980 ₽', { exact: false }).first()).toBeVisible();
  await navigate(page, 'Аналитика');
  await expect(page.getByText('Расходы по поставщикам')).toBeVisible();
});

test('chat removes a product, undoes the change, and explains the selected offer', async ({ page }) => {
  await openApp(page);
  await ask(page, '1 л пастеризованного молока 3,2%', true);
  await expect(page.getByText('95 ₽', { exact: true }).first()).toBeVisible();
  await ask(page, 'удали молоко из корзины', true);
  await expect(page.locator('.chat-messages').getByText(/Удалил .* из корзины/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Пока нет рассчитанных товаров' })).toBeVisible();
  await ask(page, 'отмени последнее действие', true);
  await expect(page.locator('.chat-messages').getByText(/Отменил последнее изменение/)).toBeVisible();
  await expect(page.getByText('95 ₽', { exact: true }).first()).toBeVisible();
  const closeAssistant = page.getByRole('button', { name: 'Закрыть помощника' });
  if (await closeAssistant.isVisible()) await closeAssistant.click();
  await page.getByRole('button', { name: 'Почему?' }).click();
  const explanation = page.getByRole('dialog', { name: 'Почему выбрано это предложение?' });
  await expect(explanation).toBeVisible();
  await expect(explanation.getByText(/Ваш запрос:/)).toBeVisible();
  await expect(explanation.getByText(/Точное совпадение/)).toBeVisible();
});

test('rejects partial basket when stock is insufficient and recovers on a following request', async ({ page }) => {
  await openApp(page);
  await ask(page, '1000 литров пастеризованного молока 3,2% и 45 яиц С1');
  await expect(page.getByText('no_compatible_in_stock_offer').first()).toBeVisible();
  await page.getByRole('button', { name: /Новая заявка/ }).click();
  await page.getByRole('button', { name: 'Одна позиция' }).click();
  await ask(page, '1 л пастеризованного молока 3,2%');
  await expect(page.getByText('95 ₽', { exact: true }).first()).toBeVisible();
});

test('catalog, suppliers, import CSV/XLSX and official JSON export', async ({ page }) => {
  await openApp(page);
  await navigate(page, 'Каталог');
  await page.getByRole('textbox', { name: 'Поиск по каталогу' }).fill('P022');
  await expect(page.locator('.catalog-row').filter({ hasText: 'P022' })).toBeVisible();
  await navigate(page, 'Поставщики');
  await expect(page.locator('.supplier-card')).toHaveCount(5);
  await expect(page.locator('.supplier-card').filter({ hasText: 'S3' })).toContainText('1 000 ₽');
  await navigate(page, 'Импорт');
  await page.locator('input[type=file]').setInputFiles({ name: 'needs.csv', mimeType: 'text/csv', buffer: Buffer.from('text\n"1 кг сливочного масла 82,5%"') });
  await expect(page.getByRole('heading', { name: /Предварительный просмотр/ })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить на расчёт' }).click();
  await expect(page.getByRole('heading', { name: 'Ответ пакетного API' })).toBeVisible();
  const jsonDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт конкурсного JSON' }).click();
  const downloaded = await jsonDownload;
  expect(downloaded.suggestedFilename()).toBe('autosnab-submission.json');
  const answers = JSON.parse(await readFile(await downloaded.path(), 'utf8'));
  expect(answers).toHaveLength(1);
  expect(answers[0]).toMatchObject({ status: 'exact', offer_id: 'P022', packs: 1, total_rub: 920 });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['text'], ['1 л пастеризованного молока 3,2%']]), 'Закупка');
  const xlsx = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  await page.locator('input[type=file]').setInputFiles({ name: 'needs.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx });
  await expect(page.getByRole('heading', { name: /Предварительный просмотр/ })).toBeVisible();
  const pasted = page.getByRole('textbox', { name: /Или вставьте табличный текст/ });
  await expect(page.locator('.import-table input').first()).toHaveValue('1 л пастеризованного молока 3,2%');
  await pasted.fill('Товар\tКоличество\tЕдиница\nСливочное масло 82,5%\t1\tкг');
  await page.getByRole('button', { name: 'Подготовить строки' }).click();
  await expect(page.locator('.import-table input').first()).toHaveValue('Сливочное масло 82,5% 1 кг');
});

test('mobile navigation and layout remain usable', async ({ page }, info) => {
  test.skip(test.info().project.name !== 'mobile-chromium', 'mobile-only check');
  await openApp(page);
  await expect(page.locator('.api-chip-status')).toBeVisible();
  expect(await page.locator('.topbar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await expect(page.getByRole('navigation', { name: 'Разделы' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name: /Каталог/ }).click();
  await expect(page.getByRole('heading', { name: 'Каталог' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('mobile-catalog.png'), fullPage: true });
});

test('cancels a delayed request and restores operation after a transient API failure', async ({ page }) => {
  await openApp(page);
  let hold = true;
  await page.route('**/api/v1/conversation/turn', async (route) => {
    if (!hold) return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    hold = false;
    await route.continue().catch(() => undefined);
  });
  await ask(page, '1 кг риса длиннозерного', true);
  await page.getByRole('button', { name: 'Отменить' }).click();
  await expect(page.getByText('Запрос отменён.').first()).toBeVisible();
  await page.unroute('**/api/v1/conversation/turn');
  await page.route('**/api/v1/conversation/turn', async (route) => route.abort('failed'));
  await ask(page, '1 л молока пастеризованного 3,2%');
  const mobileAssistant = page.getByRole('button', { name: 'Открыть помощника' });
  if (await mobileAssistant.isVisible()) await mobileAssistant.click();
  await expect(page.getByText(/Не удалось связаться с backend/).first()).toBeVisible();
  const closeAssistant = page.getByRole('button', { name: 'Закрыть помощника' });
  if (await closeAssistant.isVisible()) await closeAssistant.click();
  await page.unroute('**/api/v1/conversation/turn');
  await page.getByRole('button', { name: 'Одна позиция' }).click();
  await ask(page, '1 л молока пастеризованного 3,2%');
  await expect(page.getByText('95 ₽', { exact: true }).first()).toBeVisible();
});


test('assistant composer stays in viewport on the full catalog and sends a request without leaving it', async ({ page }, info) => {
  await openApp(page);
  await navigate(page, 'Каталог');
  await expect(page.locator('.catalog-row')).toHaveCount(50);
  // Do not filter the catalog: its intrinsic height triggered the original bug.
  await page.locator('.main-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
  const mobileAssistant = page.getByRole('button', { name: 'Открыть помощника' });
  if (await mobileAssistant.isVisible()) await mobileAssistant.click();
  const composer = page.getByRole('textbox', { name: 'Сообщение для помощника' });
  const send = page.getByRole('button', { name: /Отправить/ });
  await expect(composer).toBeInViewport({ ratio: 1 });
  await expect(send).toBeInViewport({ ratio: 1 });
  await composer.fill('12 л молока 3,2% пастеризованного и 45 яиц С1');
  await send.click();
  await expect(page.locator('.chat-messages').getByText(/Корзина пересчитана.*1980/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Каталог', exact: true })).toBeVisible();
  await expect(composer).toBeInViewport({ ratio: 1 });
  await expect(send).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('catalog-with-assistant.png') });
  for (const section of ['Поставщики', 'Импорт', 'История', 'Аналитика', 'О продукте']) {
    await navigate(page, section);
    if (await mobileAssistant.isVisible()) await mobileAssistant.click();
    await expect(composer).toBeInViewport({ ratio: 1 });
    await expect(send).toBeInViewport({ ratio: 1 });
  }
});


test('large import paginates preview, uses deterministic chunks and exports every ID', async ({page}) => {
  await openApp(page);
  await navigate(page,'Импорт');
  const requests=Array.from({length:1201},(_,i)=>({request_id:'bulk-'+i,text:i%2?'750 г сливочного масла 82,5%':'Молоко коровье безлактозное 3,2% 2 л'}));
  await page.locator('input[type=file]').setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(requests))});
  await expect(page.getByRole('heading',{name:'Предварительный просмотр · 1201'})).toBeVisible();
  await expect(page.locator('.import-table tbody tr')).toHaveCount(100);
  await page.getByRole('button',{name:'Далее',exact:true}).click();
  await expect(page.getByText('bulk-100',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Отправить на расчёт'}).click();
  await expect(page.getByRole('heading',{name:'Ответ пакетного API'})).toBeVisible({timeout:30000});
  await expect(page.getByText(/Правила \(без LLM\).*1201 строк/)).toBeVisible();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Экспорт конкурсного JSON'}).click();
  const answers=JSON.parse(await readFile(await (await download).path(),'utf8'));
  expect(answers).toHaveLength(1201);
  expect(new Set(answers.map((a:any)=>a.request_id)).size).toBe(1201);
  expect(answers[1]).toMatchObject({offer_id:'P022',total_rub:920});
  expect(answers[0].status).toBe('no_match');
  expect(Object.keys(answers[0]).sort()).toEqual(['request_id','status','offer_id','packs','quantity','unit','total_rub'].sort());
});

test('default guest flow uses single-item rules even after account bootstrap', async ({page})=>{
  await openApp(page);
  await ask(page,'Яйца С1, 5 шт.');
  await expect(page.getByText('110 ₽',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('P041',{exact:false}).first()).toBeVisible();
  await page.getByRole('button',{name:'Новая заявка'}).click();
  await ask(page,'Масло 82,5%, 181 г');
  await expect(page.getByText('378 ₽',{exact:true}).first()).toBeVisible();
});
