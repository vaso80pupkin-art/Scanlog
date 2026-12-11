const { test, expect } = require('@playwright/test');
const path = require('node:path');

const realPdf = path.join(__dirname, '..', '948 1й этаж развертка.pdf');

test('загружает сложную развёртку 948 первого этажа и сохраняет постраничную навигацию', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.pdfjsLib));

  await page.locator('#fileInput').setInputFiles(realPdf);

  await expect(page.locator('#pdfModal')).toBeVisible();
  await expect(page.locator('#pdfStatusText')).toContainText('Найдено страниц: 27', { timeout: 30000 });
  await expect(page.locator('#pdfThumbnails .pdf-page-card')).toHaveCount(27);

  await page.locator('#pdfThumbnails input').evaluateAll(inputs => {
    inputs.forEach(input => {
      if (!input.checked) input.click();
    });
  });
  await expect(page.locator('#btnLoadPdfPages')).toBeEnabled();
  await page.locator('#btnLoadPdfPages').click();

  await expect(page.locator('#pdfModal')).toBeHidden();
  await expect(page.locator('#pgTotal')).toHaveText('27');
  await expect(page.locator('#canvas')).toHaveCSS('display', 'block');

  await page.locator('#pgNext').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('2');
  await page.locator('#pgPrev').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('1');
});
