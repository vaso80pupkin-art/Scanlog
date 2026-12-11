const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

async function openApp(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#editorView')).toBeVisible();
}

test.describe('Регрессии состояния проекта', () => {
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
      await clearState();
    });
    await expect(page.locator('#wallW')).toHaveValue('3000');
    await expect(page.locator('#wallH')).toHaveValue('2800');
    await expect(page.locator('#invoiceNum')).toHaveValue('4967');
    await expect(page.locator('#priceMode')).toHaveValue('retail');
    await expect(page.locator('#panelType')).toHaveValue('K01-127X');
    await expect(page.locator('#louverWidth')).toHaveValue('K01-17N');
  });

  test('добавляет Автоконтур первым инструментом и активирует его отдельно от лассо', async ({ page }) => {
    await openApp(page);
    const tools = page.locator('.floating-tools .tool-btn');
    await expect(tools.first()).toHaveAttribute('id', 'btnAutoContour');
    await expect(tools.first()).toContainText('Автоконтур');
    await page.evaluate(() => setTool('autoContour'));
    await expect(page.locator('#btnAutoContour')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btnPoly')).toHaveAttribute('aria-pressed', 'false');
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
      const search = document.getElementById('zoneArticle0Search');
      search.value = 'H091';
      filterSearchableSelect('zoneArticle0');
      const visible = [...document.querySelectorAll('#zoneArticle0Options .searchable-select-option')].map(item => item.textContent);
      chooseSearchableOption('zoneArticle0', 'H091-Y');
      return { visible, selected: zones[0].panelArt, pickerOpen: document.getElementById('zoneArticle0Picker')?.classList.contains('open') };
    });
    expect(result.visible.some(text => text.includes('H091-Y'))).toBe(true);
    expect(result.selected).toBe('H091-Y');
    expect(result.pickerOpen).toBe(false);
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
    // В сумму теперь также входит плинтус с подсветкой: 4 отрезка × 8 000 ₸.
    expect(totalLine).toContain('54000.5');
  });
});
