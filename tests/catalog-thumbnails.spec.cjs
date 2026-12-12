const { test, expect } = require('@playwright/test');

test('все миниатюры каталога загружаются локально и открываются на мобильном экране', async ({ page }) => {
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
    const catalogArticles = new Set(Object.values(META).map(item => item.art));
    return {
      manifestCount: entries.length,
      renderedCount: cardsWithSamples.length,
      expectedRenderedCount: entries.filter(([article]) => catalogArticles.has(article)).length,
      failures: failures.filter(Boolean),
      firstCardImage: cardsWithSamples[0]?.style.backgroundImage || ''
    };
  });

  expect(result.manifestCount).toBeGreaterThanOrEqual(54);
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
