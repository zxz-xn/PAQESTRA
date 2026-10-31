import { net } from 'electron';
import { AppError } from '@shared/errors';
import type { UpdateCheckResult } from '@shared/types';

const RELEASES_URL = 'https://api.github.com/repos/pacesync/pacesync/releases/latest';
const RELEASE_PAGE = 'https://github.com/pacesync/pacesync/releases/latest';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(raw.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

/** Returns >0 when `a` is newer than `b`. */
function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease < b.prerelease ? -1 : 1;
}

interface GitHubRelease {
  tag_name?: unknown;
  html_url?: unknown;
  name?: unknown;
}

/**
 * Checks the public GitHub Releases API only. It never downloads or executes
 * an update: the user is shown a link and opens it explicitly.
 */
export class UpdateService {
  private cached: { result: UpdateCheckResult; at: number } | null = null;

  constructor(
    private readonly currentVersion: string,
    private readonly log: {
      info(scope: string, message: string): void;
      warn(scope: string, message: string): void;
      error(scope: string, message: string): void;
    },
  ) {}

  async check(force = false): Promise<UpdateCheckResult> {
    if (!force && this.cached && Date.now() - this.cached.at < CACHE_TTL_MS) {
      return this.cached.result;
    }
    const checkedAt = new Date().toISOString();
    let response: Response;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      response = await net.fetch(RELEASES_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Pacesync/${this.currentVersion}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch (error) {
      this.log.warn('update', `update check request failed: ${String(error)}`);
      const result: UpdateCheckResult = {
        status: 'error',
        currentVersion: this.currentVersion,
        latestVersion: null,
        releaseUrl: null,
        checkedAt,
        message:
          'Could not reach github.com to check for updates. Pacesync works offline; retry later or visit the release page manually.',
      };
      this.cached = { result, at: Date.now() };
      return result;
    }

    if (response.status === 404) {
      const result: UpdateCheckResult = {
        status: 'up-to-date',
        currentVersion: this.currentVersion,
        latestVersion: null,
        releaseUrl: RELEASE_PAGE,
        checkedAt,
        message: 'No published release was found on GitHub yet.',
      };
      this.cached = { result, at: Date.now() };
      return result;
    }
    if (!response.ok) {
      throw new AppError({
        code: 'E_UPDATE_CHECK_FAILED',
        message: `GitHub returned HTTP ${response.status} while checking for updates.`,
        hint: 'Retry later, or open the GitHub releases page from the About page.',
        detail: `GET ${RELEASES_URL}`,
        retriable: true,
      });
    }

    const payload = (await response.json()) as GitHubRelease;
    const tag = typeof payload.tag_name === 'string' ? payload.tag_name : '';
    const releaseUrl = typeof payload.html_url === 'string' ? payload.html_url : RELEASE_PAGE;
    const latest = parseVersion(tag);
    const current = parseVersion(this.currentVersion);
    if (!latest || !current) {
      throw new AppError({
        code: 'E_UPDATE_CHECK_FAILED',
        message: 'The GitHub release metadata could not be parsed.',
        hint: 'Open the GitHub releases page from the About page to check manually.',
        detail: `tag=${tag}`,
        retriable: true,
      });
    }
    const newer = compareVersions(latest, current) > 0;
    const result: UpdateCheckResult = {
      status: newer ? 'update-available' : 'up-to-date',
      currentVersion: this.currentVersion,
      latestVersion: tag.replace(/^v/, ''),
      releaseUrl,
      checkedAt,
      message: newer
        ? `Pacesync ${tag.replace(/^v/, '')} is available. Open the release page to download it.`
        : 'You are running the latest published Pacesync version.',
    };
    this.log.info(
      'update',
      `update check: current=${this.currentVersion} latest=${tag || 'none'} status=${result.status}`,
    );
    this.cached = { result, at: Date.now() };
    return result;
  }
}
