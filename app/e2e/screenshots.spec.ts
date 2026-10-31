import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { acceptDisclaimer, goto, launchApp } from './helpers';

/**
 * Generates the screenshots referenced by README.md / README.zh-CN.md.
 * Run with: npx playwright test e2e/screenshots.spec.ts
 */
const outputDir = join(__dirname, '..', '..', 'docs', 'screenshots');

test.describe.configure({ mode: 'serial' });

test('capture documentation screenshots', async () => {
  mkdirSync(outputDir, { recursive: true });
  const launched = await launchApp();
  const { page } = launched;
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outputDir, 'disclaimer.png') });

    await acceptDisclaimer(page);
    await goto(page, 'nav-devices');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outputDir, 'devices.png') });

    await goto(page, 'nav-map');
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: join(outputDir, 'map.png') });

    await goto(page, 'nav-routes');
    await page.getByTestId('route-paste').click();
    await page
      .getByTestId('route-paste-input')
      .fill('37.7749,-122.4194\n37.7752,-122.4188\n37.7757,-122.4181\n37.7761,-122.4174');
    await page.getByTestId('route-paste-confirm').click();
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: join(outputDir, 'routes.png') });

    await goto(page, 'nav-simulator');
    await page.getByTestId('sim-start').click();
    await expect(page.getByTestId('sim-state')).toContainText(/running/i, { timeout: 20_000 });
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: join(outputDir, 'simulator.png') });
    await page.getByTestId('sim-stop').click();

    await goto(page, 'nav-logs');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outputDir, 'logs.png') });

    await goto(page, 'nav-settings');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outputDir, 'settings.png') });

    await page.getByTestId('settings-diagnostics').click();
    await page.waitForTimeout(1_200);
    await page.screenshot({ path: join(outputDir, 'diagnostics.png') });

    await goto(page, 'nav-about');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outputDir, 'about.png') });
  } finally {
    await launched.close();
  }
});
