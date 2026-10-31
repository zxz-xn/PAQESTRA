/** Guarded access to the preload bridge. */

import { AppError } from '@shared/errors';
import type { PaqestraApi } from '@shared/ipc';

export function hasPaqestraApi(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.paqestra === 'object' && window.paqestra !== null
  );
}

/**
 * Returns the bridge API or throws a typed application error. Components and
 * stores use this so a missing preload script produces an actionable message
 * instead of a `undefined is not a function` crash.
 */
export function getPaqestraApi(): PaqestraApi {
  if (!hasPaqestraApi()) {
    throw new AppError({
      code: 'E_INTERNAL',
      message: 'PAQESTRA desktop bridge is unavailable.',
      hint: 'Restart PAQESTRA. If this is a development build, make sure the preload script is loaded.',
    });
  }
  return window.paqestra;
}
