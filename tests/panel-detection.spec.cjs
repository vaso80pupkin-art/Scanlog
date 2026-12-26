const { test, expect } = require('@playwright/test');

test('отбрасывает пустую белую область рядом с цветной панелью', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const width = 500, height = 400;
    const image = new ImageData(width, height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 255; image.data[i + 1] = 255; image.data[i + 2] = 255; image.data[i + 3] = 255;
    }
    const drawBox = (left, top, boxWidth, boxHeight, fill) => {
      for (let y = top; y < top + boxHeight; y++) for (let x = left; x < left + boxWidth; x++) {
        const border = x - left < 5 || left + boxWidth - x <= 5 || y - top < 5 || top + boxHeight - y <= 5;
        const i = (y * width + x) * 4, color = border ? [25, 25, 25] : fill;
        image.data[i] = color[0]; image.data[i + 1] = color[1]; image.data[i + 2] = color[2]; image.data[i + 3] = 255;
      }
    };
    drawBox(40, 50, 120, 260, [190, 75, 65]);
    drawBox(240, 50, 120, 260, [255, 255, 255]);
    const onlyWhite = new ImageData(width, height);
    for (let i = 0; i < onlyWhite.data.length; i += 4) {
      onlyWhite.data[i] = 255; onlyWhite.data[i + 1] = 255; onlyWhite.data[i + 2] = 255; onlyWhite.data[i + 3] = 255;
    }
    for (let y = 50; y < 310; y++) for (let x = 40; x < 160; x++) {
      const border = x - 40 < 5 || 160 - x <= 5 || y - 50 < 5 || 310 - y <= 5;
      const i = (y * width + x) * 4, color = border ? 25 : 255;
      onlyWhite.data[i] = color; onlyWhite.data[i + 1] = color; onlyWhite.data[i + 2] = color; onlyWhite.data[i + 3] = 255;
    }
    return {
      withColoredPanel: detectPanelRects(image, width, height).map(rect => ({
        x: rect.x, w: rect.w, h: rect.h, interiorStats: rect.interiorStats, surfaceEvidence: rect.surfaceEvidence
      })),
      whiteOnlyCount: detectPanelRects(onlyWhite, width, height).length
    };
  });
  expect(result.withColoredPanel).toHaveLength(1);
  expect(result.withColoredPanel[0].x).toBeLessThan(200);
  expect(result.withColoredPanel[0].surfaceEvidence).toBe(true);
  expect(result.withColoredPanel[0].interiorStats.meanColor.r).toBeGreaterThan(170);
  expect(result.withColoredPanel[0].interiorStats.meanColor.r).toBeLessThan(210);
  expect(result.withColoredPanel[0].interiorStats.luminanceStdDev).toBeLessThan(1);
  expect(result.whiteOnlyCount).toBe(0);
});

test('выделяет вертикальные полосы как визуальный признак лувера, но не горизонтальную штриховку', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const width = 220, height = 260;
    const makeImage = orientation => {
      const image = new ImageData(width, height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        let value = 248;
        if (x >= 20 && x < 200 && y >= 20 && y < 240) {
          const coordinate = orientation === 'vertical' ? x - 20 : y - 20;
          value = Math.floor(coordinate / 12) % 2 ? 65 : 225;
        }
        const i = (y * width + x) * 4;
        image.data[i] = value; image.data[i + 1] = value; image.data[i + 2] = value; image.data[i + 3] = 255;
      }
      return image;
    };
    const rect = { x: 20, y: 20, w: 180, h: 220 };
    return {
      vertical: verticalStripeScore(makeImage('vertical'), width, height, rect),
      horizontal: verticalStripeScore(makeImage('horizontal'), width, height, rect)
    };
  });
  expect(result.vertical).toBeGreaterThanOrEqual(0.7);
  expect(result.horizontal).toBeLessThan(0.2);
});

test('распознаёт подписи лувера на русском и английском независимо от направления текста', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    Object.defineProperty(img, 'width', { value: 1000, configurable: true });
    Object.defineProperty(img, 'height', { value: 1000, configurable: true });
    pdfTexts = [
      { s: 'Horizontal L O U V E R: K01-17N', x: 40, y: 720, w: 260, h: 16, ocr: 0 },
      { s: 'Вертикальная жалюзи: H006-H', x: 40, y: 748, w: 240, h: 16, ocr: 0 }
    ];
    const stamp = readStamp().materials;
    const inside = louverTextEvidence({ x: 100, y: 100, w: 200, h: 220 }, [
      { s: 'L O U V R E', x: 130, y: 120, w: 60, h: 14 },
      { s: 'K01-17N', x: 140, y: 150, w: 70, h: 14 }
    ]);
    const outside = louverTextEvidence({ x: 100, y: 100, w: 200, h: 220 }, [
      { s: 'Louver', x: 500, y: 500, w: 60, h: 14 }
    ]);
    return {
      markers: [hasLouverMarker('Вертикальная надпись: Л У В Е Р'), hasLouverMarker('Horizontal L O U V E R'), hasLouverMarker('Вертикальная панель')],
      stamp,
      inside,
      outside
    };
  });
  expect(result.markers).toEqual([true, true, false]);
  expect(result.stamp).toEqual([
    { type: 'louver', art: 'K01-17N', raw: 'K01-17N' },
    { type: 'louver', art: 'H006-H', raw: 'H006-H' }
  ]);
  expect(result.inside).toEqual({ label: true, art: 'K01-17N' });
  expect(result.outside).toEqual({ label: false, art: null });
});

test('не переименовывает обычную панель в лувер по слабой полосатости без подтверждения', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const materials = [
      { type: 'panel', art: 'K01-127X', raw: 'K01-127X' },
      { type: 'louver', art: 'K01-17N', raw: 'K01-17N' }
    ];
    return {
      labeled: materialForAutoCandidate({ louverLabel: true, louverArtHint: 'H006-H', verticalStripeScore: 0.1 }, 0, materials),
      stripedOnLouverPage: materialForAutoCandidate({ louverLabel: false, verticalStripeScore: 0.8 }, 0, materials),
      ordinaryStripedPanel: materialForAutoCandidate({ louverLabel: false, verticalStripeScore: 0.4 }, 0, materials),
      stripeWithoutLouverText: materialForAutoCandidate({ louverLabel: false, verticalStripeScore: 0.9 }, 0, [materials[0]])
    };
  });
  expect(result.labeled).toEqual({ type: 'louver', art: 'H006-H', raw: 'H006-H' });
  expect(result.stripedOnLouverPage).toEqual({ type: 'louver', art: 'K01-17N', raw: 'K01-17N' });
  expect(result.ordinaryStripedPanel).toEqual({ type: 'panel', art: 'K01-127X', raw: 'K01-127X' });
  expect(result.stripeWithoutLouverText).toEqual({ type: 'panel', art: 'K01-127X', raw: 'K01-127X' });
});

test('распознаёт невысокую широкую фрамугу по профилю и отбрасывает белый проём', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const width = 600, height = 500;
    const image = new ImageData(width, height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 210; image.data[i + 1] = 210; image.data[i + 2] = 210; image.data[i + 3] = 255;
    }
    const drawRect = (x, y, w, h, fill) => {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
        const edge = xx - x < 5 || x + w - xx <= 5 || yy - y < 5 || y + h - yy <= 5;
        const color = edge ? [20, 70, 150] : fill;
        const i = (yy * width + xx) * 4;
        image.data[i] = color[0]; image.data[i + 1] = color[1]; image.data[i + 2] = color[2];
      }
    };
    drawRect(100, 100, 400, 40, [120, 70, 40]);
    drawRect(100, 190, 400, 250, [255, 255, 255]);
    const zones = profileFindZones(image.data, width, height);
    return zones.map(zone => ({ isFramuga: Boolean(zone.isFramuga), w: zone.w, h: zone.h }));
  });
  expect(result.some(zone => zone.isFramuga && zone.w > 300 && zone.h < 120)).toBe(true);
  expect(result.some(zone => zone.w > 300 && zone.h > 180)).toBe(false);
});

test('показывает цвет и метрики фактуры внутри найденной области по переключателю', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const source = document.createElement('canvas');
    source.width = 100; source.height = 100;
    const sourceContext = source.getContext('2d');
    sourceContext.fillStyle = '#ffffff'; sourceContext.fillRect(0, 0, 100, 100);
    img = source;
    img.src = 'synthetic-canvas-source';
    canvas.width = 100; canvas.height = 100;
    pages = [{ geometryRects: [{
      x: 10, y: 10, w: 80, h: 80, verticalStripeScore: 0.75,
      interiorStats: { meanColor: { r: 180, g: 60, b: 40 }, luminanceStdDev: 24.2, nonWhiteRatio: 0.8, nearWhiteRatio: 0.1 }
    }] }];
    currentPageIndex = 0;
    zones = [];
    fillVisualizationVisible = false;
    redrawCanvas();
    const before = Array.from(ctx.getImageData(50, 50, 1, 1).data);
    toggleFillVisualization();
    const after = Array.from(ctx.getImageData(50, 50, 1, 1).data);
    setTool('move');
    return {
      before, after,
      pressed: document.getElementById('btnFillAnalysis').getAttribute('aria-pressed'),
      legendHidden: document.getElementById('fillAnalysisLegend').hidden,
      legend: document.getElementById('fillAnalysisStatus').textContent
    };
  });
  expect(result.before.slice(0, 3)).toEqual([255, 255, 255]);
  expect(result.after[0]).toBeLessThan(255);
  expect(result.after[1]).toBeLessThan(255);
  expect(result.pressed).toBe('true');
  expect(result.legendHidden).toBe(false);
  expect(result.legend).toContain('подсвечено областей — 1');
});
