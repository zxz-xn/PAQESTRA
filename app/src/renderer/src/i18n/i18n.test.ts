import { describe, expect, it } from 'vitest';

import en from './en.json';
import zhCN from './zh-CN.json';
import i18n, { changeLanguage, initI18n } from './index';

function flattenKeys(
  value: unknown,
  prefix = '',
  target: Map<string, string> = new Map(),
): Map<string, string> {
  if (typeof value === 'string') {
    target.set(prefix, value);
    return target;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flattenKeys(child, prefix ? `${prefix}.${key}` : key, target);
    }
  }
  return target;
}

function placeholders(value: string): string[] {
  return Array.from(value.matchAll(/\{\{(\w+)\}\}/g), (match) => match[1]).sort();
}

const enKeys = flattenKeys(en);
const zhKeys = flattenKeys(zhCN);

describe('translation resources', () => {
  it('defines the same key set in English and Simplified Chinese', () => {
    const onlyEnglish = [...enKeys.keys()].filter((key) => !zhKeys.has(key));
    const onlyChinese = [...zhKeys.keys()].filter((key) => !enKeys.has(key));
    expect(onlyEnglish).toEqual([]);
    expect(onlyChinese).toEqual([]);
  });

  it('contains no empty translations', () => {
    const emptyEnglish = [...enKeys.entries()].filter(([, value]) => value.trim() === '');
    const emptyChinese = [...zhKeys.entries()].filter(([, value]) => value.trim() === '');
    expect(emptyEnglish).toEqual([]);
    expect(emptyChinese).toEqual([]);
  });

  it('keeps interpolation placeholders in sync', () => {
    for (const [key, english] of enKeys) {
      expect(placeholders(zhKeys.get(key) ?? ''), `placeholders for ${key}`).toEqual(
        placeholders(english),
      );
    }
  });

  it('covers every required navigation destination', () => {
    for (const key of ['devices', 'map', 'routes', 'simulator', 'logs', 'settings', 'about']) {
      expect(enKeys.has(`nav.${key}`)).toBe(true);
      expect(zhKeys.has(`nav.${key}`)).toBe(true);
    }
  });

  it('covers the disclaimer, diagnostics and error surfaces', () => {
    const requiredPrefixes = ['disclaimer.', 'diagnostics.items.', 'errors.', 'settings.'];
    for (const prefix of requiredPrefixes) {
      expect([...enKeys.keys()].some((key) => key.startsWith(prefix))).toBe(true);
    }
  });

  it('initializes i18next synchronously with bundled resources', async () => {
    initI18n('en');
    expect(String(i18n.t('nav.devices'))).toBe('Devices');
    await changeLanguage('zh-CN');
    expect(String(i18n.t('nav.devices'))).toBe('设备');
    await changeLanguage('en');
    expect(String(i18n.t('nav.devices'))).toBe('Devices');
  });
});
