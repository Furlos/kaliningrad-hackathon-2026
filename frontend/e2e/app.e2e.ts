import { expect, test, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';

async function openApp(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Рабочая область закупки' })).toBeVisible();
  await expect(page.getByText(/Backend · rules|Backend API · rules/i).first()).toBeVisible();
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
  await expect(page.getByRole('dialog', { name: 'Сравнение допустимых предложений' })).toBeVisible();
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
  await page.getByRole('button', { name: 'История' }).click();
  await expect(page.getByText('1 980 ₽', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Аналитика' }).click();
  await expect(page.getByText('Расходы по поставщикам')).toBeVisible();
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
  await page.getByRole('button', { name: 'Каталог' }).click();
  await expect(page.getByText('Официальный синтетический каталог предложений.')).toBeVisible();
  await page.getByRole('button', { name: 'Поставщики' }).click();
  await expect(page.getByText('Тарифы и наличие по пяти поставщикам.')).toBeVisible();
  await page.getByRole('button', { name: 'Импорт' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'needs.csv', mimeType: 'text/csv', buffer: Buffer.from('text\n1 кг сливочного масла 82,5%') });
  await expect(page.getByRole('heading', { name: /Предварительный просмотр/ })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить на расчёт' }).click();
  await expect(page.getByRole('heading', { name: 'Ответ пакетного API' })).toBeVisible();
  const jsonDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт конкурсного JSON' }).click();
  expect((await jsonDownload).suggestedFilename()).toBe('autosnab-submission.json');

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['text'], ['1 л пастеризованного молока 3,2%']]), 'Закупка');
  const xlsx = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  await page.locator('input[type=file]').setInputFiles({ name: 'needs.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx });
  await expect(page.getByRole('heading', { name: /Предварительный просмотр/ })).toBeVisible();
  const pasted = page.getByRole('textbox', { name: /Или вставьте табличный текст/ });
  await pasted.fill('Товар\tКоличество\tЕдиница\n1 кг сливочного масла 82,5%\t1\tкг');
  await pasted.press('Tab');
  await expect(page.getByRole('heading', { name: /Предварительный просмотр/ })).toBeVisible();
});

test('mobile navigation and layout remain usable', async ({ page }, info) => {
  test.skip(test.info().project.name !== 'mobile-chromium', 'mobile-only check');
  await openApp(page);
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
