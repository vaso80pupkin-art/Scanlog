const { test, expect } = require('@playwright/test');
test.describe.configure({ mode: 'serial' });

async function startWithCleanProject(page) {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/');
  await page.waitForFunction(() => document.getElementById('editorView')?.style.display === 'flex');
  await page.evaluate(async () => { await openProject(currentProjectId); });
}

test('выбирает узкий локальный повторный OCR-кроп и сохраняет подтверждённые цифры из исходного токена', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => ({
    region: ocrDigitRetryRegion({ text: '31861', confidence: 0, bbox: { x0: 579, y0: 892, x1: 641, y1: 902 } }, 1521, 1075),
    recovered: ocrRetryDigits('31861', '186'),
    unrelated: ocrRetryDigits('31861', '605'),
    confident: ocrDigitRetryRegion({ text: '31861', confidence: 90, bbox: { x0: 579, y0: 892, x1: 641, y1: 902 } }, 1521, 1075),
    short: ocrDigitRetryRegion({ text: '1210', confidence: 0, bbox: { x0: 579, y0: 892, x1: 641, y1: 902 } }, 1521, 1075),
    uncertainEnough: ocrDigitRetryRegion({ text: '31861', confidence: 20, bbox: { x0: 579, y0: 892, x1: 641, y1: 902 } }, 1521, 1075)
  }));
  expect(result.region).toEqual({ x: 570, y: 875, w: 65, h: 52 });
  expect(result.recovered).toBe('186');
  expect(result.unrelated).toBe('');
  expect(result.confident).toBeNull();
  expect(result.short).toBeNull();
  expect(result.uncertainEnough).toBeNull();
});

test('разбирает несколько панелей и луверов из нижнего левого штампа', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    Object.defineProperty(img, 'width', { value: 1000, configurable: true });
    Object.defineProperty(img, 'height', { value: 1000, configurable: true });
    pdfTexts = [
      { s: 'Панель: K01-127X', x: 40, y: 720, w: 220, h: 16, ocr: 0 },
      { s: 'Панель: H006-H', x: 40, y: 748, w: 180, h: 16, ocr: 0 },
      { s: 'Лувер: K01-17N', x: 40, y: 776, w: 170, h: 16, ocr: 0 },
      { s: 'Лувер: K01-17N#160GS', x: 40, y: 804, w: 220, h: 16, ocr: 0 }
    ];
    return readStamp().materials;
  });
  expect(result).toEqual([
    { type: 'panel', art: 'K01-127X', raw: 'K01-127X' },
    { type: 'panel', art: 'H006-H', raw: 'H006-H' },
    { type: 'louver', art: 'K01-17N', raw: 'K01-17N' },
    { type: 'louver', art: 'K01-17N#160GS', raw: 'K01-17N#160GS' }
  ]);
});

test('одиночное распознавание передаёт этапы и реальный logger-процент OCR', async ({ page }) => {
  await startWithCleanProject(page);
  const result = await page.evaluate(async () => {
    img = document.createElement('canvas'); img.width = 1200; img.height = 900; img.src = 'synthetic-single-image';
    pages = [{ label: 1, texts: [] }]; currentPageIndex = 0; zones = []; pdfTexts = [];
    detectPanelRects = () => [{ x: 120, y: 140, w: 260, h: 360 }];
    let scaleCalls = 0; scaleFromTexts = () => ++scaleCalls === 1 ? 0 : 1;
    window.alert = () => {}; saveState = () => {}; scheduleSave = () => {};
    const originalTesseract = window.Tesseract;
    const originalSetProgress = setRecognitionButtonProgress;
    const events = [];
    setRecognitionButtonProgress = (button, prefix, percent, stage) => {
      events.push({ id: button && button.id, prefix, percent, stage });
      originalSetProgress(button, prefix, percent, stage);
    };
    window.Tesseract = {
      createWorker: async (language, oem, options) => {
        options.logger({ status: 'loading tesseract core', progress: 0 });
        options.logger({ status: 'loading tesseract core', progress: 1 });
        options.logger({ status: 'loading language traineddata', progress: 0 });
        options.logger({ status: 'loading language traineddata', progress: 0.5 });
        options.logger({ status: 'loading language traineddata', progress: 1 });
        return {
        setParameters: async () => {},
        recognize: async () => {
          options.logger({ status: 'recognizing text', progress: 0.5 });
          return { data: { words: [] } };
        },
        terminate: async () => {}
        };
      }
    };
    const outcome = await autoDetectPanels({ silent: true });
    clearTimeout(saveTimeout); localStorage.clear();
    setRecognitionButtonProgress = originalSetProgress;
    window.Tesseract = originalTesseract;
    return { outcome, events, buttonText: document.getElementById('btnAutoDetect').innerText, disabled: document.getElementById('btnAutoDetect').disabled };
  });
  expect(result.outcome.recognized).toBe(1);
  expect(result.events.map(event => event.stage)).toEqual(expect.arrayContaining(['подготовка', 'контуры 1/2', 'контуры 2/2', 'загрузка OCR-ядра', 'загрузка языковых данных', 'подготовка изображения OCR', 'OCR 1/2', 'OCR 2/2', 'привязка размеров', 'сохранение результата', 'готово']));
  expect(result.events.some(event => event.stage === 'загрузка языковых данных' && event.percent > 58 && event.percent < 65)).toBe(true);
  expect(result.events.some(event => event.stage === 'OCR 1/2' && event.percent > 63 && event.percent < 75)).toBe(true);
  expect(result.buttonText).toContain('Распознать');
  expect(result.disabled).toBe(false);
});

test('пакетное распознавание показывает прогресс страниц и общий процент, затем восстанавливает кнопки', async ({ page }) => {
  await startWithCleanProject(page);
  const result = await page.evaluate(async () => {
    const makeCanvas = () => { const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 1000; canvas.src = 'synthetic-batch-image'; return canvas; };
    img = makeCanvas();
    pages = [{ label: 1, role: 'calculation', texts: [] }, { label: 2, role: 'calculation', texts: [] }];
    currentPageIndex = 1; zones = []; pdfTexts = [];
    showPage = async index => { currentPageIndex = index; img = makeCanvas(); pdfTexts = []; };
    detectPanelRects = () => [{ x: 200, y: 220, w: 300, h: 400 }];
    scaleFromTexts = () => 1;
    window.confirm = () => true; window.alert = () => {}; saveState = () => {}; scheduleSave = () => {};
    const originalSetProgress = setRecognitionButtonProgress;
    const events = [];
    setRecognitionButtonProgress = (button, prefix, percent, stage) => {
      events.push({ id: button && button.id, prefix, percent, stage });
      originalSetProgress(button, prefix, percent, stage);
    };
    await batchAutoDetectPanels();
    clearTimeout(saveTimeout); localStorage.clear();
    setRecognitionButtonProgress = originalSetProgress;
    return {
      events,
      currentPageIndex,
      singleText: document.getElementById('btnAutoDetect').innerText,
      batchText: document.getElementById('btnBatchDetect').innerText,
      singleDisabled: document.getElementById('btnAutoDetect').disabled,
      batchDisabled: document.getElementById('btnBatchDetect').disabled
    };
  });
  const singleEvents = result.events.filter(event => event.id === 'btnAutoDetect');
  const batchEvents = result.events.filter(event => event.id === 'btnBatchDetect');
  expect(singleEvents.some(event => event.prefix === 'Страница 1/2' && event.stage === 'контуры 1/2')).toBe(true);
  expect(singleEvents.some(event => event.prefix === 'Страница 2/2' && event.percent === 100)).toBe(true);
  expect(batchEvents.some(event => event.prefix === 'Все 1/2' && event.percent >= 50)).toBe(true);
  expect(batchEvents.some(event => event.prefix === 'Все 2/2' && event.percent === 100)).toBe(true);
  expect(result.currentPageIndex).toBe(1);
  expect(result.singleText).toContain('Распознать');
  expect(result.batchText).toContain('Распознать все');
  expect(result.singleDisabled).toBe(false);
  expect(result.batchDisabled).toBe(false);
});

test('распознаёт локальные размеры рядом с зонами и не перезаписывает ручную правку', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [
      { id: 'local-size-1', type: 'panel', x: 100, y: 100, w: 220, h: 500, realWidth: 0, realHeight: 0, pg: 0 },
      { id: 'local-size-2', type: 'louver', x: 600, y: 100, w: 180, h: 500, realWidth: 0, realHeight: 0, pg: 0 },
      { id: 'local-size-3', type: 'panel', x: 900, y: 100, w: 180, h: 500, realWidth: 999, realHeight: 999, pg: 0, sizeManual: 1 }
    ];
    pdfTexts = [
      { s: '155х950мм. - 1шт.', x: 130, y: 700, w: 150, h: 18, ocr: 0 },
      { s: '340 × 1225', x: 810, y: 300, w: 100, h: 18, ocr: 0 }
    ];
    const candidates = localDimensionCandidates();
    const applied = applyLocalDimensions(0);
    return { candidates: candidates.map(c => [c.width, c.height]), applied, zones: zones.map(z => [z.realWidth, z.realHeight, z.dimensionsAuto || 0]) };
  });
  expect(result.candidates).toEqual([[155, 950], [340, 1225]]);
  expect(result.applied).toBe(2);
  expect(result.zones).toEqual([[155, 950, 1], [340, 1225, 1], [999, 999, 0]]);
});

test('показывает источник и необходимость проверки размеров зоны', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [
      { id: 'status-manual', type: 'panel', realWidth: 1000, realHeight: 2000, sizeManual: 1, pg: 0 },
      { id: 'status-local', type: 'panel', realWidth: 155, realHeight: 950, dimensionsAuto: 1, dimensionSource: 'local', pg: 0 },
      { id: 'status-geometry', type: 'panel', realWidth: 1000, realHeight: 2000, auto: 1, dimensionSource: 'geometry', pg: 0 },
      { id: 'status-copied', type: 'panel', realWidth: 1000, realHeight: 2000, materialOnly: 1, dimensionSource: 'copied', pg: 0 },
      { id: 'status-missing', type: 'panel', realWidth: '', realHeight: '', needsManualGeometry: 1, dimensionSource: 'missing', pg: 0 }
    ];
    renderList();
    return Array.from(document.querySelectorAll('.dimension-status')).map(el => ({ text: el.textContent.trim(), title: el.getAttribute('title') }));
  });
  expect(result.map(item => item.text)).toEqual(['вручную', 'из подписи', 'по геометрии', 'скопирован', 'нужно указать']);
  expect(result[2].title).toContain('проверьте');
  expect(result[4].title).toContain('укажите ширину и высоту');
});

test('привязывает размер снизу к многоугольнику, а не к пустой части его bounding box', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [{
      id: 'stair-size', type: 'panel', pg: 0, realWidth: 0, realHeight: 0,
      isPoly: true,
      points: [
        { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 },
        { x: 200, y: 200 }, { x: 200, y: 400 }, { x: 100, y: 400 }
      ]
    }];
    pdfTexts = [
      { s: '111×222', x: 240, y: 260, w: 80, h: 18, ocr: 0 },
      { s: '333×444', x: 120, y: 410, w: 80, h: 18, ocr: 0 }
    ];
    const applied = applyLocalDimensions(0);
    return { applied, width: zones[0].realWidth, height: zones[0].realHeight, source: zones[0].dimensionSource };
  });
  expect(result).toEqual({ applied: 1, width: 333, height: 444, source: 'local' });
});

test('привязывает размер сбоку к ближайшей границе многоугольника', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [{
      id: 'side-stair-size', type: 'panel', pg: 0, realWidth: 0, realHeight: 0,
      isPoly: true,
      points: [
        { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 },
        { x: 200, y: 200 }, { x: 200, y: 400 }, { x: 100, y: 400 }
      ]
    }];
    pdfTexts = [{ s: '555×666', x: 20, y: 250, w: 80, h: 18, ocr: 0 }];
    const applied = applyLocalDimensions(0);
    return { applied, width: zones[0].realWidth, height: zones[0].realHeight, source: zones[0].dimensionSource };
  });
  expect(result).toEqual({ applied: 1, width: 555, height: 666, source: 'local' });
});

test('не перезаписывает вручную заданный размер многоугольной зоны', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [{
      id: 'manual-stair-size', type: 'panel', pg: 0, realWidth: 777, realHeight: 888,
      sizeManual: 1, dimensionsAuto: 0, dimensionSource: 'manual', isPoly: true,
      points: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 200, y: 300 }, { x: 100, y: 300 }]
    }];
    pdfTexts = [{ s: '111×222', x: 120, y: 310, w: 80, h: 18, ocr: 0 }];
    return { applied: applyLocalDimensions(0), width: zones[0].realWidth, height: zones[0].realHeight, source: zones[0].dimensionSource };
  });
  expect(result).toEqual({ applied: 0, width: 777, height: 888, source: 'manual' });
});

test('считает площадь многоугольной зоны по форме, а не по полному прямоугольнику', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    currentWastePercent = 0;
    zones = [{
      type: 'panel', panelArt: 'K01-127X', louverArt: null, qty: 1, pg: 0,
      realWidth: 1000, realHeight: 2000, isPoly: true,
      points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 2000 }]
    }];
    const counts = computeCounts();
    return { area: counts.areaSqM, elements: counts.elements, panelCount: counts.totalPanels };
  });
  expect(result).toEqual({ area: 1, elements: 1, panelCount: 1 });
});

test('разделяет многоугольные панели и лувера по артикулам в расчёте', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    currentWastePercent = 0;
    zones = [
      { type: 'panel', panelArt: 'K01-127X', louverArt: null, qty: 1, pg: 0, realWidth: 1000, realHeight: 2000, isPoly: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 2000 }] },
      { type: 'panel', panelArt: 'H006-H', louverArt: null, qty: 1, pg: 0, realWidth: 1000, realHeight: 2000, isPoly: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 2000 }] },
      { type: 'louver', panelArt: null, louverArt: 'K01-17N', qty: 1, pg: 0, realWidth: 900, realHeight: 1800, isPoly: true, points: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 0, y: 1800 }] }
    ];
    calculate();
    const counts = computeCounts();
    const materialRows = Array.from(document.querySelectorAll('#invoiceBody tr')).map(row => row.cells[1]?.textContent.trim() || '').filter(text => text.includes('Бамбуковая панель') || text.includes('Лувер'));
    return { panelArts: counts.panels.map(item => item.art), louverArts: counts.louvers.map(item => item.art), materialRows, area: counts.areaSqM };
  });
  expect(result.panelArts).toEqual(['K01-127X', 'H006-H']);
  expect(result.louverArts).toEqual(['K01-17N']);
  expect(result.materialRows).toHaveLength(3);
  expect(result.area).toBeCloseTo(2.81, 2);
});

test('повторное распознавание сохраняет ручной артикул, размеры и количество без дублирования', async ({ page }) => {
  await startWithCleanProject(page);
  const result = await page.evaluate(async () => {
    img = document.createElement('canvas');
    img.width = 1200;
    img.height = 900;
    img.src = 'data:image/png;base64,test-rerun-manual-edits';
    pages = [{ label: 1, dataUrl: img.src, w: 1200, h: 900, texts: [] }];
    currentPageIndex = 0;
    zones = [{
      id: 'auto-edited-zone', type: 'panel', panelArt: 'H006-H', louverArt: null,
      x: 40, y: 50, w: 200, h: 300, realWidth: 777, realHeight: 888,
      qty: 3, pg: 0, auto: 1, articleManual: 1, sizeManual: 1,
      dimensionSource: 'manual', dimensionsAuto: 0
    }];
    pdfTexts = [{ s: 'Панель: K01-127X', x: 40, y: 720, w: 220, h: 16, ocr: 0 }];
    detectPanelRects = () => [{ x: 120, y: 140, w: 260, h: 360 }];
    await autoDetectPanels({ internal: true, silent: true });
    const afterFirst = zones.map(z => ({ ...z }));
    await autoDetectPanels({ internal: true, silent: true });
    const afterSecond = zones.map(z => ({ ...z }));
    return { afterFirst, afterSecond };
  });
  for (const snapshot of [result.afterFirst, result.afterSecond]) {
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({
      panelArt: 'H006-H',
      articleManual: 1,
      realWidth: 777,
      realHeight: 888,
      sizeManual: 1,
      qty: 3,
      x: 120,
      y: 140,
      w: 260,
      h: 360
    });
  }
  expect(result.afterSecond[0].id).toBe(result.afterFirst[0].id);
});

test('распознавание текущей страницы не изменяет ручную зону другой страницы', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const result = await page.evaluate(async () => {
    img = document.createElement('canvas');
    img.width = 1000;
    img.height = 1000;
    img.src = 'data:image/png;base64,test-rerun-pages';
    pages = [
      { label: 1, dataUrl: img.src, w: 1000, h: 1000, texts: [] },
      { label: 2, dataUrl: img.src, w: 1000, h: 1000, texts: [], geometryRects: [{ x: 200, y: 220, w: 300, h: 400 }], geometryVersion: 1 }
    ];
    currentPageIndex = 1;
    zones = [
      { id: 'manual-page-1', type: 'panel', panelArt: 'H006-H', x: 10, y: 20, w: 100, h: 120, realWidth: 111, realHeight: 222, qty: 4, pg: 0, auto: 0 },
      { id: 'auto-page-2', type: 'panel', panelArt: 'K01-127X', x: 30, y: 40, w: 100, h: 120, realWidth: 0, realHeight: 0, qty: 1, pg: 1, auto: 1 }
    ];
    pdfTexts = [{ s: 'Панель: K01-127X', x: 40, y: 720, w: 220, h: 16, ocr: 0 }];
    detectPanelRects = () => [{ x: 200, y: 220, w: 300, h: 400 }];
    await autoDetectPanels({ internal: true, silent: true });
    return { manual: zones.find(z => z.id === 'manual-page-1'), auto: zones.find(z => Number(z.pg) === 1), count: zones.length };
  });
  expect(result.count).toBe(2);
  expect(result.manual).toMatchObject({ id: 'manual-page-1', pg: 0, x: 10, y: 20, w: 100, h: 120, realWidth: 111, realHeight: 222, qty: 4 });
  expect(result.auto).toMatchObject({ pg: 1, x: 200, y: 220, w: 300, h: 400, auto: 1 });
});

test('назначает разные артикулы найденным областям и сохраняет их в зонах', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const result = await page.evaluate(async () => {
    img = document.createElement('canvas');
    img.width = 1000;
    img.height = 1000;
    img.src = 'data:image/png;base64,test-one-contour';
    pages = [{ label: 1, dataUrl: img.src, w: 1000, h: 1000, texts: [] }];
    currentPageIndex = 0;
    zones = [];
    let detectCalls = 0;
    pdfTexts = [
      { s: 'Панель: K01-127X', x: 40, y: 720, w: 220, h: 16, ocr: 0 },
      { s: 'Лувер: K01-17N', x: 40, y: 748, w: 180, h: 16, ocr: 0 },
      { s: 'Панель: H006-H', x: 40, y: 776, w: 180, h: 16, ocr: 0 }
    ];
    detectPanelRects = () => { detectCalls++; return [{ x: 20, y: 20, w: 200, h: 100 }]; };
    const stampMaterials = readStamp().materials;
    await autoDetectPanels({ internal: true, silent: true });
    const firstZones = zones.map(z => ({ type: z.type, panelArt: z.panelArt, louverArt: z.louverArt, materialOnly: z.materialOnly || 0, realWidth: z.realWidth, realHeight: z.realHeight }));
    await autoDetectPanels({ internal: true, silent: true });
    const secondZones = zones.map(z => ({ type: z.type, panelArt: z.panelArt, louverArt: z.louverArt, materialOnly: z.materialOnly || 0, realWidth: z.realWidth, realHeight: z.realHeight }));
    return { stampMaterials, firstZones, secondZones, detectCalls };
  });
  expect(result.stampMaterials).toHaveLength(3);
  expect(result.firstZones).toHaveLength(3);
  expect(result.firstZones.filter(z => z.materialOnly)).toHaveLength(2);
  expect(result.firstZones.map(z => [z.type, z.panelArt, z.louverArt])).toEqual([
    ['panel', 'K01-127X', null],
    ['louver', null, 'K01-17N'],
    ['panel', 'H006-H', null]
  ]);
  expect(result.firstZones.every(z => z.realWidth > 0 && z.realHeight > 0)).toBeTruthy();
  expect(result.secondZones).toEqual(result.firstZones);
  // Каждый запуск проверяет обе версии изображения: оригинал и улучшенную.
  expect(result.detectCalls).toBe(4);
});

test('создаёт поля по артикулам даже без найденных контуров', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const result = await page.evaluate(async () => {
    img = document.createElement('canvas');
    img.width = 1000;
    img.height = 1000;
    img.src = 'data:image/png;base64,test-no-contours';
    pages = [{ label: 1, dataUrl: img.src, w: 1000, h: 1000, texts: [] }];
    currentPageIndex = 0;
    zones = [];
    pdfTexts = [
      { s: 'Панель: K01-194N', x: 40, y: 720, w: 220, h: 16, ocr: 0 },
      { s: 'Лувер: K01-194N', x: 40, y: 748, w: 220, h: 16, ocr: 0 }
    ];
    detectPanelRects = () => [];
    const first = await autoDetectPanels({ internal: true, silent: true });
    const firstZones = zones.map(z => ({ type: z.type, panelArt: z.panelArt, louverArt: z.louverArt, materialOnly: z.materialOnly || 0, needsManualGeometry: z.needsManualGeometry || 0, realWidth: z.realWidth, realHeight: z.realHeight }));
    const second = await autoDetectPanels({ internal: true, silent: true });
    return { first, second, firstZones, secondCount: zones.length };
  });
  expect(result.first).toMatchObject({ noContours: true, added: 2 });
  expect(result.firstZones).toEqual([
    { type: 'panel', panelArt: 'K01-194N', louverArt: null, materialOnly: 1, needsManualGeometry: 1, realWidth: '', realHeight: '' },
    { type: 'louver', panelArt: null, louverArt: 'K01-194N', materialOnly: 1, needsManualGeometry: 1, realWidth: '', realHeight: '' }
  ]);
  expect(result.second).toMatchObject({ noContours: true, added: 2 });
  expect(result.secondCount).toBe(2);
});

test('позволяет вручную назначить артикул отдельной зоне', async ({ page }) => {
  await startWithCleanProject(page);
  const result = await page.evaluate(async () => {
    pages = [{ label: 1 }];
    currentPageIndex = 0;
    zones = [{ id: 'manual-art-zone', type: 'panel', panelArt: 'K01-53N', louverArt: null, x: 10, y: 10, w: 100, h: 100, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, auto: 1 }];
    renderList();
    const select = document.querySelector('.zone-material-select');
    const hasTarget = Array.from(select.options).some(option => option.value === 'K01-194N');
    changeZoneArticle(0, 'K01-194N');
    img = document.createElement('canvas');
    img.width = 1000;
    img.height = 1000;
    img.src = 'data:image/png;base64,test-manual-article';
    pdfTexts = [{ s: 'Панель: K01-53N', x: 40, y: 720, w: 220, h: 16, ocr: 0 }];
    detectPanelRects = () => [{ x: 20, y: 20, w: 100, h: 100 }];
    const rerun = await autoDetectPanels({ internal: true, silent: true });
    return { hasTarget, rerun, zone: { panelArt: zones[0].panelArt, louverArt: zones[0].louverArt, articleManual: zones[0].articleManual } };
  });
  expect(result.hasTarget).toBeTruthy();
  expect(result.rerun).toMatchObject({ updated: 1 });
  expect(result.zone).toEqual({ panelArt: 'K01-194N', louverArt: null, articleManual: 1 });
});

test('обновляет каталог по новым прайс-листам', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => ({
    inner: catalog.profiles.inner,
    panel: catalog.panels['H091-Y'],
    louver: catalog.louvers['H091-Y'],
    typoPresent: Object.prototype.hasOwnProperty.call(catalog.panels, 'K01-53H') || Object.prototype.hasOwnProperty.call(catalog.louvers, 'K01-53H')
  }));
  expect(result.inner).toEqual({ name: 'Профиль внутренний угловой', retail: 6000, partner: 4200 });
  expect(result.panel).toEqual({ name: 'БП Серия Ткань H091-Y', retail: 55000, partner: 38500 });
  expect(result.louver).toEqual({ name: 'Лувер (H091-Y)', retail: 10000, partner: 7000 });
  expect(result.typoPresent).toBeFalsy();
});

test('добавляет в расчёт профиль и плинтус с подсветкой на русском языке', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    currentWastePercent = 0;
    document.getElementById('wallW').value = 3000;
    document.getElementById('wallH').value = 2800;
    zones = [
      { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, isPoly: false },
      { type: 'panel', panelArt: 'H006-H', realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, isPoly: false },
      { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, isPoly: false }
    ];
    calculate();
    return Array.from(document.querySelectorAll('#invoiceBody tr')).map(row => Array.from(row.cells).map(cell => cell.textContent.trim()));
  });
  const lightProfile = result.find(row => row[1] === 'Профиль соединительный с подсветкой');
  const lightSkirting = result.find(row => row[1] === 'Плинтус 5 мм с подсветкой');
  expect(lightProfile).toBeUndefined();
  expect(lightSkirting).toBeUndefined();
  expect(result.flat().some(value => /FLAT FRONT|SKIRTING|LIGHTING/i.test(value))).toBeFalsy();
});

test('при перелистывании список зон показывает только текущую страницу', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pages = [{ label: 1 }, { label: 2 }];
    currentPageIndex = 0;
    zones = [
      { id: 'z1', type: 'panel', panelArt: 'K01-127X', louverArt: null, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, x: 0, y: 0, w: 100, h: 100 },
      { id: 'z2', type: 'louver', panelArt: null, louverArt: 'K01-17N', realWidth: 1000, realHeight: 2000, qty: 1, pg: 1, x: 0, y: 0, w: 100, h: 100 }
    ];
    renderList();
    const first = document.getElementById('zonesList').textContent;
    const firstArticles = Array.from(document.querySelectorAll('.zone-article')).map(el => el.textContent);
    currentPageIndex = 1;
    renderList();
    const second = document.getElementById('zonesList').textContent;
    const secondArticles = Array.from(document.querySelectorAll('.zone-article')).map(el => el.textContent);
    return { first, second, firstArticles, secondArticles };
  });
  expect(result.firstArticles).toEqual(['K01-127X']);
  expect(result.secondArticles).toEqual(['K01-17N']);
});

test('кнопки распознавания показывают этап и помещают подпись на desktop и mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startWithCleanProject(page);
  await page.evaluate(() => {
    document.getElementById('projectsView').style.display = 'none';
    document.getElementById('editorView').style.display = 'flex';
    saveState = () => {};
    scheduleSave = () => {};
  });
  const inspectButtons = () => page.evaluate(() => {
    for (const [id, prefix] of [['btnAutoDetect', 'Распознать'], ['btnBatchDetect', 'Распознать все']]) {
      setRecognitionButtonProgress(document.getElementById(id), prefix, 43, 'контуры 1/2');
    }
    return ['btnAutoDetect', 'btnBatchDetect'].map(id => {
      const button = document.getElementById(id), label = button.querySelector('.recognition-progress-label');
      return {
        text: button.innerText.replace(/\s+/g, ' ').trim(),
        ariaLive: button.getAttribute('aria-live'),
        ariaBusy: button.getAttribute('aria-busy'),
        labelDisplay: getComputedStyle(label).display,
        width: button.getBoundingClientRect().width,
        clientWidth: button.clientWidth,
        scrollWidth: button.scrollWidth
      };
    });
  });
  const desktop = await inspectButtons();
  expect(desktop.map(button => button.text)).toEqual([
    'Распознать · 43% · контуры 1/2',
    'Распознать все · 43% · контуры 1/2'
  ]);
  for (const button of desktop) {
    expect(button.ariaLive).toBe('polite');
    expect(button.ariaBusy).toBe('true');
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
    expect(button.width).toBeGreaterThan(46);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await page.evaluate(() => ['btnAutoDetect', 'btnBatchDetect'].map(id => {
    const button = document.getElementById(id), label = button.querySelector('.recognition-progress-label');
    return { display: getComputedStyle(label).display, width: button.getBoundingClientRect().width, clientWidth: button.clientWidth, scrollWidth: button.scrollWidth };
  }));
  for (const button of mobile) {
    expect(button.display).not.toBe('none');
    expect(button.width).toBeGreaterThan(46);
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('итоговый расчёт разделяет материалы по артикулам', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    currentWastePercent = 0;
    zones = [
      { type: 'panel', panelArt: 'K01-127X', louverArt: null, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0, isPoly: false },
      { type: 'panel', panelArt: 'H006-H', louverArt: null, realWidth: 1000, realHeight: 2000, qty: 1, pg: 1, isPoly: false },
      { type: 'louver', panelArt: null, louverArt: 'K01-17N', realWidth: 1000, realHeight: 2000, qty: 1, pg: 1, isPoly: false }
    ];
    const counts = computeCounts();
    return { panels: counts.panels.map(item => item.art), louvers: counts.louvers.map(item => item.art) };
  });
  expect(result.panels).toEqual(['K01-127X', 'H006-H']);
  expect(result.louvers).toEqual(['K01-17N']);
});

test('распознаёт прайс и карточку каталога как справочные страницы', async ({ page }) => {
  await page.goto('/');
  const roles = await page.evaluate(() => ({
    price: pageRoleFromTexts([
      { s: 'Описание Артикул Цена розницы Цена партнерская' },
      { s: 'БП Серия Дерево H006-H 50 000 35 000' }
    ]),
    productCard: pageRoleFromTexts([
      { s: 'FORONE H006-H Цена: Бамбуковая панель Серия Дерево 50 000 ₸' }
    ]),
    drawing: pageRoleFromTexts([{ s: 'ТВ зона (развертка)' }])
  }));
  expect(roles).toEqual({ price: 'reference', productCard: 'reference', drawing: 'calculation' });
});

test('пакетное распознавание не запускается, если выбраны только справочные страницы', async ({ page }) => {
  await startWithCleanProject(page);
  const result = await page.evaluate(async () => {
    pages = [
      { label: 1, role: 'reference', texts: [{ s: 'Цена розницы Цена партнерская Артикул' }] },
      { label: 2, role: 'reference', texts: [{ s: 'Бамбуковая панель Цена 50 000 ₸' }] }
    ];
    currentPageIndex = 0;
    zones = [];
    let alertText = '';
    window.alert = text => { alertText = text; };
    const outcome = await batchAutoDetectPanels();
    clearTimeout(saveTimeout);
    localStorage.clear();
    return { outcome, alertText, currentPageIndex, zoneCount: zones.length };
  });
  expect(result.outcome).toEqual({ processed: 0, skipped: 2, noCalculationPages: true });
  expect(result.alertText).toContain('Расчётные развёртки не найдены');
  expect(result.currentPageIndex).toBe(0);
  expect(result.zoneCount).toBe(0);
});

test('отбрасывает масштаб, дающий панели физически невозможные габариты', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    pdfTexts = [{ s: '30100' }];
    const impossible = scaleFromTexts([{ w: 400, h: 1000 }]);
    pdfTexts = [{ s: '1200' }, { s: '3000' }];
    const plausible = scaleFromTexts([{ w: 400, h: 1000 }]);
    return { impossible, plausible };
  });
  expect(result.impossible).toBe(0);
  expect(result.plausible).toBe(3);
});

test('974 сохраняет верхние TV-зоны при пометке «не обшивается», остальные заказы остаются под защитой', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const polygon = [{ x: 8, y: 5 }, { x: 28, y: 5 }, { x: 28, y: 65 }, { x: 8, y: 65 }];
    const base = [
      { x: 8, y: 5, w: 20, h: 60, isPoly: true, points: polygon, fill: 1 },
      { x: 32, y: 20, w: 20, h: 45, isPoly: false, points: null, fill: 1 },
      { x: 58, y: 25, w: 20, h: 40, isPoly: false, points: null, fill: 1 }
    ];
    currentPdfFileName = '974 визуал и развертка .pdf';
    pendingPdfFileName = '';
    pdfTexts = [{ s: 'Не обшивается' }];
    const special = augmentTvUnfoldingCandidates(base, { data: new Uint8ClampedArray(100 * 100 * 4) }, 100, 100);
    currentPdfFileName = '973.pdf';
    const generic = augmentTvUnfoldingCandidates(base, { data: new Uint8ClampedArray(100 * 100 * 4) }, 100, 100);
    return {
      specialCount: special.length,
      specialFirstIsPolygon: special[0].isPoly,
      specialFirstPointCount: special[0].points.length,
      genericCount: generic.length,
      genericFirstIsPolygon: generic[0].isPoly
    };
  });
  expect(result).toEqual({
    specialCount: 5,
    specialFirstIsPolygon: true,
    specialFirstPointCount: 4,
    genericCount: 3,
    genericFirstIsPolygon: false
  });
});
