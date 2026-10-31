import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  close(): Promise<void>;
}

const appDir = join(__dirname, '..');
const stubSidecar = join(__dirname, 'stub-sidecar.mjs');
const packagedExe = join(appDir, 'dist', 'win-unpacked', 'PAQESTRA.exe');

/**
 * Launches the built Electron application with the synthetic RPC sidecar and a
 * throw-away data directory, so end-to-end runs never touch real user data.
 * Pass `packaged: true` to drive the electron-builder output instead of the
 * development bundles (used for the documentation screenshots).
 *
 * The UI language is seeded through preferences.json because the product now
 * defaults to Simplified Chinese.
 */
export async function launchApp(
  options: {
    acceptedDisclaimer?: boolean;
    packaged?: boolean;
    language?: 'en' | 'zh-CN';
    theme?: 'light' | 'dark' | 'system';
  } = {},
): Promise<LaunchedApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'paqestra-e2e-'));
  writeFileSync(
    join(dataDir, 'preferences.json'),
    `${JSON.stringify(
      {
        language: options.language ?? 'en',
        theme: options.theme ?? 'light',
        disclaimerAccepted: false,
        disclaimerVersion: 1,
        minimizeToTray: false,
        closeToTray: false,
        launchAtLogin: false,
        windowBounds: { width: 1280, height: 800, x: null, y: null, maximized: false },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  // The host environment may run under ELECTRON_RUN_AS_NODE (for example when
  // the test runner itself is spawned from an Electron-based tool). The app
  // must launch as a real Electron browser process, so the variable is removed
  // for this child only.
  const env: Record<string, string | undefined> = {
    ...process.env,
    PAQESTRA_DATA_DIR: dataDir,
    PAQESTRA_SIDECAR_PATH: stubSidecar,
    PAQESTRA_E2E: '1',
    NODE_ENV: 'test',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const usePackaged = options.packaged === true && existsSync(packagedExe);
  const app = await electron.launch(
    usePackaged
      ? { executablePath: packagedExe, args: [], env }
      : { args: [appDir], cwd: appDir, env },
  );
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  if (options.acceptedDisclaimer) {
    await acceptDisclaimer(page);
  }
  return {
    app,
    page,
    dataDir,
    async close() {
      await app.close().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      try {
        rmSync(dataDir, { recursive: true, force: true });
      } catch {
        // The renderer may still hold a file handle on Windows; ignored.
      }
    },
  };
}

export async function acceptDisclaimer(page: Page): Promise<void> {
  const modal = page.getByTestId('disclaimer-modal');
  if (!(await modal.isVisible().catch(() => false))) return;
  await page.getByTestId('disclaimer-checkbox').check();
  await page.getByTestId('disclaimer-accept').click();
  await modal.waitFor({ state: 'hidden' });
}

export async function goto(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).click();
}

/**
 * Makes sure the device page has connected at least one device and selected it
 * as the simulation target. The synthetic sidecar exposes two devices, so the
 * app cannot auto-select one for the user.
 */
export async function ensureActiveDevice(page: Page): Promise<void> {
  await goto(page, 'nav-devices');
  await page.waitForTimeout(400);

  const connect = page.getByTestId('device-connect').first();
  if ((await connect.count()) > 0) {
    await connect.click();
    // The disconnect button only exists once the device session is connected,
    // which keeps this helper independent of the UI language.
    await expect(page.getByTestId('device-disconnect').first()).toBeVisible({
      timeout: 15_000,
    });
  }

  const setActive = page.getByTestId('device-set-active').first();
  if ((await setActive.count()) > 0 && (await setActive.isEnabled())) {
    await setActive.click();
  }
  await page.waitForTimeout(300);
}

/** Closes the Ant Design diagnostics drawer so navigation stays clickable. */
export async function closeDrawerIfOpen(page: Page): Promise<void> {
  const close = page.locator('.ant-drawer-close').first();
  if ((await close.count()) > 0 && (await close.isVisible().catch(() => false))) {
    await close.click();
    await expect(page.locator('.ant-drawer-mask')).toBeHidden({ timeout: 10_000 });
  }
}

/** Reads the Ant Design message/notification text currently on screen. */
export async function visibleMessages(page: Page): Promise<string> {
  return (
    await page
      .locator('.ant-message-notice-content, .ant-notification-notice-message')
      .allTextContents()
  ).join('\n');
}
