const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function loadPdf(page, fileName, pageCount) {
  const realPdf = path.join(__dirname, '..', fileName);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.pdfjsLib));
  await page.locator('#fileInput').setInputFiles(realPdf);
  await expect(page.locator('#pdfModal')).toBeVisible();
  await expect(page.locator('#pdfStatusText')).toContainText(`Найдено страниц: ${pageCount}`, { timeout: 30000 });
  await expect(page.locator('#pdfThumbnails .pdf-page-card')).toHaveCount(pageCount);
  await page.locator('#pdfThumbnails input').evaluateAll(inputs => {
    inputs.forEach(input => {
      if (!input.checked) input.click();
    });
  });
  await expect(page.locator('#btnLoadPdfPages')).toBeEnabled();
  await page.locator('#btnLoadPdfPages').click();
  await expect(page.locator('#pdfModal')).toBeHidden();
  await expect(page.locator('#pgTotal')).toHaveText(String(pageCount));
  await expect(page.locator('#canvas')).toHaveCSS('display', 'block');
}

test('загружает сложную развёртку 948 первого этажа и сохраняет постраничную навигацию', async ({ page }) => {
  await loadPdf(page, '948 1й этаж развертка.pdf', 27);
  await page.locator('#pgNext').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('2');
  await page.locator('#pgPrev').dispatchEvent('click');
  await expect(page.locator('#pgCur')).toHaveText('1');
});

test('автоматическое распознавание страницы 16 создаёт прямоугольник для ручной коррекции ступенчатой панели', async ({ page }) => {
  await loadPdf(page, '948 1й этаж развертка.pdf', 27);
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
    candidatePolygonCount: (pages[currentPageIndex]?.geometryRects || []).filter(rect => rect.isPoly && rect.points?.length >= 6).length,
    otherPageZones: zones.filter(zone => Number(zone.pg) !== currentPageIndex).length
  }));
  expect(result.page).toBe(15);
  expect(result.otherPageZones).toBe(0);
  expect(result.zones.length).toBeGreaterThan(0);
  expect(result.zones.every(zone => !zone.isPoly && zone.points === 0)).toBe(true);
  expect(result.candidatePolygonCount).toBeGreaterThan(0);
});

test('пакетное распознавание первого этажа не смешивает зоны между 27 страницами', async ({ page }) => {
  test.setTimeout(180000);
  await loadPdf(page, '948 1й этаж развертка.pdf', 27);
  await page.evaluate(async () => {
    window.confirm = () => true;
    window.alert = () => {};
    await batchAutoDetectPanels();
  });
  const result = await page.evaluate(() => ({
    currentPage: currentPageIndex,
    pageCount: pages.length,
    zoneCount: zones.length,
    invalidPages: zones.filter(zone => !Number.isInteger(Number(zone.pg)) || Number(zone.pg) < 0 || Number(zone.pg) >= pages.length).length,
    polygonCount: zones.filter(zone => zone.isPoly && zone.points && zone.points.length >= 6).length,
    pagesWithZones: [...new Set(zones.map(zone => Number(zone.pg)))].sort((a, b) => a - b)
  }));
  expect(result.currentPage).toBe(0);
  expect(result.pageCount).toBe(27);
  expect(result.zoneCount).toBeGreaterThan(0);
  expect(result.invalidPages).toBe(0);
  expect(result.polygonCount).toBe(0);
  expect(result.pagesWithZones.every(index => index >= 0 && index < 27)).toBe(true);
});

test('пакетное распознавание второго этажа сохраняет привязку зон к трём страницам', async ({ page }) => {
  test.setTimeout(120000);
  await loadPdf(page, '948 2й этаж развертка.pdf', 3);
  await page.evaluate(async () => {
    window.confirm = () => true;
    window.alert = () => {};
    await batchAutoDetectPanels();
  });
  const result = await page.evaluate(() => ({
    currentPage: currentPageIndex,
    pageCount: pages.length,
    invalidPages: zones.filter(zone => !Number.isInteger(Number(zone.pg)) || Number(zone.pg) < 0 || Number(zone.pg) >= pages.length).length,
    pagesWithZones: [...new Set(zones.map(zone => Number(zone.pg)))].sort((a, b) => a - b),
    pageZoneCounts: pages.map((_, index) => zones.filter(zone => Number(zone.pg) === index).length)
  }));
  expect(result.currentPage).toBe(0);
  expect(result.pageCount).toBe(3);
  expect(result.invalidPages).toBe(0);
  expect(result.pagesWithZones.every(index => index >= 0 && index < 3)).toBe(true);
  expect(result.pageZoneCounts.some(count => count > 0)).toBe(true);
});

test('пакетное распознавание 974 обрабатывает только развёртку и не синтезирует зоны поверх непокрытой полосы', async ({ page }) => {
  test.setTimeout(180000);
  await loadPdf(page, '974 визуал и развертка .pdf', 3);
  await page.evaluate(() => {
    window.confirm = () => true;
    window.prompt = () => '';
    window.alert = () => {};
  });
  await page.locator('#btnBatchDetect').click();
  await page.waitForFunction(() => !recognitionInProgress, null, { timeout: 160000 });
  const result = await page.evaluate(() => ({
    currentPage: currentPageIndex,
    pageCount: pages.length,
    pageRoles: pages.map(page => page.role),
    pageZoneCounts: pages.map((_, index) => zones.filter(zone => Number(zone.pg) === index).length),
    dimensions: zones.map(zone => [Number(zone.realWidth) || 0, Number(zone.realHeight) || 0])
  }));
  expect(result.currentPage).toBe(0);
  expect(result.pageCount).toBe(3);
  expect(result.pageRoles[0]).toBe('reference');
  expect(result.pageZoneCounts[0]).toBe(0);
  expect(result.pageZoneCounts[1]).toBe(0);
  expect(result.pageZoneCounts[2]).toBe(4);
  expect(result.dimensions.every(([width, height]) => width <= 6000 && height <= 6000)).toBe(true);
});
