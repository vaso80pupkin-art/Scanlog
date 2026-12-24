const { test, expect } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');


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

test('выбирает другой файл прямо из окна страниц и сохраняет окно при отмене выбора', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.pdfjsLib));
  const pdfBuffer = fs.readFileSync(path.join(__dirname, 'fixtures/two-pages.pdf'));
  await page.locator('#fileInput').setInputFiles({ name: 'first.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await expect(page.locator('#pdfModal')).toBeVisible();
  await expect(page.locator('#pdfThumbnails .pdf-page-card')).toHaveCount(2);

  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('#btnChooseAnotherPdf').click();
  const chooser = await chooserPromise;
  await expect(page.locator('#pdfModal')).toBeHidden();
  await chooser.setFiles({ name: 'replacement.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await expect(page.locator('#pdfModal')).toBeVisible();
  await expect(page.locator('#pdfThumbnails .pdf-page-card')).toHaveCount(2);

  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.locator('#btnChooseAnotherPdf')).toBeVisible();
  const mobileLayout = await page.evaluate(() => {
    const dialog = document.querySelector('#pdfModal .modal').getBoundingClientRect();
    const header = document.querySelector('#pdfModal .pdf-modal-header').getBoundingClientRect();
    const title = document.getElementById('pdfModalTitle').getBoundingClientRect();
    const button = document.getElementById('btnChooseAnotherPdf').getBoundingClientRect();
    return {
      fitsDialog: button.left >= dialog.left && button.right <= dialog.right,
      fitsHeader: button.right <= header.right && button.left >= header.left,
      overlapsTitle: title.left < button.right && title.right > button.left && title.top < button.bottom && title.bottom > button.top
    };
  });
  expect(mobileLayout.fitsDialog).toBe(true);
  expect(mobileLayout.fitsHeader).toBe(true);
  expect(mobileLayout.overlapsTitle).toBe(false);

  await page.evaluate(() => {
    reopenPdfModalAfterPicker = true;
    document.getElementById('pdfModal').style.display = 'none';
    document.getElementById('fileInput').dispatchEvent(new Event('cancel'));
  });
  await expect(page.locator('#pdfModal')).toBeVisible();
  await page.locator('#pdfThumbnails input').first().check();
  await page.locator('#btnLoadPdfPages').click();
  await expect(page.locator('#pdfModal')).toBeHidden();
  await expect(page.locator('#pdfFileNameText')).toHaveText('replacement.pdf');
});
