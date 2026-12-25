const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

async function openApp(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#editorView')).toBeVisible();
}

test.describe('Регрессии состояния проекта', () => {
  test('новый проект начинает с нулевого запаса на раскрой', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#wasteSlider')).toHaveValue('0');
    await expect(page.locator('#wasteLabel')).toHaveText('0%');
    const waste = await page.evaluate(() => currentWastePercent);
    expect(waste).toBe(0);
  });

  test('кнопки истории находятся слева и сохраняют работу undo/redo', async ({ page }) => {
    await openApp(page);
    const history = page.locator('.top-bar-history');
    const actions = page.locator('.top-bar-actions');
    await expect(history).toBeVisible();
    await expect(history.locator('#btnUndo')).toBeVisible();
    await expect(history.locator('#btnRedo')).toBeVisible();
    await expect(actions.locator('#btnUndo')).toHaveCount(0);
    await expect(actions.locator('#btnRedo')).toHaveCount(0);

    const layout = await page.evaluate(() => ({
      historyLeft: document.querySelector('.top-bar-history').getBoundingClientRect().left,
      actionsLeft: document.querySelector('.top-bar-actions').getBoundingClientRect().left,
      topBarLeft: document.querySelector('.top-bar').getBoundingClientRect().left
    }));
    expect(layout.historyLeft).toBeGreaterThanOrEqual(layout.topBarLeft);
    expect(layout.historyLeft).toBeLessThan(layout.actionsLeft);

    await page.evaluate(() => {
      zones = [];
      undoStack = [];
      redoStack = [];
      pushHistory();
      zones = [{ id: 'history-zone', type: 'panel', x: 10, y: 10, w: 100, h: 100, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0 }];
      updateUndoRedoButtons();
    });
    await expect(page.locator('#btnUndo')).toBeEnabled();
    await expect(page.locator('#btnRedo')).toBeDisabled();
    await page.locator('#btnUndo').click();
    await expect.poll(() => page.evaluate(() => zones.length)).toBe(0);
    await expect(page.locator('#btnUndo')).toBeDisabled();
    await expect(page.locator('#btnRedo')).toBeEnabled();
    await page.locator('#btnRedo').click();
    await expect.poll(() => page.evaluate(() => zones.length)).toBe(1);
    await expect(page.locator('#btnUndo')).toBeEnabled();
    await expect(page.locator('#btnRedo')).toBeDisabled();
  });

  test('клавиша Delete удаляет подсвеченную область, но не срабатывает в поле ввода', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      zones = [{ id: 'delete-key-zone', type: 'panel', x: 10, y: 10, w: 100, h: 100, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0 }];
      hoveredZoneId = 'delete-key-zone';
      renderList();
    });

    await page.keyboard.press('Delete');
    await expect.poll(() => page.evaluate(() => zones.length)).toBe(0);

    await page.evaluate(() => {
      zones = [{ id: 'delete-key-zone-2', type: 'panel', x: 10, y: 10, w: 100, h: 100, realWidth: 1000, realHeight: 2000, qty: 1, pg: 0 }];
      hoveredZoneId = 'delete-key-zone-2';
      renderList();
      const input = document.createElement('input');
      input.id = 'delete-key-typing-guard';
      document.body.appendChild(input);
      input.focus();
    });
    await page.keyboard.press('Delete');
    await expect.poll(() => page.evaluate(() => zones.length)).toBe(1);
  });

  test('ширина левой панели и высота правых областей меняются и сохраняются после перезагрузки', async ({ page }) => {
    await openApp(page);
    const sidebarResizer = page.locator('#sidebarResizer');
    const invoiceResizer = page.locator('#canvasInvoiceResizer');
    await expect(sidebarResizer).toBeVisible();
    await expect(invoiceResizer).toBeVisible();
    await expect(sidebarResizer).toHaveAttribute('aria-orientation', 'vertical');
    await expect(invoiceResizer).toHaveAttribute('aria-orientation', 'horizontal');

    const before = await page.evaluate(() => ({
      sidebarWidth: document.getElementById('sidebar').getBoundingClientRect().width,
      invoiceHeight: document.getElementById('invoicePanel').getBoundingClientRect().height
    }));
    let box = await sidebarResizer.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2);
    await page.mouse.up();

    box = await invoiceResizer.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40);
    await page.mouse.up();

    const after = await page.evaluate(() => ({
      sidebarWidth: document.getElementById('sidebar').getBoundingClientRect().width,
      invoiceHeight: document.getElementById('invoicePanel').getBoundingClientRect().height,
      saved: JSON.parse(localStorage.getItem(PANEL_LAYOUT_STORAGE_KEY))
    }));
    expect(after.sidebarWidth).toBeGreaterThan(before.sidebarWidth + 40);
    expect(after.invoiceHeight).toBeGreaterThan(before.invoiceHeight + 20);
    expect(after.saved.sidebarWidth).toBe(Math.round(after.sidebarWidth));
    expect(after.saved.invoicePanelHeight).toBe(Math.round(after.invoiceHeight));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#projectsView')).toBeVisible();
    await page.locator('.project-card').first().click();
    await expect(page.locator('#editorView')).toBeVisible();
    const restored = await page.evaluate(() => ({
      sidebarWidth: document.getElementById('sidebar').getBoundingClientRect().width,
      invoiceHeight: document.getElementById('invoicePanel').getBoundingClientRect().height
    }));
    expect(restored.sidebarWidth).toBeCloseTo(after.sidebarWidth, 0);
    expect(restored.invoiceHeight).toBeCloseTo(after.invoiceHeight, 0);
  });

  test('разделители показывают направленный курсор, подсветку и стрелку при наведении', async ({ page }) => {
    await openApp(page);
    for (const [selector, expectedCursor] of [
      ['#sidebarResizer', 'col-resize'],
      ['#canvasInvoiceResizer', 'row-resize']
    ]) {
      const resizer = page.locator(selector);
      const before = await resizer.evaluate(element => getComputedStyle(element).backgroundColor);
      await resizer.hover();
      await expect.poll(() => resizer.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(before);
      await expect.poll(() => resizer.evaluate(element => getComputedStyle(element, '::after').opacity)).toBe('1');
      const hover = await resizer.evaluate(element => ({
        cursor: getComputedStyle(element).cursor,
        background: getComputedStyle(element).backgroundColor,
        shadow: getComputedStyle(element).boxShadow,
        arrowOpacity: getComputedStyle(element, '::after').opacity
      }));
      expect(hover.cursor).toBe(expectedCursor);
      expect(hover.background).not.toBe(before);
      expect(hover.shadow).not.toBe('none');
      expect(hover.arrowOpacity).toBe('1');
    }
  });

  test('повреждённый список проектов не ломает запуск', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('forone_projects_list', '{')); 
    await openApp(page);
    expect(pageErrors).toEqual([]);
    await expect(page.locator('#clientName')).toBeVisible();
  });

  test('полный сброс возвращает все параметры к значениям по умолчанию', async ({ page }) => {
    await openApp(page);
    await page.evaluate(async () => {
      window.confirm = () => true;
      document.getElementById('wallW').value = '7777';
      document.getElementById('wallH').value = '6666';
      document.getElementById('invoiceNum').value = 'changed';
      document.getElementById('priceMode').value = 'partner';
      document.getElementById('panelType').value = 'H006-H';
      document.getElementById('louverWidth').value = 'H006-H';
      document.getElementById('wasteSlider').value = '15';
      updateWaste('15');
      await clearState();
    });
    await expect(page.locator('#wallW')).toHaveValue('3000');
    await expect(page.locator('#wallH')).toHaveValue('2800');
    await expect(page.locator('#invoiceNum')).toHaveValue('4967');
    await expect(page.locator('#priceMode')).toHaveValue('retail');
    await expect(page.locator('#panelType')).toHaveValue('K01-127X');
    await expect(page.locator('#louverWidth')).toHaveValue('K01-17N');
    await expect(page.locator('#wasteSlider')).toHaveValue('0');
    await expect(page.locator('#wasteLabel')).toHaveText('0%');
    expect(await page.evaluate(() => currentWastePercent)).toBe(0);
  });

  test('не учитывает размеры стен как отдельную поверхность в расчёте', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [
        { label: 1, wallW: 3000, wallH: 2800, finishProfile: { left: false, right: false, top: false, bottom: false } },
        { label: 2, wallW: 5000, wallH: 4000, finishProfile: { left: false, right: false, top: false, bottom: false } }
      ];
      zones = [
        { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 2000, qty: 2, pg: 0 },
        { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 2000, qty: 1, pg: 1 }
      ];
      currentPageIndex = 0;
      syncWallInputsForPage(0);
      const first = { width: wallW.value, height: wallH.value, dims: getPageWallDimensions(0) };
      currentPageIndex = 1;
      syncWallInputsForPage(1);
      calculate();
      const rows = Array.from(document.querySelectorAll('#invoiceBody tr')).map(row => ({
        name: row.cells[1]?.textContent.trim() || '',
        qty: row.cells[2]?.textContent.trim() || ''
      }));
      return { first, second: { width: wallW.value, height: wallH.value, dims: getPageWallDimensions(1) }, rows };
    });
    expect(result.first).toEqual({ width: '3000', height: '2800', dims: { width: 3000, height: 2800 } });
    expect(result.second).toEqual({ width: '5000', height: '4000', dims: { width: 5000, height: 4000 } });
    expect(result.rows.some(row => /профиль|плинтус/i.test(row.name))).toBe(false);
  });

  test('считает завершающий профиль по сторонам панелей и флажкам страницы', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [
        { label: 1, finishProfile: { left: true, right: false, top: true, bottom: false } },
        { label: 2, finishProfile: { left: false, right: true, top: false, bottom: true } }
      ];
      zones = [
        { type: 'panel', panelArt: 'K01-127X', realWidth: 1300, realHeight: 2900, qty: 1, pg: 0 },
        { type: 'panel', panelArt: 'K01-127X', realWidth: 600, realHeight: 800, qty: 1, pg: 1 }
      ];
      calculate();
      const row = Array.from(document.querySelectorAll('#invoiceBody tr')).find(item => item.cells[1]?.textContent.trim().startsWith('Профиль завершающий'));
      return row ? row.cells[2].textContent.trim() : null;
    });
    expect(result).toBe('2');
  });

  test('сохраняет цвет завершающего профиля для каждой страницы и разделяет строки по цветам', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [
        { label: 1, finishProfile: { left: true, right: false, top: false, bottom: false, color: 'Чёрный' } },
        { label: 2, finishProfile: { left: true, right: false, top: false, bottom: false, color: 'Золото' } }
      ];
      zones = [
        { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 3000, qty: 1, pg: 0 },
        { type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 3000, qty: 1, pg: 1 }
      ];
      currentPageIndex = 0;
      syncFinishProfileInputsForPage(0);
      const firstColor = document.getElementById('finishProfileColor').value;
      currentPageIndex = 1;
      syncFinishProfileInputsForPage(1);
      const secondColor = document.getElementById('finishProfileColor').value;
      calculate();
      const rows = Array.from(document.querySelectorAll('#invoiceBody tr'))
        .filter(row => row.cells[1]?.textContent.trim().startsWith('Профиль завершающий'))
        .map(row => ({ name: row.cells[1].textContent.trim(), qty: row.cells[2].textContent.trim() }));
      return { firstColor, secondColor, rows };
    });
    expect(result.firstColor).toBe('Чёрный');
    expect(result.secondColor).toBe('Золото');
    expect(result.rows).toEqual([
      { name: 'Профиль завершающий — цвет: Чёрный', qty: '1' },
      { name: 'Профиль завершающий — цвет: Золото', qty: '1' }
    ]);
  });

  test('выбор цвета завершающего профиля сохраняется и отображается в смете', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      pages = [{ label: 1, finishProfile: { left: true, right: false, top: false, bottom: false } }];
      zones = [{ type: 'panel', panelArt: 'K01-127X', realWidth: 1000, realHeight: 3000, qty: 1, pg: 0 }];
      currentPageIndex = 0;
      syncFinishProfileInputsForPage(0);
      calculate();
    });

    await page.locator('#finishProfileColor').selectOption('Графит');
    await expect.poll(() => page.evaluate(() => pages[0].finishProfile.color)).toBe('Графит');
    await expect(page.locator('#invoiceBody tr').filter({ hasText: 'Профиль завершающий — цвет: Графит' })).toHaveCount(1);
  });

  test('подставляет цвет из строки «Профиль» в левом нижнем углу, исправляет «шампунь» и не затирает ручной выбор', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(async () => {
      const source = document.createElement('canvas');
      source.width = 400; source.height = 300;
      const dataUrl = source.toDataURL('image/png');
      const stamp = (value, x = 12, y = 270) => [
        { s: 'Профиль:', x, y, w: 60, h: 16 },
        { s: value, x: x + 65, y, w: 100, h: 16 }
      ];
      pages = [
        { label: 1, dataUrl, w: 400, h: 300, texts: stamp('шампунь'), finishProfile: defaultFinishProfile() },
        { label: 2, dataUrl, w: 400, h: 300, texts: stamp('Золото'), finishProfile: { ...defaultFinishProfile(), color: 'Серебро' } },
        { label: 3, dataUrl, w: 400, h: 300, texts: stamp('Золото', 250), finishProfile: defaultFinishProfile() }
      ];
      currentPageIndex = 0;
      await showPage(0);
      const first = { stored: pages[0].finishProfile.color, input: document.getElementById('finishProfileColor').value };
      await showPage(1);
      const manual = { stored: pages[1].finishProfile.color, input: document.getElementById('finishProfileColor').value };
      await showPage(2);
      const outsideStamp = { stored: pages[2].finishProfile.color, input: document.getElementById('finishProfileColor').value };
      return { first, manual, outsideStamp };
    });
    expect(result.first).toEqual({ stored: 'Шампань', input: 'Шампань' });
    expect(result.manual).toEqual({ stored: 'Серебро', input: 'Серебро' });
    expect(result.outsideStamp).toEqual({ stored: '', input: '' });
  });

  test('добавляет Автоконтур первым инструментом и единую кнопку Контура', async ({ page }) => {
    await openApp(page);
    const tools = page.locator('.floating-tools .tool-btn');
    await expect(tools.first()).toHaveAttribute('id', 'btnAutoContour');
    await expect(tools.first()).toContainText('Автоконтур');
    await expect(page.locator('#btnContour')).toBeVisible();
    await expect(page.locator('#btnPoly')).toHaveCount(0);
    await page.evaluate(() => setTool('autoContour'));
    await expect(page.locator('#btnAutoContour')).toHaveAttribute('aria-pressed', 'true');
  });

  test('кнопка вписывания устанавливает 92 процента и панель масштаба сохраняет позицию', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      fitToScreen();
      applyZoomControlsPosition(120, 90);
      const saved = JSON.parse(localStorage.getItem(ZOOM_CONTROLS_POSITION_STORAGE_KEY));
      const controls = document.getElementById('zoomControls');
      controls.style.left = '';
      controls.style.top = '';
      controls.classList.remove('positioned');
      restoreZoomControlsPosition();
      return {
        zoom: currentZoom,
        text: document.getElementById('zoomText').textContent,
        saved,
        restored: { left: controls.style.left, top: controls.style.top },
        positioned: controls.classList.contains('positioned')
      };
    });
    expect(result.zoom).toBeCloseTo(0.92);
    expect(result.text).toBe('92%');
    expect(result.saved).toEqual({ left: 120, top: 90 });
    expect(result.restored).toEqual({ left: '120px', top: '90px' });
    expect(result.positioned).toBe(true);
  });

  test('лента страниц перемещается, сохраняет позицию и не ломает переключение страниц', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [
        { label: 1, dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' },
        { label: 2, dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }
      ];
      currentPageIndex = 0;
      updatePagerUI();
      applyPageStripPosition(100, 80);
      const strip = document.getElementById('pageStrip');
      const saved = JSON.parse(localStorage.getItem(PAGE_STRIP_POSITION_STORAGE_KEY));
      strip.style.left = '';
      strip.style.top = '';
      strip.classList.remove('positioned');
      restorePageStripPosition();
      const restored = { left: strip.style.left, top: strip.style.top, positioned: strip.classList.contains('positioned') };
      strip.querySelector('[data-pg="1"]').click();
      return { saved, restored, pageIndex: currentPageIndex, thumbCount: strip.querySelectorAll('.page-thumb').length };
    });
    expect(result.saved).toEqual({ left: 100, top: 80 });
    expect(result.restored).toEqual({ left: '100px', top: '80px', positioned: true });
    expect(result.pageIndex).toBe(1);
    expect(result.thumbCount).toBe(2);
  });

  test('колёсико меняет масштаб, а средняя кнопка панорамирует холст', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      applyZoom(1);
      panX = 0; panY = 0;
      const container = document.getElementById('canvasContainer');
      let prevented = false;
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
      const zoomInValue = currentZoom;
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      const zoomBackValue = currentZoom;
      const pointer = (x, y) => ({ button: 1, pointerId: 91, clientX: x, clientY: y, preventDefault() { prevented = true; } });
      handlePointerDown(pointer(100, 120));
      const startedPan = isPanning && middlePanPointerId === 91;
      handlePointerMove(pointer(145, 155));
      handlePointerUp(pointer(145, 155));
      return { zoomInValue, zoomBackValue, startedPan, panX, panY, stoppedPan: !isPanning, prevented };
    });
    expect(result.zoomInValue).toBeCloseTo(1.1);
    expect(result.zoomBackValue).toBeCloseTo(1);
    expect(result.startedPan).toBe(true);
    expect(result.panX).toBe(45);
    expect(result.panY).toBe(35);
    expect(result.stoppedPan).toBe(true);
    expect(result.prevented).toBe(true);
  });

  test('кнопки панели инструментов переключаются и раскрывают настройки на ПК', async ({ page }) => {
    await openApp(page);
    await page.locator('#btnContour').click();
    await expect(page.locator('#btnContour')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#contourSettings')).toHaveClass(/open/);
    await page.locator('#btnAutoContour').click();
    await expect(page.locator('#btnAutoContour')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btnContour')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#btnIntelligentScissors').click();
    await expect(page.locator('#btnIntelligentScissors')).toHaveAttribute('aria-pressed', 'true');
  });

  test('кнопки и индикатор Контура показывают цвета и выбранную форму/материал', async ({ page }) => {
    await openApp(page);
    const state = await page.evaluate(() => {
      setContourShape('rect');
      setContourMaterial('panel');
      const styles = id => {
        const button = document.getElementById(id);
        return { color: getComputedStyle(button).color, background: getComputedStyle(button).backgroundImage };
      };
      const contour = document.getElementById('btnContour');
      const initial = { shape: contour.dataset.shape, material: contour.dataset.material, indicator: document.getElementById('contourModeIndicator').textContent };
      setContourShape('polygon');
      setContourMaterial('louver');
      return {
        auto: styles('btnAutoContour'), scissors: styles('btnIntelligentScissors'), contour: styles('btnContour'), initial,
        updated: { shape: contour.dataset.shape, material: contour.dataset.material, indicator: document.getElementById('contourModeIndicator').textContent, title: contour.title }
      };
    });
    expect(state.auto.color).toContain('245, 158, 11');
    expect(state.scissors.color).toContain('239, 68, 68');
    expect(state.contour.background).toContain('linear-gradient');
    expect(state.contour.background).toContain('20, 83, 45');
    expect(state.contour.background).toContain('59, 130, 246');
    expect(state.initial).toEqual({ shape: 'rect', material: 'panel', indicator: '▭ Панель' });
    expect(state.updated).toMatchObject({ shape: 'polygon', material: 'louver', indicator: '⬡ Лувер', title: 'Контур — Многоуг., лувер' });
  });

  test('цвета инструментов и выделенный материал согласованы во всех цветовых темах', async ({ page }) => {
    await openApp(page);
    const themes = await page.evaluate(() => {
      const noTransitions = document.createElement('style');
      noTransitions.textContent = '* { transition: none !important; }';
      document.head.appendChild(noTransitions);
      const names = ['', 'theme-emerald', 'theme-matcha', 'theme-light', 'theme-golden', 'theme-brand'];
      return names.map(theme => {
        document.body.className = theme;
        setContourShape('polygon'); setContourMaterial('louver');
        const color = selector => getComputedStyle(document.querySelector(selector)).color;
        return {
          theme,
          auto: color('#btnAutoContour'), scissors: color('#btnIntelligentScissors'),
          louverShape: color('#contourShapePolygon'), louverMaterial: color('#contourMaterialLouver'),
          panelShape: (() => { setContourMaterial('panel'); return color('#contourShapePolygon'); })()
        };
      });
    });
    for (const theme of themes) {
      expect(theme.auto).toContain(theme.theme === 'theme-light' || theme.theme === 'theme-brand' ? '146, 64, 14' : '245, 158, 11');
      expect(theme.scissors).toContain(theme.theme === 'theme-light' || theme.theme === 'theme-brand' ? '185, 28, 28' : '239, 68, 68');
      const expectedLouver = theme.theme === 'theme-light' || theme.theme === 'theme-brand' ? '29, 78, 216' : '59, 130, 246';
      const expectedPanel = theme.theme === 'theme-light' || theme.theme === 'theme-brand' ? '4, 120, 87' : '16, 185, 129';
      expect(theme.louverShape).toContain(expectedLouver);
      expect(theme.louverMaterial).toContain(expectedLouver);
      expect(theme.panelShape, JSON.stringify(theme)).toContain(expectedPanel);
    }
  });

  test('предпросмотр canvas заливает выделения цветом выбранного инструмента и области', async ({ page }) => {
    await openApp(page);
    const colors = await page.evaluate(() => {
      const source = document.createElement('canvas');
      source.width = 100; source.height = 100;
      const sourceContext = source.getContext('2d');
      sourceContext.fillStyle = '#ffffff'; sourceContext.fillRect(0, 0, 100, 100);
      img = source; img.src = 'synthetic-preview-source';
      canvas.width = 100; canvas.height = 100; zones = []; fillVisualizationVisible = false; currentPageIndex = 0;
      const sample = () => Array.from(ctx.getImageData(50, 50, 1, 1).data).slice(0, 3);
      const rect = (material, tool = 'contour') => {
        currentTool = tool; contourMaterialType = material; isDrawingRect = true; isDrawingPoly = false; isDrawingScissors = false;
        startX = 10; startY = 10; currentX = 90; currentY = 90; redrawCanvas();
        isDrawingRect = false; return sample();
      };
      const polygon = (material, tool = 'contour') => {
        currentTool = tool; contourMaterialType = material; isDrawingRect = false; isDrawingPoly = true; isDrawingScissors = false;
        polyPoints = [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }, { x: 10, y: 90 }]; currentX = 10; currentY = 10; redrawCanvas();
        isDrawingPoly = false; return sample();
      };
      const scissors = () => {
        currentTool = 'intelligentScissors'; isDrawingRect = false; isDrawingPoly = false; isDrawingScissors = true;
        scissorsPath = [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }]; scissorsAnchors = scissorsPath.slice(); currentX = 10; currentY = 90; redrawCanvas();
        return sample();
      };
      const storedScissors = () => {
        isDrawingScissors = false; zones = [{ id: 'saved-scissors', type: 'custom', x: 20, y: 20, w: 60, h: 60, pg: 0, scissors: 1, needsManualGeometry: 1 }];
        redrawCanvas(); return sample();
      };
      const manualGeometry = () => {
        zones = [{ id: 'manual-geometry', type: 'custom', x: 20, y: 20, w: 60, h: 60, pg: 0, needsManualGeometry: 1 }];
        redrawCanvas(); return sample();
      };
      return {
        panelRect: rect('panel'), louverRect: rect('louver'), autoRect: rect('panel', 'autoContour'),
        panelPolygon: polygon('panel'), louverPolygon: polygon('louver'), autoPolygon: polygon('panel', 'autoContour'),
        scissors: scissors(), storedScissors: storedScissors(), manualGeometry: manualGeometry()
      };
    });
    expect(colors.panelRect[1]).toBeLessThan(colors.panelPolygon[1]);
    expect(colors.louverRect[2]).toBeGreaterThan(colors.panelRect[2]);
    expect(colors.louverPolygon[2]).toBeGreaterThan(colors.panelPolygon[2]);
    expect(colors.autoRect[0]).toBeGreaterThan(colors.panelRect[0]);
    expect(colors.autoPolygon[0]).toBeGreaterThan(colors.panelPolygon[0]);
    expect(colors.scissors[0]).toBeGreaterThan(colors.scissors[1]);
    expect(colors.scissors[0]).toBeGreaterThan(colors.panelRect[0]);
    expect(colors.storedScissors[0]).toBeGreaterThan(colors.storedScissors[1]);
    expect(colors.manualGeometry[0]).toBeGreaterThan(colors.manualGeometry[1]);
    expect(colors.manualGeometry[1]).toBeGreaterThan(colors.manualGeometry[2]);
  });

  test('старые имена инструментов совместимы с единым Контуром', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      setTool('panel');
      const panel = { tool: currentTool, shape: contourShape, material: contourMaterialType };
      setTool('custom');
      const custom = { tool: currentTool, shape: contourShape, material: contourMaterialType };
      setTool('louver');
      const louver = { tool: currentTool, shape: contourShape, material: contourMaterialType };
      return { panel, custom, louver };
    });
    expect(result.panel).toEqual({ tool: 'contour', shape: 'rect', material: 'panel' });
    expect(result.custom).toEqual({ tool: 'contour', shape: 'polygon', material: 'panel' });
    expect(result.louver).toEqual({ tool: 'contour', shape: 'rect', material: 'louver' });
  });

  test('Контур создаёт правильный тип для прямоугольника и многоугольника панели и лувера', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      const makeRect = material => {
        setTool('contour');
        setContourShape('rect');
        setContourMaterial(material);
        isDrawingRect = true; startX = 10; startY = 20; currentX = 110; currentY = 220;
        handlePointerUp({ pointerId: 1 });
        const zone = { ...pendingZone };
        zone.modalMaterial = document.getElementById('modalMaterialType').textContent;
        modalOverlay.style.display = 'none';
        return zone;
      };
      const makePolygon = material => {
        setTool('contour');
        setContourShape('polygon');
        setContourMaterial(material);
        isDrawingPoly = true;
        polyPoints = [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 220 }, { x: 10, y: 220 }];
        finishPolygon();
        const zone = { ...pendingZone, points: pendingZone.points.map(point => ({ ...point })) };
        zone.modalMaterial = document.getElementById('modalMaterialType').textContent;
        modalOverlay.style.display = 'none';
        return zone;
      };
      return {
        rectPanel: makeRect('panel'),
        polygonPanel: makePolygon('panel'),
        rectLouver: makeRect('louver'),
        polygonLouver: makePolygon('louver')
      };
    });
    expect(result.rectPanel).toMatchObject({ type: 'panel', isPoly: false, panelArt: expect.any(String), louverArt: null, modalMaterial: 'ПАНЕЛЬ' });
    expect(result.polygonPanel).toMatchObject({ type: 'panel', isPoly: true, panelArt: expect.any(String), louverArt: null, modalMaterial: 'ПАНЕЛЬ' });
    expect(result.rectLouver).toMatchObject({ type: 'louver', isPoly: false, panelArt: null, louverArt: expect.any(String), modalMaterial: 'ЛУВЕР' });
    expect(result.polygonLouver).toMatchObject({ type: 'louver', isPoly: true, panelArt: null, louverArt: expect.any(String), needsManualGeometry: 1, dimensionSource: 'missing', modalMaterial: 'ЛУВЕР' });
  });

  test('перекрывающийся контур не сохраняется и не меняет старую зону', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{
        id: 'old-zone', type: 'panel', panelArt: 'K01-53N', louverArt: null,
        x: 100, y: 100, w: 180, h: 180, realWidth: 1300, realHeight: 2900,
        qty: 3, pg: 0
      }];
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      canvas.width = 1000; canvas.height = 1000;
      setTool('contour');
      setContourShape('rect');
      setContourMaterial('panel');
      const rect = canvas.getBoundingClientRect();
      const point = (x, y) => ({
        clientX: rect.left + x * rect.width / canvas.width,
        clientY: rect.top + y * rect.height / canvas.height,
        pointerId: 41,
        preventDefault() {}
      });
      handlePointerDown(point(150, 150));
      const startedNewDrawing = isDrawingRect && !isResizing;
      // В тестовом окружении холст может не иметь CSS-размеров, поэтому
      // после проверки приоритета старта задаём координаты завершения явно.
      startX = 150; startY = 150; currentX = 300; currentY = 300;
      handlePointerUp(point(300, 300));
      document.getElementById('inputRealWidth').value = '700';
      document.getElementById('inputRealHeight').value = '800';
      saveZone();
      const old = zones.find(z => z.id === 'old-zone');
      const newZone = zones.find(z => z.id !== 'old-zone');
      return {
        startedNewDrawing,
        count: zones.length,
        modalClosed: document.getElementById('modalOverlay').style.display !== 'block',
        old: old && { panelArt: old.panelArt, realWidth: old.realWidth,
          realHeight: old.realHeight, qty: old.qty, x: old.x, y: old.y, w: old.w, h: old.h },
        newZone: newZone && { x: newZone.x, y: newZone.y, w: newZone.w, h: newZone.h }
      };
    });
    expect(result.startedNewDrawing).toBe(true);
    expect(result.count).toBe(1);
    expect(result.modalClosed).toBe(true);
    expect(result.old).toEqual({ panelArt: 'K01-53N', realWidth: 1300, realHeight: 2900, qty: 3, x: 100, y: 100, w: 180, h: 180 });
    expect(result.newZone).toBeUndefined();
  });

  test('новый прямоугольник останавливается у соседней зоны без нахлёста', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'old-zone', type: 'panel', x: 100, y: 100, w: 180, h: 180, pg: 0 }];
      startX = 0; startY = 150;
      const end = constrainRectEnd(500, 300);
      const candidate = { x: 0, y: 150, w: end.x, h: end.y - 150, pg: 0 };
      return { end, intersects: zoneIntersectsExisting(candidate), direct: polygonsHaveAreaIntersection(zonePolygon(candidate), zonePolygon(zones[0])), oldRight: 280 };
    });
    expect(result.end.x).toBe(100);
    expect(result.intersects).toBe(false);
    expect(result.oldRight).toBe(280);
  });

  test('край и точка нового контура прилипают к границе соседней зоны', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'old-zone', type: 'panel', x: 100, y: 100, w: 180, h: 180, pg: 0 }];
      startX = 0; startY = 150;
      const rectEnd = constrainRectEnd(94, 300);
      const point = snapPointToExistingBoundary({ x: 94, y: 150 });
      return { rectEnd, point };
    });
    expect(result.rectEnd.x).toBe(100);
    expect(result.point).toEqual({ x: 100, y: 150 });
  });

  test('соседний прямоугольник выравнивает нижний край в пределах 33 пикселей', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      canvas.width = 1000;
      canvas.getBoundingClientRect = () => ({ width: 1000 });
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'left-zone', type: 'panel', x: 100, y: 100, w: 300, h: 300, pg: 0 }];
      startX = 420; startY = 100;
      const withinThreshold = constrainRectEnd(720, 428);
      const beyondThreshold = constrainRectEnd(720, 440);
      return { withinThreshold, beyondThreshold };
    });
    expect(result.withinThreshold).toEqual({ x: 720, y: 400 });
    expect(result.beyondThreshold).toEqual({ x: 720, y: 440 });
  });

  test('размеры зоны редактируются встроенной цифровой панелью и поле расширяется под длинное число', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'dimensions-zone', type: 'panel', panelArt: 'K01-53N', x: 10, y: 10, w: 100, h: 100, realWidth: 9, realHeight: 12345, pg: 0 }];
      renderList();
      const fields = document.querySelectorAll('.dim-input');
      const before = Array.from(fields).map(field => parseFloat(field.style.width));
      openDimensionKeypad(0, 'realWidth');
      dimensionKeypadClear();
      for (const digit of '123') dimensionKeypadPress(digit);
      const preview = document.getElementById('dimensionKeypadDisplay').textContent;
      closeDimensionKeypad();
      const canceledValue = zones[0].realWidth;
      openDimensionKeypad(0, 'realWidth');
      dimensionKeypadClear();
      for (const digit of '123456') dimensionKeypadPress(digit);
      dimensionKeypadCommit();
      const updatedFields = document.querySelectorAll('.dim-input');
      return {
        before,
        preview,
        canceledValue,
        after: parseFloat(updatedFields[0].style.width),
        short: dimensionInputWidth(9),
        long: dimensionInputWidth(12345),
        changed: dimensionInputWidth(123456),
        actual: Array.from(updatedFields).map(field => ({
          rectWidth: field.getBoundingClientRect().width,
          computedWidth: getComputedStyle(field).width,
          value: field.textContent.trim()
        })),
        overlayHidden: document.getElementById('dimensionKeypadOverlay').getAttribute('aria-hidden') === 'true'
      };
    });
    expect(result.before[0]).toBe(result.short);
    expect(result.before[1]).toBe(result.long);
    expect(result.preview).toBe('123');
    expect(result.canceledValue).toBe(9);
    expect(result.after).toBeGreaterThan(result.before[0]);
    expect(result.actual[0].rectWidth).toBe(result.changed);
    expect(result.actual[1].rectWidth).toBe(result.long);
    expect(result.actual[0].value).toBe('123456');
    expect(result.overlayHidden).toBe(true);
  });

  test('ручка зоны изменяет её размер, а не создаёт новую область', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'resize-zone', type: 'panel', panelArt: 'K01-53N',
        x: 100, y: 100, w: 180, h: 180, realWidth: 1300, realHeight: 2900, qty: 1, pg: 0 }];
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      canvas.width = 1000; canvas.height = 1000;
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000 });
      setTool('contour');
      const event = (x, y) => ({ clientX: x, clientY: y, pointerId: 77, preventDefault() {} });
      handlePointerDown(event(280, 280));
      const startedResize = isResizing && resizingZone?.id === 'resize-zone';
      handlePointerMove(event(320, 340));
      handlePointerUp(event(320, 340));
      return { startedResize, count: zones.length, zone: zones[0] && { x: zones[0].x, y: zones[0].y, w: zones[0].w, h: zones[0].h } };
    });
    expect(result.startedResize).toBe(true);
    expect(result.count).toBe(1);
    expect(result.zone).toEqual({ x: 100, y: 100, w: 220, h: 240 });
  });

  test('упрощение Автоконтура сохраняет ортогональные сегменты', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      const points = autoContourOrthogonal([
        { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 40 },
        { x: 20, y: 40 }, { x: 20, y: 43 }, { x: 20, y: 80 },
        { x: 0, y: 80 }
      ], 6);
      const diagonal = points.filter((point, index, list) => {
        const next = list[(index + 1) % list.length];
        return point.x !== next.x && point.y !== next.y;
      });
      return { count: points.length, diagonalCount: diagonal.length };
    });
    expect(result.count).toBeGreaterThanOrEqual(3);
    expect(result.diagonalCount).toBe(0);
  });

  test('Intelligent Scissors создаёт полигон и требует ручных размеров', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      setTool('intelligentScissors');
      handleScissorsClick({ x: 100, y: 100 });
      handleScissorsClick({ x: 300, y: 100 });
      handleScissorsClick({ x: 300, y: 260 });
      handleScissorsClick({ x: 100, y: 260 });
      finishScissors();
      return {
        active: currentTool,
        button: document.getElementById('btnIntelligentScissors').getAttribute('aria-pressed'),
        points: pendingZone && pendingZone.points ? pendingZone.points.length : 0,
        isPoly: Boolean(pendingZone && pendingZone.isPoly),
        manual: pendingZone && pendingZone.needsManualGeometry,
        modal: document.getElementById('modalOverlay').style.display
      };
    });
    expect(result.active).toBe('intelligentScissors');
    expect(result.button).toBe('true');
    expect(result.points).toBeGreaterThanOrEqual(4);
    expect(result.isPoly).toBe(true);
    expect(result.manual).toBe(1);
    expect(result.modal).toBe('block');
  });

  test('поиск артикула работает внутри списка распознанной панели', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'search-zone', type: 'panel', panelArt: 'K01-53N', louverArt: null, x: 10, y: 10, w: 100, h: 100, realWidth: 1000, realHeight: 2000, pg: 0 }];
      renderList();
      toggleSearchableSelect('zoneArticle0');
      const menu = document.querySelector('#zoneArticle0Picker .searchable-select-menu') || document.querySelector('.searchable-select-menu-floating');
      const floating = !!menu && menu.parentElement === document.body && getComputedStyle(menu).position === 'fixed';
      const search = document.getElementById('zoneArticle0Search');
      search.value = 'H091';
      filterSearchableSelect('zoneArticle0');
      const visible = [...document.querySelectorAll('#zoneArticle0Options .searchable-select-option')].map(item => item.textContent);
      document.querySelector('#zoneArticle0Options .searchable-select-option')?.click();
      const thumbnail = document.querySelector('#zone-item-search-zone .zone-panel-thumb');
      return {
        visible,
        selected: zones[0].panelArt,
        pickerOpen: document.getElementById('zoneArticle0Picker')?.classList.contains('open'),
        floating,
        floatingAfter: [...document.querySelectorAll('.searchable-select-menu-floating')].length,
        thumbnail: thumbnail ? { width: thumbnail.getBoundingClientRect().width, height: thumbnail.getBoundingClientRect().height, src: thumbnail.getAttribute('src') } : null
      };
    });
    expect(result.visible.some(text => text.includes('H091-Y'))).toBe(true);
    expect(result.selected).toBe('H091-Y');
    expect(result.pickerOpen).toBe(false);
    expect(result.floating).toBe(true);
    expect(result.floatingAfter).toBe(0);
    expect(result.thumbnail).toMatchObject({ width: 24, height: 28 });
    expect(result.thumbnail.src).toContain('H091-Y');
  });

  test('ручная цена основной строки сохраняется после пересчёта', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      zones = [{ id: 'z-regression', type: 'panel', x: 0, y: 0, w: 100, h: 100,
        realWidth: 1000, realHeight: 1000, qty: 1, pg: 0, auto: 0 }];
      calculate();
    });
    const price = page.locator('#invoiceBody .calc-base-price').first();
    await price.fill('12345');
    await price.dispatchEvent('change');
    await page.evaluate(() => calculate());
    await expect(price).toHaveValue('12345');
  });

  test('CSV считает дробный итог без потери десятичной части', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      manualItems = [{ id: 'm_1', name: 'Дробная позиция', qty: 1, unit: 'шт', price: 0.5 }];
      calculate();
    });
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /CSV/ }).click();
    const download = await downloadPromise;
    const content = await fs.readFile(await download.path(), 'utf8');
    const totalLine = content.trim().split('\n').at(-1);
    // Размер стены и стеновые комплектующие не входят в итоговую сумму.
    expect(totalLine).toContain('10000.5');
  });

  test('подсветка зоны по canvas работает при zoom/pan и любом активном инструменте', async ({ page }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      pages = [{ label: 1 }];
      currentPageIndex = 0;
      zones = [{ id: 'zoom-hover-zone', type: 'panel', x: 250, y: 180, w: 200, h: 220,
        realWidth: 1000, realHeight: 2000, qty: 1, pg: 0 }];
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      canvas.width = 1000;
      canvas.height = 800;
      canvas.style.display = 'block';
      panX = 45;
      panY = -30;
      applyZoom(2.2);
      const transformedRect = new DOMRect(100, 80, 2200, 1760);
      canvas.getBoundingClientRect = () => transformedRect;
      renderList();
      const clientX = transformedRect.left + transformedRect.width * 0.35;
      const clientY = transformedRect.top + transformedRect.height * 0.3625;
      const tools = ['move', 'contour', 'autoContour', 'intelligentScissors'];
      const results = tools.map(tool => {
        setTool(tool);
        hoveredZoneId = null;
        canvas.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, pointerId: 77, pointerType: 'pen', clientX, clientY
        }));
        return { tool, hoveredZoneId };
      });
      return { results, cursor: canvas.style.cursor };
    });
    await expect(page.locator('#zone-item-zoom-hover-zone')).toHaveClass(/hovered/);
    expect(result.results).toEqual([
      { tool: 'move', hoveredZoneId: 'zoom-hover-zone' },
      { tool: 'contour', hoveredZoneId: 'zoom-hover-zone' },
      { tool: 'autoContour', hoveredZoneId: 'zoom-hover-zone' },
      { tool: 'intelligentScissors', hoveredZoneId: 'zoom-hover-zone' }
    ]);
    expect(result.cursor).toBe('crosshair');
  });

  test('поля размеров на мобильном viewport не меняют масштаб canvas и блокируют жестовый zoom', async ({ page }) => {
    const mobileContext = await page.context().browser().newContext({
      baseURL: 'http://127.0.0.1:4174',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2
    });
    try {
      const mobilePage = await mobileContext.newPage();
      await openApp(mobilePage);
      const initial = await mobilePage.evaluate(() => {
        pages = [{ label: 1 }];
        currentPageIndex = 0;
        zones = [{ id: 'mobile-dimension-zone', type: 'panel', x: 100, y: 100, w: 180, h: 300,
          realWidth: 1200, realHeight: 3000, qty: 1, pg: 0 }];
        canvas.width = 1000;
        canvas.height = 800;
        applyZoom(1.4);
        renderList();
        redrawCanvas();
        return { zoom: currentZoom, viewportScale: window.visualViewport?.scale ?? 1 };
      });
      await mobilePage.evaluate(() => toggleSidebar());
      const widthField = mobilePage.locator('#zone-item-mobile-dimension-zone .dim-input').first();
      await widthField.tap();
      const touchBehavior = await widthField.evaluate(field => ({
        fontSize: parseFloat(getComputedStyle(field).fontSize),
        touchAction: getComputedStyle(field).touchAction,
        tagName: field.tagName,
        activeElementIsInput: document.activeElement?.tagName === 'INPUT',
        keypadVisible: document.getElementById('dimensionKeypadOverlay').style.display === 'flex'
      }));
      await mobilePage.locator('#dimensionKeypadClear').tap();
      for (const digit of '1234') {
        await mobilePage.locator(`#dimensionKeypadOverlay [data-digit="${digit}"]`).tap();
      }
      await mobilePage.locator('#dimensionKeypadDone').tap();
      const result = await mobilePage.evaluate(() => ({
        zoom: currentZoom,
        width: zones[0].realWidth,
        viewportScale: window.visualViewport?.scale ?? 1,
        keypadHidden: document.getElementById('dimensionKeypadOverlay').getAttribute('aria-hidden') === 'true'
      }));
      expect(touchBehavior.fontSize).toBeGreaterThanOrEqual(16);
      expect(touchBehavior.touchAction).toBe('manipulation');
      expect(touchBehavior.tagName).toBe('BUTTON');
      expect(touchBehavior.activeElementIsInput).toBe(false);
      expect(touchBehavior.keypadVisible).toBe(true);
      expect(result.zoom).toBe(initial.zoom);
      expect(result.viewportScale).toBe(initial.viewportScale);
      expect(result.width).toBe(1234);
      expect(result.keypadHidden).toBe(true);
    } finally {
      await mobileContext.close();
    }
  });
});
