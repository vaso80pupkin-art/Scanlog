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

test('каталог фиксирует поля управления и прокручивает только панели', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#editorView')).toBeVisible();
  await page.evaluate(() => catOpen());

  const closeButtons = page.locator('#catM .cat-close-button');
  await expect(closeButtons).toHaveCount(2);
  await expect(closeButtons.first()).toContainText('Закрыть');
  await expect(closeButtons.last()).toContainText('Закрыть');

  const before = await page.evaluate(() => ({
    headerTop: document.querySelector('#catM .cath').getBoundingClientRect().top,
    footerBottom: document.querySelector('#catM .cat-footer').getBoundingClientRect().bottom,
    listClientHeight: document.getElementById('catG').clientHeight,
    listScrollHeight: document.getElementById('catG').scrollHeight
  }));
  expect(before.listScrollHeight).toBeGreaterThan(before.listClientHeight);

  const after = await page.evaluate(() => {
    const list = document.getElementById('catG');
    list.scrollTop = list.scrollHeight;
    return {
      scrollTop: list.scrollTop,
      headerTop: document.querySelector('#catM .cath').getBoundingClientRect().top,
      footerBottom: document.querySelector('#catM .cat-footer').getBoundingClientRect().bottom
    };
  });
  expect(after.scrollTop).toBeGreaterThan(0);
  expect(after.headerTop).toBe(before.headerTop);
  expect(after.footerBottom).toBe(before.footerBottom);

  await closeButtons.first().hover();
  await expect.poll(() => closeButtons.first().evaluate(el => getComputedStyle(el).color)).toBe('rgb(239, 68, 68)');
  await closeButtons.last().hover();
  await expect.poll(() => closeButtons.last().evaluate(el => getComputedStyle(el).color)).toBe('rgb(239, 68, 68)');
});
