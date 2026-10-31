/** Guarded access to the preload bridge. */

import { AppError } from '@shared/errors';
import type { PacesyncApi } from '@shared/ipc';

export function hasPacesyncApi(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.pacesync === 'object' && window.pacesync !== null
  );
}

/**
 * Returns the bridge API or throws a typed application error. Components and
 * stores use this so a missing preload script produces an actionable message
 * instead of a `undefined is not a function` crash.
 */
export function getPacesyncApi(): PacesyncApi {
  if (!hasPacesyncApi()) {
    throw new AppError({
      code: 'E_INTERNAL',
      message: 'Pacesync desktop bridge is unavailable.',
      hint: 'Restart Pacesync. If this is a development build, make sure the preload script is loaded.',
    });
  }
  return window.pacesync;
}
