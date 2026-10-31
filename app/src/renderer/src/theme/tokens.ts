/** Ant Design theme tokens shared by the light and dark variants. */

import { theme as antdTheme, type ThemeConfig } from 'antd';

import type { ThemeMode } from '@shared/types';

export const BRAND_COLORS = {
  primary: '#4F46E5',
  primaryHover: '#6366F1',
  primaryActive: '#4338CA',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
} as const;

export const FONT_FAMILY =
  "system-ui, 'Segoe UI', 'Microsoft YaHei UI', 'Microsoft YaHei', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const MONO_FONT_FAMILY =
  "'Cascadia Mono', 'Cascadia Code', Consolas, 'SFMono-Regular', Menlo, monospace";

export const BORDER_RADIUS = 12;
export const CARD_RADIUS = 12;
export const CONTENT_GAP = 16;
export const SIDEBAR_WIDTH = 240;
export const TITLEBAR_HEIGHT = 48;
export const MAX_CONTENT_WIDTH = 1680;

export type EffectiveTheme = 'light' | 'dark';

/** Resolves the persisted preference plus the OS setting into a concrete theme. */
export function resolveEffectiveTheme(mode: ThemeMode, prefersDark: boolean): EffectiveTheme {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

const LIGHT_TOKENS = {
  colorPrimary: BRAND_COLORS.primary,
  colorSuccess: BRAND_COLORS.success,
  colorWarning: BRAND_COLORS.warning,
  colorError: BRAND_COLORS.error,
  colorInfo: BRAND_COLORS.info,
  colorBgLayout: '#F4F5FA',
  colorBgContainer: '#FFFFFF',
  colorBgElevated: '#FFFFFF',
  colorBorder: '#DDE0EA',
  colorBorderSecondary: '#E7E9F1',
  colorText: '#1F2333',
  colorTextSecondary: '#5B6172',
  colorTextTertiary: '#7A8094',
} as const;

const DARK_TOKENS = {
  colorPrimary: BRAND_COLORS.primary,
  colorSuccess: BRAND_COLORS.success,
  colorWarning: BRAND_COLORS.warning,
  colorError: BRAND_COLORS.error,
  colorInfo: BRAND_COLORS.info,
  colorBgLayout: '#0F1117',
  colorBgContainer: '#171A23',
  colorBgElevated: '#1E222D',
  colorBorder: '#2E3444',
  colorBorderSecondary: '#262B38',
  colorText: '#E8EAF2',
  colorTextSecondary: '#A3A9BA',
  colorTextTertiary: '#7F8698',
} as const;

/** Builds the Ant Design theme configuration for the given concrete theme. */
export function buildThemeConfig(effective: EffectiveTheme): ThemeConfig {
  const isDark = effective === 'dark';
  return {
    algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      ...(isDark ? DARK_TOKENS : LIGHT_TOKENS),
      borderRadius: BORDER_RADIUS,
      borderRadiusLG: BORDER_RADIUS,
      borderRadiusSM: 8,
      borderRadiusXS: 6,
      fontFamily: FONT_FAMILY,
      fontFamilyCode: MONO_FONT_FAMILY,
      fontSize: 14,
      controlHeight: 34,
      wireframe: false,
      motionDurationMid: '0.18s',
      motionDurationSlow: '0.28s',
    },
    components: {
      Layout: {
        headerBg: 'transparent',
        bodyBg: 'transparent',
        siderBg: 'transparent',
        footerBg: 'transparent',
      },
      Card: {
        headerBg: 'transparent',
        paddingLG: 18,
        borderRadiusLG: CARD_RADIUS,
      },
      Button: {
        borderRadius: 10,
        fontWeight: 500,
      },
      Input: { borderRadius: 10 },
      InputNumber: { borderRadius: 10 },
      Select: { borderRadius: 10 },
      Modal: { borderRadiusLG: 16 },
      Drawer: { borderRadiusLG: 16 },
      Segmented: { borderRadius: 10 },
      Slider: { railBg: isDark ? '#2A3040' : '#E4E7F0' },
      Tooltip: { borderRadius: 8 },
      Notification: { borderRadiusLG: 14 },
      Message: { borderRadiusLG: 12 },
      Switch: { colorPrimary: BRAND_COLORS.primary },
      Progress: { defaultColor: BRAND_COLORS.primary },
      Tag: { borderRadiusSM: 6 },
      Table: { borderRadiusLG: CARD_RADIUS },
      Tabs: { horizontalMargin: '0 0 12px 0' },
    },
  };
}
