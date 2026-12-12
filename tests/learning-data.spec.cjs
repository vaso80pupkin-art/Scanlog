const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function openApp(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#editorView')).toBeVisible();
}

async function setSyntheticPage(page) {
  await page.evaluate(() => {
    const source = document.createElement('canvas');
    source.width = 400;
    source.height = 300;
    const context = source.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, source.width, source.height);
    context.fillStyle = '#2378bb';
    context.fillRect(90, 70, 210, 170);
    pages = [{ label: 1, dataUrl: source.toDataURL('image/jpeg', 0.95), w: 400, h: 300, pdfPageNumber: 7 }];
    currentPageIndex = 0;
  });
}

async function downloadLearningData(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.evaluate(async () => await downloadLearningFile());
  const download = await downloadPromise;
  const path = await download.path();
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

test.describe('Сбор размеченных примеров Scanlog', () => {
  test('ручной многоугольник экспортируется с фрагментом изображения, геометрией и размерами', async ({ page }) => {
    await openApp(page);
    await setSyntheticPage(page);
    await page.evaluate(() => {
      zones = [{
        id: 'manual-poly-test', type: 'louver', x: 100, y: 80, w: 190, h: 145,
        points: [{ x: 100, y: 80 }, { x: 290, y: 80 }, { x: 290, y: 170 }, { x: 220, y: 170 }, { x: 220, y: 225 }, { x: 100, y: 225 }],
        isPoly: true, pg: 0, realWidth: 1270, realHeight: 2810, louverArt: 'K01-17N', qty: 1
      }];
    });

    const data = await downloadLearningData(page);
    expect(data.version).toBe(2);
    expect(data.examples).toHaveLength(1);
    expect(data.examples[0]).toMatchObject({
      id: 'louver:manual-poly-test', label: 'louver', type: 'louver', article: 'K01-17N',
      page: 1, pdfPageNumber: 7, realWidth: 1270, realHeight: 2810,
      annotationSource: 'user-drawn-zone'
    });
    expect(data.examples[0].imageDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.examples[0].geometry.shape).toBe('polygon');
    expect(data.examples[0].geometry.coordinateSpace).toBe('sample-image-pixels');
    expect(data.examples[0].geometry.points).toHaveLength(6);
    expect(data.examples[0].geometry.x).toBeGreaterThan(0);
  });

  test('кнопка «не панель» сохраняет отрицательный crop и удаляет авто-зону из подсчёта', async ({ page }) => {
    await openApp(page);
    await setSyntheticPage(page);
    await page.evaluate(() => {
      zones = [{
        id: 'auto-false-positive', type: 'panel', auto: 1, x: 90, y: 70, w: 210, h: 170,
        pg: 0, realWidth: 2800, realHeight: 1200, panelArt: 'K01-127X', qty: 1
      }];
      renderList();
    });
    await expect(page.locator('.training-negative')).toBeVisible();

    await page.evaluate(async () => await markZoneNotPanel(0));
    const state = await page.evaluate(() => ({
      zones: zones.length,
      examples: learningData.examples.map(example => ({ label: example.label, annotationSource: example.annotationSource, hasImage: !!example.imageDataUrl }))
    }));
    expect(state.zones).toBe(0);
    expect(state.examples).toEqual([{
      label: 'not-panel', annotationSource: 'user-rejected-candidate', hasImage: true
    }]);

    const data = await downloadLearningData(page);
    expect(data.examples).toHaveLength(1);
    expect(data.examples[0].label).toBe('not-panel');
    expect(data.examples[0].geometry.shape).toBe('rect');
    expect(data.examples[0].imageDataUrl).toMatch(/^data:image\/jpeg;base64,/);
  });

  test('импорт файла версии 1 сохраняет его записи как старые примеры без метки изображения', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => validateLearningData({
      format: LEARNING_FILE_FORMAT,
      version: 1,
      updatedAt: null,
      examples: [{ page: 1, x: 4, y: 5, w: 100, h: 200, type: 'panel' }]
    }));
    expect(result.version).toBe(2);
    expect(result.examples).toHaveLength(1);
    expect(result.examples[0].label).toBe('legacy-unlabeled');
    expect(result.examples[0].imageDataUrl).toBeNull();
  });

  test('корневой шаблон JSON создан под формат версии 2 и не содержит выдуманных примеров', async () => {
    const data = JSON.parse(await fs.readFile(path.join(__dirname, '..', 'scanlog-learning.json'), 'utf8'));
    expect(data).toMatchObject({ format: 'scanlog-learning', version: 2, examples: [] });
  });
});
