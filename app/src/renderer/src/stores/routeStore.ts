/** Route editor state with undo/redo history and route favorites. */

import { create } from 'zustand';

import type { Favorite, FavoriteLocation, FavoriteRoute, LatLng, RoutePoints } from '@shared/types';
import { toAppErrorPayload } from '@shared/errors';

import { MAX_HISTORY_ENTRIES } from '@/lib/constants';
import { getPaqestraApi, hasPaqestraApi } from '@/lib/api';
import { isValidLatLng, MAX_ROUTE_NAME_LENGTH, normalizeName, roundPoint } from '@/lib/validators';

interface RouteState {
  points: RoutePoints;
  name: string;
  speedMps: number;
  selectedIndex: number | null;
  past: RoutePoints[];
  future: RoutePoints[];
  favorites: FavoriteRoute[];
  locationFavorites: FavoriteLocation[];
  favoritesLoading: boolean;
  favoritesError: string | null;
  addPoint(point: LatLng, index?: number): boolean;
  updatePoint(index: number, point: LatLng): boolean;
  removePoint(index: number): void;
  movePoint(from: number, to: number): void;
  clearPoints(): void;
  replacePoints(points: RoutePoints, name?: string, speedMps?: number): void;
  setName(name: string): void;
  setSpeed(speedMps: number): void;
  select(index: number | null): void;
  undo(): void;
  redo(): void;
  resetHistory(): void;
  loadFavorites(): Promise<void>;
  saveFavorite(name: string): Promise<FavoriteRoute>;
  saveLocationFavorite(name: string, point: LatLng): Promise<FavoriteLocation>;
  deleteFavorite(id: number): Promise<void>;
  loadFavorite(id: number): boolean;
}

function clampIndex(index: number, length: number): number | null {
  if (length === 0) return null;
  return Math.min(length - 1, Math.max(0, index));
}

export const useRouteStore = create<RouteState>()((set, get) => {
  const commit = (points: RoutePoints, selectedIndex: number | null): void => {
    set((state) => ({
      points,
      selectedIndex: clampIndex(selectedIndex ?? points.length - 1, points.length),
      past: [...state.past, state.points].slice(-MAX_HISTORY_ENTRIES),
      future: [],
    }));
  };

  return {
    points: [],
    name: '',
    speedMps: 5,
    selectedIndex: null,
    past: [],
    future: [],
    favorites: [],
    locationFavorites: [],
    favoritesLoading: false,
    favoritesError: null,

    addPoint(point, index) {
      if (!isValidLatLng(point)) return false;
      const rounded = roundPoint(point);
      const state = get();
      const insertAt =
        index === undefined
          ? state.points.length
          : Math.min(state.points.length, Math.max(0, index));
      const points = [...state.points];
      points.splice(insertAt, 0, rounded);
      commit(points, insertAt);
      return true;
    },

    updatePoint(index, point) {
      const state = get();
      if (index < 0 || index >= state.points.length || !isValidLatLng(point)) return false;
      const points = state.points.map((entry, entryIndex) =>
        entryIndex === index ? roundPoint(point) : entry,
      );
      commit(points, index);
      return true;
    },

    removePoint(index) {
      const state = get();
      if (index < 0 || index >= state.points.length) return;
      const points = state.points.filter((_, entryIndex) => entryIndex !== index);
      const selected = state.selectedIndex;
      const nextSelected =
        selected === null
          ? null
          : selected === index
            ? null
            : selected > index
              ? selected - 1
              : selected;
      set((current) => ({
        points,
        selectedIndex: clampIndex(nextSelected ?? points.length - 1, points.length),
        past: [...current.past, current.points].slice(-MAX_HISTORY_ENTRIES),
        future: [],
      }));
    },

    movePoint(from, to) {
      const state = get();
      if (from === to) return;
      if (from < 0 || from >= state.points.length || to < 0 || to >= state.points.length) return;
      const points = [...state.points];
      const [moved] = points.splice(from, 1);
      points.splice(to, 0, moved);
      commit(points, to);
    },

    clearPoints() {
      if (get().points.length === 0) return;
      commit([], null);
    },

    replacePoints(points, name, speedMps) {
      const valid = points.filter(isValidLatLng).map(roundPoint);
      commit(valid, valid.length > 0 ? 0 : null);
      set((state) => ({
        name: name !== undefined ? normalizeName(name, MAX_ROUTE_NAME_LENGTH, '') : state.name,
        speedMps: speedMps !== undefined && Number.isFinite(speedMps) ? speedMps : state.speedMps,
      }));
    },

    setName(name) {
      set({ name: normalizeName(name, MAX_ROUTE_NAME_LENGTH, '') });
    },

    setSpeed(speedMps) {
      if (!Number.isFinite(speedMps)) return;
      set({ speedMps });
    },

    select(index) {
      set({ selectedIndex: index === null ? null : clampIndex(index, get().points.length) });
    },

    undo() {
      const state = get();
      if (state.past.length === 0) return;
      const previous = state.past[state.past.length - 1];
      set({
        points: previous,
        past: state.past.slice(0, -1),
        future: [state.points, ...state.future].slice(0, MAX_HISTORY_ENTRIES),
        selectedIndex: clampIndex(state.selectedIndex ?? previous.length - 1, previous.length),
      });
    },

    redo() {
      const state = get();
      if (state.future.length === 0) return;
      const next = state.future[0];
      set({
        points: next,
        past: [...state.past, state.points].slice(-MAX_HISTORY_ENTRIES),
        future: state.future.slice(1),
        selectedIndex: clampIndex(state.selectedIndex ?? next.length - 1, next.length),
      });
    },

    resetHistory() {
      set({ past: [], future: [] });
    },

    async loadFavorites() {
      if (!hasPaqestraApi()) return;
      set({ favoritesLoading: true, favoritesError: null });
      try {
        const result = await getPaqestraApi().rpc('favorites.list');
        const favorites = result.items.filter(
          (item): item is FavoriteRoute => item.kind === 'route',
        );
        const locationFavorites = result.items.filter(
          (item): item is FavoriteLocation => item.kind === 'location',
        );
        set({ favorites, locationFavorites });
      } catch (error) {
        set({ favoritesError: toAppErrorPayload(error).message });
        throw error;
      } finally {
        set({ favoritesLoading: false });
      }
    },

    async saveFavorite(name) {
      if (!hasPaqestraApi()) throw new Error('Desktop bridge unavailable');
      const state = get();
      const favorite = (await getPaqestraApi().rpc('favorites.save', {
        kind: 'route',
        name: normalizeName(name, MAX_ROUTE_NAME_LENGTH, 'Route'),
        points: state.points,
        speedMps: state.speedMps,
      })) as Favorite;
      if (favorite.kind !== 'route') throw new Error('Unexpected favorite kind');
      set((current) => {
        const exists = current.favorites.some((item) => item.id === favorite.id);
        return {
          favorites: exists
            ? current.favorites.map((item) => (item.id === favorite.id ? favorite : item))
            : [...current.favorites, favorite],
        };
      });
      return favorite;
    },

    async deleteFavorite(id) {
      if (!hasPaqestraApi()) throw new Error('Desktop bridge unavailable');
      await getPaqestraApi().rpc('favorites.delete', { id });
      set((state) => ({
        favorites: state.favorites.filter((item) => item.id !== id),
        locationFavorites: state.locationFavorites.filter((item) => item.id !== id),
      }));
    },

    async saveLocationFavorite(name, point) {
      if (!hasPaqestraApi()) throw new Error('Desktop bridge unavailable');
      const favorite = (await getPaqestraApi().rpc('favorites.save', {
        kind: 'location',
        name: normalizeName(name, MAX_ROUTE_NAME_LENGTH, 'Location'),
        lat: point.lat,
        lng: point.lng,
      })) as Favorite;
      if (favorite.kind !== 'location') throw new Error('Unexpected favorite kind');
      set((current) => {
        const exists = current.locationFavorites.some((item) => item.id === favorite.id);
        return {
          locationFavorites: exists
            ? current.locationFavorites.map((item) => (item.id === favorite.id ? favorite : item))
            : [...current.locationFavorites, favorite],
        };
      });
      return favorite;
    },

    loadFavorite(id) {
      const favorite = get().favorites.find((item) => item.id === id);
      if (!favorite) return false;
      get().replacePoints(favorite.points, favorite.name, favorite.speedMps);
      return true;
    },
  };
});
