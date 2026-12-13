const { test, expect } = require('@playwright/test');
const path = require('node:path');


test('успешно загружает настоящий двухстраничный PDF через PDF.js', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.pdfjsLib));
  await expect(page.locator('#sidebar .sidebar-hint')).toContainText('Загрузите PDF');
  await expect(page.locator('.workspace #pdfFileFooter')).toBeVisible();

  await page.locator('#fileInput').setInputFiles(path.join(__dirname, 'fixtures/two-pages.pdf'));

  await expect(page.locator('#pdfModal')).toBeVisible();
  await expect(page.locator('#pdfThumbnails .pdf-page-card')).toHaveCount(2);
  await expect(page.locator('#pdfStatusText')).toContainText('Найдено страниц: 2');

  await page.locator('#pdfThumbnails input').nth(0).check();
  await page.locator('#pdfThumbnails input').nth(1).check();
  await expect(page.locator('#btnLoadPdfPages')).toBeEnabled();
  await page.locator('#btnLoadPdfPages').click();

  await expect(page.locator('#pdfModal')).toBeHidden();
  await expect(page.locator('#pgTotal')).toHaveText('2');
  await expect(page.locator('#canvas')).toHaveCSS('display', 'block');
  await page.locator('#pgNext').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('2');
  await page.locator('#pgPrev').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('1');
  await page.locator('#pgNext').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('2');
  await expect(page.locator('.page-thumb')).toHaveCount(2);
  await expect(page.locator('#pdfFileNameText')).toHaveText('two-pages.pdf');
  await expect.poll(() => page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('forone_proj_' + currentProjectId) || '{}');
    return state.pdfFileName || '';
  })).toBe('two-pages.pdf');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#projectsView')).toBeVisible();
  await page.locator('.project-card').first().click();
  await expect(page.locator('#pdfFileNameText')).toHaveText('two-pages.pdf');
});
