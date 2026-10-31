import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, _electron as electron } from '@playwright/test';

/**
 * Smoke test for the packaged application (electron-builder output). It uses
 * the real PyInstaller sidecar, so it proves the packaged resource layout,
 * preload path and sidecar wiring. Skipped when the app has not been packaged.
 */
const packagedExe = join(__dirname, '..', 'dist', 'win-unpacked', 'Pacesync.exe');

test('packaged build starts, shows diagnostics and reports its real sidecar', async () => {
  test.skip(!existsSync(packagedExe), 'Run `npm --prefix app run dist` before this test.');

  const dataDir = mkdtempSync(join(tmpdir(), 'pacesync-packaged-'));
  const env: Record<string, string | undefined> = { ...process.env, PACESYNC_DATA_DIR: dataDir };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PACESYNC_SIDECAR_PATH;
  delete env.PACESYNC_PYTHON;

  const app = await electron.launch({ executablePath: packagedExe, args: [], env });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByTestId('disclaimer-modal')).toBeVisible();
    await page.getByTestId('disclaimer-checkbox').check();
    await page.getByTestId('disclaimer-accept').click();
    await expect(page.getByTestId('disclaimer-modal')).toBeHidden();

    await page.getByTestId('nav-devices').click();
    await expect(page.getByTestId('devices-refresh')).toBeVisible();

    await page.getByTestId('nav-settings').click();
    await page.getByTestId('settings-diagnostics').click();
    await expect(page.getByTestId('diagnostics-panel')).toBeVisible();
    await expect(page.getByTestId('diagnostic-item')).toHaveCount(9);
    await page.keyboard.press('Escape');
    await page
      .locator('.ant-drawer-mask')
      .waitFor({ state: 'hidden' })
      .catch(() => undefined);

    // The packaged sidecar is a PyInstaller executable; its version must be
    // reported by the diagnostics chain, proving the real process is running.
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-version')).toContainText(/\d+\.\d+\.\d+/);
  } finally {
    await app.close().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 300));
    rmSync(dataDir, { recursive: true, force: true });
  }
});
