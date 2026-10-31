/**
 * Leaflet map rendered through the imperative Leaflet API (no React wrapper
 * dependency). Supports OSM / AMap / Tencent / custom tiles, marker editing and
 * live-position display.
 */

import L, { type LeafletMouseEvent } from 'leaflet';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';

import type { LatLng, MapProvider } from '@shared/types';

import { fromProviderPoint, toProviderPoint } from '@/lib/coords';
import {
  AMAP_ATTRIBUTION,
  AMAP_SUBDOMAINS,
  AMAP_TILE_URL,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  MAX_MARKERS_WITH_DRAG,
  OSM_ATTRIBUTION,
  OSM_SUBDOMAINS,
  OSM_TILE_URL,
  TENCENT_ATTRIBUTION,
  TENCENT_SUBDOMAINS,
  TENCENT_TILE_URL,
} from '@/lib/constants';

interface TileConfig {
  url: string;
  attribution: string;
  subdomains?: string;
}

export function resolveMapProvider(provider: MapProvider, customTileUrl?: string): MapProvider {
  if (provider === 'custom' && !customTileUrl?.trim()) return 'osm';
  return provider;
}

function tileConfigFor(
  provider: MapProvider,
  customTileUrl: string | undefined,
  apiKey: string | undefined,
): TileConfig {
  switch (provider) {
    case 'amap':
      return { url: AMAP_TILE_URL, attribution: AMAP_ATTRIBUTION, subdomains: AMAP_SUBDOMAINS };
    case 'tencent':
      return {
        url: TENCENT_TILE_URL,
        attribution: TENCENT_ATTRIBUTION,
        subdomains: TENCENT_SUBDOMAINS,
      };
    case 'custom': {
      const url = (customTileUrl ?? '').replace(/\{key\}/g, encodeURIComponent(apiKey ?? ''));
      return { url, attribution: '&copy; Custom tile provider', subdomains: 'abc' };
    }
    default:
      return { url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION, subdomains: OSM_SUBDOMAINS };
  }
}

function markerIcon(selected: boolean, current: boolean): L.DivIcon {
  const classes = ['ps-map-marker'];
  if (selected) classes.push('ps-map-marker--selected');
  if (current) classes.push('ps-map-marker--current');
  return L.divIcon({
    className: 'ps-map-marker-icon',
    html: `<span class="${classes.join(' ')}"><span class="ps-map-marker__dot"></span></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 22],
  });
}

export interface MapViewProps {
  points: LatLng[];
  provider: MapProvider;
  customTileUrl?: string;
  apiKey?: string;
  onMapClick?: (point: LatLng) => void;
  onMarkerDrag?: (index: number, point: LatLng) => void;
  onMarkerClick?: (index: number) => void;
  selectedIndex?: number | null;
  showPolyline?: boolean;
  livePosition?: LatLng | null;
  fitToken?: number;
  interactive?: boolean;
  className?: string;
  children?: ReactNode;
  ariaLabel?: string;
}

interface MapCallbacks {
  onMapClick?: (point: LatLng) => void;
  onMarkerDrag?: (index: number, point: LatLng) => void;
  onMarkerClick?: (index: number) => void;
}

export function MapView({
  points,
  provider,
  customTileUrl,
  apiKey,
  onMapClick,
  onMarkerDrag,
  onMarkerClick,
  selectedIndex = null,
  showPolyline = true,
  livePosition = null,
  fitToken,
  interactive = true,
  className,
  children,
  ariaLabel = 'Map',
}: MapViewProps): JSX.Element {
  const effectiveProvider = resolveMapProvider(provider, customTileUrl);
  const tileConfig = useMemo(
    () => tileConfigFor(effectiveProvider, customTileUrl, apiKey),
    [effectiveProvider, customTileUrl, apiKey],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const liveMarkerRef = useRef<L.Marker | null>(null);
  const markersDraggableRef = useRef(false);
  const pointsRef = useRef(points);
  const providerRef = useRef(provider);
  const interactiveRef = useRef(interactive);
  const callbacksRef = useRef<MapCallbacks>({ onMapClick, onMarkerDrag, onMarkerClick });

  const draggableMarkers =
    interactive && onMarkerDrag !== undefined && points.length <= MAX_MARKERS_WITH_DRAG;

  // Keep the latest props available to Leaflet event handlers without
  // recreating the map.
  useEffect(() => {
    callbacksRef.current = { onMapClick, onMarkerDrag, onMarkerClick };
  }, [onMapClick, onMarkerDrag, onMarkerClick]);

  useEffect(() => {
    pointsRef.current = points;
  }, [points]);

  useEffect(() => {
    providerRef.current = provider;
  }, [provider]);

  useEffect(() => {
    interactiveRef.current = interactive;
  }, [interactive]);

  // Create the map exactly once per mount.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initialCenter = toProviderPoint(DEFAULT_MAP_CENTER, providerRef.current);
    const map = L.map(container, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: DEFAULT_MAP_ZOOM,
      minZoom: 2,
      maxZoom: 19,
      zoomControl: true,
      attributionControl: true,
    });
    mapRef.current = map;

    const handleClick = (event: LeafletMouseEvent): void => {
      if (!interactiveRef.current) return;
      callbacksRef.current.onMapClick?.(
        fromProviderPoint({ lat: event.latlng.lat, lng: event.latlng.lng }, providerRef.current),
      );
    };
    map.on('click', handleClick);
    map.invalidateSize();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      map.off('click', handleClick);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      polylineRef.current = null;
      markersRef.current = [];
      liveMarkerRef.current = null;
    };
  }, []);

  // Tile layer follows the selected provider.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    const layer = L.tileLayer(tileConfig.url, {
      attribution: tileConfig.attribution,
      subdomains: tileConfig.subdomains,
      maxZoom: 19,
      detectRetina: false,
    });
    layer.addTo(map);
    tileLayerRef.current = layer;
    return () => {
      if (tileLayerRef.current === layer) {
        map.removeLayer(layer);
        tileLayerRef.current = null;
      }
    };
  }, [tileConfig]);

  // Route polyline and editable markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const converted = points.map((point) => toProviderPoint(point, effectiveProvider));

    if (polylineRef.current) {
      map.removeLayer(polylineRef.current);
      polylineRef.current = null;
    }
    if (showPolyline && converted.length > 1) {
      const polyline = L.polyline(
        converted.map((point) => [point.lat, point.lng] as [number, number]),
        {
          color: '#4F46E5',
          weight: 4,
          opacity: 0.9,
          lineJoin: 'round',
          lineCap: 'round',
        },
      );
      polyline.addTo(map);
      polylineRef.current = polyline;
    }

    if (markersDraggableRef.current !== draggableMarkers) {
      for (const marker of markersRef.current) map.removeLayer(marker);
      markersRef.current = [];
      markersDraggableRef.current = draggableMarkers;
    }

    const markers = markersRef.current;
    while (markers.length > points.length) {
      const removed = markers.pop();
      if (removed) map.removeLayer(removed);
    }

    converted.forEach((point, index) => {
      let marker = markers[index];
      if (!marker) {
        const created = L.marker([point.lat, point.lng], {
          icon: markerIcon(false, false),
          draggable: draggableMarkers,
          autoPan: false,
        });
        created.on('dragend', () => {
          const markerIndex = markersRef.current.indexOf(created);
          if (markerIndex < 0) return;
          const position = created.getLatLng();
          callbacksRef.current.onMarkerDrag?.(
            markerIndex,
            fromProviderPoint({ lat: position.lat, lng: position.lng }, providerRef.current),
          );
        });
        created.on('click', () => {
          const markerIndex = markersRef.current.indexOf(created);
          if (markerIndex < 0) return;
          callbacksRef.current.onMarkerClick?.(markerIndex);
        });
        created.addTo(map);
        markers[index] = created;
        marker = created;
      } else {
        marker.setLatLng([point.lat, point.lng]);
      }
      marker.setIcon(markerIcon(selectedIndex === index, false));
      marker.setZIndexOffset(selectedIndex === index ? 500 : 0);
    });
  }, [points, selectedIndex, effectiveProvider, showPolyline, draggableMarkers]);

  // Live simulated position marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!livePosition) {
      if (liveMarkerRef.current) {
        map.removeLayer(liveMarkerRef.current);
        liveMarkerRef.current = null;
      }
      return;
    }
    const position = toProviderPoint(livePosition, effectiveProvider);
    if (!liveMarkerRef.current) {
      const marker = L.marker([position.lat, position.lng], {
        icon: markerIcon(false, true),
        interactive: false,
        zIndexOffset: 1000,
      });
      marker.addTo(map);
      liveMarkerRef.current = marker;
    } else {
      liveMarkerRef.current.setLatLng([position.lat, position.lng]);
      liveMarkerRef.current.setIcon(markerIcon(false, true));
    }
  }, [livePosition, effectiveProvider]);

  // Fit the viewport when the caller bumps the token (route import, selection).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitToken === undefined) return;
    const current = pointsRef.current.map((point) => toProviderPoint(point, providerRef.current));
    if (current.length === 0) return;
    if (current.length === 1) {
      map.setView([current[0].lat, current[0].lng], 15);
      return;
    }
    const bounds = L.latLngBounds(
      current.map((point) => [point.lat, point.lng] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
  }, [fitToken]);

  return (
    <div
      className={`ps-map${className ? ` ${className}` : ''}`}
      role="application"
      aria-label={ariaLabel}
    >
      <div ref={containerRef} className="ps-map__canvas" />
      {children ? <div className="ps-map__overlays">{children}</div> : null}
      <div className="ps-map__provider" aria-hidden="true">
        {effectiveProvider === 'custom' ? 'Custom tiles' : effectiveProvider.toUpperCase()}
        {effectiveProvider === 'amap' || effectiveProvider === 'tencent' ? ' · GCJ-02' : ' · WGS84'}
      </div>
    </div>
  );
}
