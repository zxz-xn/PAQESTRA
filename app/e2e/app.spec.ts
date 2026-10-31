import { expect, test } from '@playwright/test';
import {
  acceptDisclaimer,
  closeDrawerIfOpen,
  ensureActiveDevice,
  goto,
  launchApp,
  visibleMessages,
  type LaunchedApp,
} from './helpers';

let launched: LaunchedApp;

test.beforeEach(async () => {
  launched = await launchApp();
});

test.afterEach(async () => {
  await launched.close();
});

test('shows the first-run disclaimer and requires consent', async () => {
  const { page } = launched;
  const modal = page.getByTestId('disclaimer-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText(/not affiliated with Apple|Apple/i);

  const continueButton = page.getByTestId('disclaimer-accept');
  await expect(continueButton).toBeDisabled();
  await page.getByTestId('disclaimer-checkbox').check();
  await expect(continueButton).toBeEnabled();
  await continueButton.click();
  await expect(modal).toBeHidden();

  await expect(page.getByTestId('nav-devices')).toBeVisible();
  await expect(page.getByTestId('device-card').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('device-card').first()).toContainText(/iPhone/);
});

test('lists devices with model and iOS version and can connect', async () => {
  const { page } = launched;
  await acceptDisclaimer(page);
  await goto(page, 'nav-devices');

  const cards = page.getByTestId('device-card');
  await expect(cards).toHaveCount(2, { timeout: 20_000 });
  await expect(cards.first()).toContainText('17.5.1');
  await expect(cards.nth(1)).toContainText('16.7.8');

  const connect = page.getByTestId('device-connect').first();
  if ((await connect.count()) > 0) await connect.click();
  await expect(page.getByTestId('device-status').first()).toContainText(/connected|ready/i, {
    timeout: 15_000,
  });
});

test('sets and clears a simulated location from the map workspace', async () => {
  const { page } = launched;
  await acceptDisclaimer(page);
  await goto(page, 'nav-map');

  await page.getByTestId('map-lat').fill('37.7749');
  await page.getByTestId('map-lng').fill('-122.4194');
  await page.getByTestId('map-set').click();
  await expect(page.getByTestId('map-status')).toContainText(/simulat/i, { timeout: 15_000 });

  await page.getByTestId('map-clear').click();
  await expect(page.getByTestId('map-status')).toContainText(/real|cleared|idle/i, {
    timeout: 15_000,
  });
});

test('imports a route, validates it and runs a simulation with progress', async () => {
  const { page } = launched;
  await acceptDisclaimer(page);
  await goto(page, 'nav-routes');

  await page.getByTestId('route-paste').click();
  const textarea = page.getByTestId('route-paste-input');
  await expect(textarea).toBeVisible();
  await textarea.fill('37.7749,-122.4194\n37.7751,-122.4190\n37.7754,-122.4185');
  await page.getByTestId('route-paste-confirm').click();

  await expect(page.getByTestId('route-point-item')).toHaveCount(3);
  await expect(page.getByTestId('route-distance')).toContainText(/\d/);

  await ensureActiveDevice(page);
  await goto(page, 'nav-simulator');
  await expect(page.getByTestId('sim-state')).toContainText(/idle/i, { timeout: 20_000 });
  await page.getByTestId('sim-speed').fill('5');
  await page.getByTestId('sim-start').click();
  await expect(page.getByTestId('sim-state')).toContainText(/running/i, { timeout: 20_000 });
  await expect(page.getByTestId('sim-distance')).not.toHaveText(/^0(\.0+)?\s?m$/, {
    timeout: 20_000,
  });

  await page.getByTestId('sim-pause').click();
  await expect(page.getByTestId('sim-state')).toContainText(/paused/i);
  await page.getByTestId('sim-resume').click();
  await expect(page.getByTestId('sim-state')).toContainText(/running/i);
  await page.getByTestId('sim-stop').click();
  await expect(page.getByTestId('sim-state')).toContainText(/idle/i);
  const messages = await visibleMessages(page);
  expect(messages).toMatch(/real location|restored/i);
});

test('switches language and theme without missing translations', async () => {
  const { page } = launched;
  await acceptDisclaimer(page);
  await goto(page, 'nav-settings');

  await page.getByTestId('settings-language').locator('.ant-select-selector').click();
  await page.getByTitle('简体中文').click();
  await expect(page.getByTestId('nav-devices')).toContainText(/设备/, { timeout: 15_000 });

  await page.getByTestId('settings-theme').getByText('暗色', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByTestId('settings-theme').getByText('亮色', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('shows logs, diagnostics and the about page', async () => {
  const { page } = launched;
  await acceptDisclaimer(page);

  await goto(page, 'nav-logs');
  await expect(page.getByTestId('log-list')).toBeVisible();
  await expect(page.getByTestId('log-row').first()).toBeVisible({ timeout: 20_000 });

  await goto(page, 'nav-settings');
  await page.getByTestId('settings-diagnostics').click();
  await expect(page.getByTestId('diagnostics-panel')).toBeVisible();
  await expect(page.getByTestId('diagnostic-item')).toHaveCount(9);
  await closeDrawerIfOpen(page);

  await goto(page, 'nav-about');
  await expect(page.getByTestId('about-version')).toContainText(/\d+\.\d+\.\d+/);
  await expect(page.getByTestId('about-license')).toContainText(/GPL-3\.0/);
  await expect(page.getByTestId('about-disclaimer')).toBeVisible();
});
