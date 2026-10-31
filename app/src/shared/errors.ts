/**
 * Error model shared by the Electron main process, the renderer and the
 * Python sidecar. Every user-visible failure carries a stable machine code, a
 * human message, and an actionable hint (what happened / why / what to do).
 */

export const APP_ERROR_CODES = [
  'E_SERVICE_UNAVAILABLE',
  'E_DEVICE_NOT_FOUND',
  'E_DEVICE_NOT_TRUSTED',
  'E_DEVELOPER_MODE_DISABLED',
  'E_DDI_UNAVAILABLE',
  'E_DDI_MOUNT_FAILED',
  'E_TUNNEL_FAILED',
  'E_TUNNEL_NOT_SUPPORTED',
  'E_IOS_UNSUPPORTED',
  'E_LOCATION_SERVICE_UNAVAILABLE',
  'E_SIM_ALREADY_RUNNING',
  'E_SIM_NOT_RUNNING',
  'E_INVALID_ROUTE',
  'E_INVALID_PARAMS',
  'E_DEVICE_DISCONNECTED',
  'E_IO',
  'E_DB',
  'E_TIMEOUT',
  'E_CANCELLED',
  'E_SIDECAR_UNAVAILABLE',
  'E_SIDECAR_CRASHED',
  'E_UPDATE_CHECK_FAILED',
  'E_INTERNAL',
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

/** Wire representation of an application error. */
export interface AppErrorPayload {
  code: AppErrorCode;
  message: string;
  hint: string;
  detail?: string;
  retriable?: boolean;
}

export const RPC_ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  /** All application-level failures use this code and put details in data. */
  APP_ERROR: -32000,
} as const;

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly hint: string;
  readonly detail?: string;
  readonly retriable: boolean;

  constructor(payload: AppErrorPayload) {
    super(payload.message);
    this.name = 'AppError';
    this.code = payload.code;
    this.hint = payload.hint;
    this.detail = payload.detail;
    this.retriable = payload.retriable ?? false;
  }

  toPayload(): AppErrorPayload {
    return {
      code: this.code,
      message: this.message,
      hint: this.hint,
      ...(this.detail ? { detail: this.detail } : {}),
      ...(this.retriable ? { retriable: true } : {}),
    };
  }
}

export function isAppErrorPayload(value: unknown): value is AppErrorPayload {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    (APP_ERROR_CODES as readonly string[]).includes(candidate.code) &&
    typeof candidate.message === 'string' &&
    typeof candidate.hint === 'string'
  );
}

export function toAppErrorPayload(error: unknown): AppErrorPayload {
  if (error instanceof AppError) return error.toPayload();
  if (isAppErrorPayload(error)) return error;
  if (error instanceof Error) {
    return {
      code: 'E_INTERNAL',
      message: error.message || 'Unexpected error',
      hint: 'Retry the operation. If it keeps failing, open the Logs page and export the log bundle for support.',
    };
  }
  return {
    code: 'E_INTERNAL',
    message: 'Unexpected error',
    hint: 'Retry the operation. If it keeps failing, open the Logs page and export the log bundle for support.',
  };
}

/**
 * Redacts identifiers that must not leave the device-local context in logs,
 * diagnostics reports and copied text. UDIDs keep only their last 4 characters.
 */
export function redactUdid(udid: string): string {
  if (!udid) return 'unknown';
  const visible = udid.slice(-4);
  return `***${visible}`;
}

export function redactText(text: string): string {
  // 40 hex chars (classic UDID) or 24-25 chars with a dash (newer identifiers).
  return text
    .replace(/\b[0-9a-fA-F]{40}\b/g, (m) => redactUdid(m))
    .replace(/\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}\b/g, (m) => redactUdid(m));
}
