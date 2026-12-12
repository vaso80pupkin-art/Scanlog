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
    expect(data.examples[0].features).toBeNull();
  });

  test('кнопка «не панель» сохраняет отрицательный crop и удаляет авто-зону из подсчёта', async ({ page }) => {
    await openApp(page);
    await setSyntheticPage(page);
    await page.evaluate(() => {
      toggleLearningMode();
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

  test('подтверждение правильной авто-зоны требует назначенного артикула и сохраняет положительный пример', async ({ page }) => {
    await openApp(page);
    await setSyntheticPage(page);
    await page.evaluate(() => {
      toggleLearningMode();
      zones = [{
        id: 'auto-positive', type: 'panel', auto: 1, x: 90, y: 70, w: 210, h: 170,
        pg: 0, realWidth: 2800, realHeight: 1200, panelArt: 'K01-127X', qty: 1
      }];
      renderList();
    });
    await expect(page.locator('.training-positive')).toBeVisible();
    await page.evaluate(async () => await confirmAutoZoneAsPanel(0));
    const sample = await page.evaluate(() => ({
      sample: learningData.examples[0],
      prediction: zones[0].trainingConfirmed
    }));
    expect(sample.sample).toMatchObject({
      id: 'panel:auto-positive', label: 'panel', article: 'K01-127X',
      annotationSource: 'user-confirmed-auto'
    });
    expect(sample.sample.imageDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(sample.prediction).toBe(1);
  });

  test('размеченные положительные и отрицательные прямоугольники меняют классификацию, а нехватка данных оставляет её неопределённой', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 120;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 320, 120);
      const colors = ['#2378bb', '#267aba', '#c34232', '#c04434', '#2479bb', '#c24333'];
      colors.forEach((color, index) => {
        ctx.fillStyle = color; ctx.fillRect(index * 48 + 8, 30, 40, 60);
      });
      pages = [{ label: 1, dataUrl: canvas.toDataURL('image/jpeg', 1), w: 320, h: 120, pdfPageNumber: 1 }];
      currentPageIndex = 0;
      const zonesForTraining = colors.slice(0, 2).map((_, index) => ({
        id: `p${index}`, type: 'panel', x: index * 48 + 8, y: 30, w: 40, h: 60, pg: 0, panelArt: 'K01-127X'
      })).concat(colors.slice(2, 4).map((_, index) => ({
        id: `n${index}`, type: 'panel', x: (index + 2) * 48 + 8, y: 30, w: 40, h: 60, pg: 0, panelArt: 'K01-127X'
      })));
      learningData.examples = [];
      for (let i = 0; i < zonesForTraining.length; i++) {
        const label = i < 2 ? 'panel' : 'not-panel';
        const sample = await makeLearningExample(zonesForTraining[i], label);
        sample.article = 'K01-127X';
        sample.features = Array(9).fill(0.99); // Import must not be allowed to override crop-derived features.
        learningData.examples.push(sample);
      }
      await rebuildLearningModel();
      const trained = !!learningModel;
      const rect = { x: 8, y: 30, w: 40, h: 60 };
      const image = await new Promise(resolve => {
        const img = new Image(); img.onload = () => resolve(img); img.src = pages[0].dataUrl;
      });
      const pixels = document.createElement('canvas');
      pixels.width = image.naturalWidth; pixels.height = image.naturalHeight;
      const pc = pixels.getContext('2d', { willReadFrequently: true }); pc.drawImage(image, 0, 0);
      const id = pc.getImageData(0, 0, pixels.width, pixels.height);
      const positive = classifyCandidateWithLearning({
        interiorStats: panelInteriorStats(id, pixels.width, pixels.height, rect),
        verticalStripeScore: verticalStripeScore(id, pixels.width, pixels.height, rect)
      }, { art: 'K01-127X' });
      const negativeRect = { x: 104, y: 30, w: 40, h: 60 };
      const negative = classifyCandidateWithLearning({
        interiorStats: panelInteriorStats(id, pixels.width, pixels.height, negativeRect),
        verticalStripeScore: verticalStripeScore(id, pixels.width, pixels.height, negativeRect)
      }, { art: 'K01-127X' });
      pages[0].geometryRects = [rect, negativeRect].map(bounds => ({
        ...bounds,
        interiorStats: panelInteriorStats(id, pixels.width, pixels.height, bounds),
        verticalStripeScore: verticalStripeScore(id, pixels.width, pixels.height, bounds),
        surfaceEvidence: true
      }));
      pages[0].geometryVersion = detectPanelRects.geometryVersion;
      img = document.createElement('canvas');
      img.width = canvas.width; img.height = canvas.height; img.src = canvas.toDataURL();
      currentPageIndex = 0; zones = []; pdfTexts = [];
      await autoDetectPanels({ internal: true, silent: true });
      const integrated = zones.map(zone => zone.learningPrediction);
      const serialized = JSON.stringify({ format: LEARNING_FILE_FORMAT, version: 2, examples: learningData.examples });
      learningData = { format: LEARNING_FILE_FORMAT, version: 2, examples: [], settings: null };
      learningFileLoaded = false; learningModel = null; window.alert = () => {};
      const input = { files: [new File([serialized], 'scanlog-learning.json', { type: 'application/json' })], value: 'scanlog-learning.json' };
      await loadLearningFile({ target: input });
      const importedCount = learningData.examples.length;
      const importedModel = !!learningModel;
      const importedPositive = classifyCandidateWithLearning({
        interiorStats: panelInteriorStats(id, pixels.width, pixels.height, rect),
        verticalStripeScore: verticalStripeScore(id, pixels.width, pixels.height, rect)
      }, { art: 'K01-127X' });
      learningData.examples = learningData.examples.slice(0, 1);
      await rebuildLearningModel();
      const insufficient = classifyCandidateWithLearning({ interiorStats: { meanColor: { r: 30, g: 100, b: 180 } } }, { art: 'K01-127X' });
      return { trained, positive, negative, integrated, importedCount, importedModel, importedPositive, insufficient };
    });
    expect(result.trained).toBe(true);
    expect(result.positive).toBe('panel');
    expect(result.negative).toBe('not-panel');
    expect(result.integrated).toEqual(['panel', 'not-panel']);
    expect(result.importedCount).toBe(4);
    expect(result.importedModel).toBe(true);
    expect(result.importedPositive).toBe('panel');
    expect(result.insufficient).toBe('untrained');
  });

  test('изменённая при повторном распознавании авто-зона теряет старое подтверждение', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(async () => {
      img = document.createElement('canvas');
      img.width = 1200; img.height = 900; img.src = 'data:image/png;base64,reconfirmation';
      pages = [{ label: 1, dataUrl: img.src, w: 1200, h: 900, texts: [] }];
      currentPageIndex = 0;
      zones = [{
        id: 'already-confirmed', type: 'panel', panelArt: 'H006-H', louverArt: null,
        x: 40, y: 50, w: 200, h: 300, realWidth: 777, realHeight: 888,
        qty: 3, pg: 0, auto: 1, articleManual: 1, sizeManual: 1,
        dimensionSource: 'manual', dimensionsAuto: 0, trainingConfirmed: 1
      }];
      pdfTexts = [{ s: 'Панель: K01-127X', x: 40, y: 720, w: 220, h: 16, ocr: 0 }];
      detectPanelRects = () => [{ x: 120, y: 140, w: 260, h: 360 }];
      await autoDetectPanels({ internal: true, silent: true });
      return { count: zones.length, confirmed: zones[0]?.trainingConfirmed, x: zones[0]?.x };
    });
    expect(result).toEqual({ count: 1, confirmed: undefined, x: 120 });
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
