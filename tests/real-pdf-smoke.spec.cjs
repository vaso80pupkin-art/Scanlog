const { test, expect } = require('@playwright/test');
const path = require('node:path');

const realPdf = path.join(__dirname, '..', '948 1й этаж развертка.pdf');

async function loadPdf(page) {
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
}

test('загружает сложную развёртку 948 первого этажа и сохраняет постраничную навигацию', async ({ page }) => {
  await loadPdf(page);
  await page.locator('#pgNext').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('2');
  await page.locator('#pgPrev').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('1');
});

test('автоматическое распознавание страницы 16 строит многоугольник ступенчатой панели', async ({ page }) => {
  await loadPdf(page);
  await page.evaluate(() => {
    window.confirm = () => false;
    window.prompt = () => '1000';
    window.alert = () => {};
  });
  await page.evaluate(() => gotoPage(15));
  await expect(page.locator('#pgCur')).toHaveText('16');
  await page.locator('#btnAutoDetect').click();
  await page.waitForFunction(() => !recognitionInProgress, null, { timeout: 60000 });
  const result = await page.evaluate(() => ({
    page: currentPageIndex,
    zones: zones.filter(zone => Number(zone.pg) === currentPageIndex).map(zone => ({
      type: zone.type,
      isPoly: Boolean(zone.isPoly),
      points: zone.points ? zone.points.length : 0,
      w: zone.w,
      h: zone.h
    })),
    otherPageZones: zones.filter(zone => Number(zone.pg) !== currentPageIndex).length
  }));
  expect(result.page).toBe(15);
  expect(result.otherPageZones).toBe(0);
  expect(result.zones.length).toBeGreaterThan(0);
  expect(result.zones.some(zone => zone.isPoly && zone.points >= 6)).toBe(true);
});
