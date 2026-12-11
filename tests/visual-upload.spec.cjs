const { test, expect } = require('@playwright/test');

const uploadButton = '#btnLoadFile';
const pdfInput = '#fileInput';

async function openApp(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator(uploadButton)).toBeVisible();
}

async function installReaderScenario(page, scenario) {
  await page.evaluate(({ scenario }) => {
    window.__scanlogVisualAlerts = [];
    window.alert = message => window.__scanlogVisualAlerts.push(String(message));
    window.FileReader = class {
      readAsArrayBuffer() {
        queueMicrotask(() => {
          if (scenario === 'error' && this.onerror) this.onerror(new Event('error'));
          if (scenario === 'abort' && this.onabort) this.onabort(new Event('abort'));
          if (scenario === 'pdf-error' && this.onload) {
            this.onload({ target: { result: new ArrayBuffer(8) } });
          }
        });
      }
    };
    if (scenario === 'pdf-error') {
      window.pdfjsLib = {
        getDocument: () => ({ promise: Promise.reject(new Error('synthetic PDF parse error')) }),
      };
    }
  }, { scenario });
}

async function uploadSyntheticPdf(page) {
  await page.locator(pdfInput).setInputFiles({
    name: 'synthetic.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-synthetic%'),
  });
  await page.waitForTimeout(80);
}

test.describe('Визуальная регрессия загрузчика PDF', () => {
  test('состояние прогресса загрузки', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => window.setFileUploadProgress(42));
    await expect(page.locator(uploadButton)).toHaveScreenshot('upload-progress.png');
  });

  test('ошибка чтения файла', async ({ page }) => {
    await openApp(page);
    await installReaderScenario(page, 'error');
    await uploadSyntheticPdf(page);
    await expect(page.locator(uploadButton)).toHaveScreenshot('upload-error-file-reader.png');
    await expect.poll(() => page.evaluate(() => window.__scanlogVisualAlerts)).toContain('Не удалось прочитать файл.');
  });

  test('ошибка разбора PDF', async ({ page }) => {
    await openApp(page);
    await installReaderScenario(page, 'pdf-error');
    await uploadSyntheticPdf(page);
    await expect(page.locator(uploadButton)).toHaveScreenshot('upload-error-pdf-parse.png');
    await expect.poll(() => page.evaluate(() => window.__scanlogVisualAlerts)).toContain('Не удалось прочитать PDF файл.');
  });

  test('отмена чтения файла', async ({ page }) => {
    await openApp(page);
    await installReaderScenario(page, 'abort');
    await uploadSyntheticPdf(page);
    await expect(page.locator(uploadButton)).toHaveScreenshot('upload-error-abort.png');
    await expect.poll(() => page.evaluate(() => window.__scanlogVisualAlerts)).toContain('Чтение файла отменено.');
  });
});
