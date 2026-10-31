/** Static constants shared across the renderer. */

import type { LatLng } from '@shared/types';

export const APP_NAME = 'Pacesync';
export const APP_COPYRIGHT = 'Pacesync contributors';
export const PROJECT_URL = 'https://github.com/pacesync/pacesync';
export const ISSUES_URL = `${PROJECT_URL}/issues`;
export const LICENSES_URL = `${PROJECT_URL}/blob/main/THIRD_PARTY_LICENSES.md`;
export const LICENSE_URL = 'https://www.gnu.org/licenses/gpl-3.0.html';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const OSM_SUBDOMAINS = 'abc';

/** AMap raster tiles (GCJ-02). Public tile endpoint, no key required. */
export const AMAP_TILE_URL =
  'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
export const AMAP_ATTRIBUTION = '&copy; <a href="https://www.amap.com/">AMap</a> / AutoNavi';
export const AMAP_SUBDOMAINS = '1234';

/** Tencent raster tiles (GCJ-02). Public tile endpoint, no key required. */
export const TENCENT_TILE_URL =
  'https://rt{s}.map.gtimg.com/tile?z={z}&x={x}&y={-y}&type=vector&styleid=3';
export const TENCENT_ATTRIBUTION = '&copy; <a href="https://map.qq.com/">Tencent Maps</a>';
export const TENCENT_SUBDOMAINS = '0123';

export const DEFAULT_MAP_CENTER: LatLng = { lat: 39.9042, lng: 116.4074 };
export const DEFAULT_MAP_ZOOM = 12;
export const DETAILED_MAP_ZOOM = 13;
export const MAX_MARKERS_WITH_DRAG = 400;

export const MAX_LOG_ENTRIES = 5000;
export const MAX_HISTORY_ENTRIES = 100;

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error'] as const;
export const THEME_MODES = ['light', 'dark', 'system'] as const;
export const LANGUAGES = ['en', 'zh-CN'] as const;
export const MAP_PROVIDERS = ['osm', 'amap', 'tencent', 'custom'] as const;
