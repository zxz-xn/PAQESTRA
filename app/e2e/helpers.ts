import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  close(): Promise<void>;
}

const appDir = join(__dirname, '..');
const stubSidecar = join(__dirname, 'stub-sidecar.mjs');

/**
 * Launches the built Electron application with the synthetic RPC sidecar and a
 * throw-away data directory, so end-to-end runs never touch real user data.
 */
export async function launchApp(options: { acceptedDisclaimer?: boolean } = {}): Promise<LaunchedApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'pacesync-e2e-'));
  const app = await electron.launch({
    args: [appDir],
    cwd: appDir,
    env: {
      ...process.env,
      PACESYNC_DATA_DIR: dataDir,
      PACESYNC_SIDECAR_PATH: stubSidecar,
      PACESYNC_E2E: '1',
      NODE_ENV: 'test'
    }
  });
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
    }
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

/** Reads the Ant Design message/notification text currently on screen. */
export async function visibleMessages(page: Page): Promise<string> {
  return (await page.locator('.ant-message-notice-content, .ant-notification-notice-message').allTextContents()).join('\n');
}
