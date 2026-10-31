import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { acceptDisclaimer, ensureActiveDevice, goto, launchApp } from './helpers';

/**
 * Generates the screenshots referenced by README.md / README.zh-CN.md.
 * Run with: npx playwright test e2e/screenshots.spec.ts
 *
 * The capture uses the AMap tile preset because it is reachable from the
 * build machine; OpenStreetMap remains the product default.
 */
const outputDir = join(__dirname, '..', '..', 'docs', 'screenshots');

const ROUTE = [
  '39.909230,116.397428',
  '39.909700,116.398100',
  '39.910200,116.398900',
  '39.910800,116.399600',
  '39.911300,116.400400',
].join('\n');

test.describe.configure({ mode: 'serial' });

test('capture documentation screenshots', async () => {
  mkdirSync(outputDir, { recursive: true });
  const launched = await launchApp({ packaged: true });
  const { page } = launched;
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outputDir, 'disclaimer.png') });

    await acceptDisclaimer(page);

    // Use the AMap tile preset so the map screenshots contain real map tiles.
    await goto(page, 'nav-settings');
    await page.getByTestId('settings-map-provider').locator('.ant-select-selector').click();
    await page.getByTitle('AMap (GCJ-02)').click();
    await page.getByTestId('settings-map-save').click();
    await page.waitForTimeout(600);

    await goto(page, 'nav-devices');
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(outputDir, 'devices.png') });

    await goto(page, 'nav-routes');
    await page.getByTestId('route-paste').click();
    await page.getByTestId('route-paste-input').fill(ROUTE);
    await page.getByTestId('route-paste-confirm').click();
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: join(outputDir, 'routes.png') });

    await goto(page, 'nav-map');
    await page.waitForTimeout(2_800);
    await page.screenshot({ path: join(outputDir, 'map.png') });

    await ensureActiveDevice(page);
    await goto(page, 'nav-simulator');
    await expect(page.getByTestId('sim-state')).toContainText(/idle/i, { timeout: 20_000 });
    await page.getByTestId('sim-start').click();
    await expect(page.getByTestId('sim-state')).toContainText(/running/i, { timeout: 20_000 });
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: join(outputDir, 'simulator.png') });
    await page.getByTestId('sim-stop').click();
    await expect(page.getByTestId('sim-state')).toContainText(/idle/i);

    await goto(page, 'nav-logs');
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(outputDir, 'logs.png') });

    await goto(page, 'nav-settings');
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(outputDir, 'settings.png') });

    await page.getByTestId('settings-diagnostics').click();
    await expect(page.getByTestId('diagnostics-panel')).toBeVisible();
    await page.waitForTimeout(1_200);
    await page.screenshot({ path: join(outputDir, 'diagnostics.png') });

    await page.keyboard.press('Escape');
    await page
      .locator('.ant-drawer-mask')
      .waitFor({ state: 'hidden' })
      .catch(() => undefined);
    await goto(page, 'nav-about');
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(outputDir, 'about.png') });
  } finally {
    await launched.close();
  }
});
