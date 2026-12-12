const { test, expect } = require('@playwright/test');

test('все миниатюры каталога загружаются; отсутствуют только три согласованные позиции', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#editorView')).toBeVisible();
  await page.evaluate(() => catOpen());

  const result = await page.evaluate(async () => {
    const entries = Object.entries(window.THUMB_FILES || {});
    const failures = await Promise.all(entries.map(([art, src]) => new Promise(resolve => {
      const image = new Image();
      image.onload = () => resolve(null);
      image.onerror = () => resolve(`${art}: ${src}`);
      image.src = src;
    })));
    const cardsWithSamples = [...document.querySelectorAll('#catG .ct:not(.no)')];
    const catalogArticles = Object.entries(META_DEF).map(([key, item]) => item[5] || key);
    const manifestArticles = new Set(entries.map(([article]) => article));
    const missingArticles = catalogArticles.filter(article => !manifestArticles.has(article)).sort();
    const unexpectedArticles = [...manifestArticles].filter(article => !catalogArticles.includes(article)).sort();
    return {
      catalogCount: catalogArticles.length,
      manifestCount: entries.length,
      renderedCount: cardsWithSamples.length,
      expectedRenderedCount: catalogArticles.length - missingArticles.length,
      missingArticles,
      unexpectedArticles,
      failures: failures.filter(Boolean),
      firstCardImage: cardsWithSamples[0]?.style.backgroundImage || ''
    };
  });

  expect(result.catalogCount).toBe(58);
  expect(result.manifestCount).toBe(55);
  expect(result.missingArticles).toEqual(['K01-277A', 'M/K02-043T', 'M/Q-105A']);
  expect(result.unexpectedArticles).toEqual([]);
  expect(result.renderedCount).toBe(result.expectedRenderedCount);
  expect(result.failures).toEqual([]);
  expect(result.firstCardImage).toContain('assets/panel-thumbnails/');

  await page.locator('#catG .ct:not(.no)').first().click();
  await expect(page.locator('#catLb')).toBeVisible();
  await expect(page.locator('#clbI')).not.toHaveCSS('background-image', 'none');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#catG .ct:not(.no)')).toHaveCount(result.expectedRenderedCount);
  await expect(page.locator('#catLb')).toBeVisible();
  await expect(page.locator('#clbI')).not.toHaveCSS('background-image', 'none');
});
