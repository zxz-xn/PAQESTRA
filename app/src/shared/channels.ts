/** IPC channel names shared by the main process and the preload bridge. */
export const CHANNELS = {
  appGetInfo: 'app:get-info',
  appQuit: 'app:quit',
  appRelaunch: 'app:relaunch',
  appOpenExternal: 'app:open-external',
  appOpenPath: 'app:open-path',

  windowCommand: 'window:command',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',

  prefsGet: 'prefs:get',
  prefsUpdate: 'prefs:update',
  prefsChanged: 'prefs:changed',

  rpcCall: 'rpc:call',
  rpcEvent: 'rpc:event',

  logsTail: 'logs:tail',
  logsClear: 'logs:clear',
  logsExport: 'logs:export',
  logsEntry: 'logs:entry',

  dialogOpenFile: 'dialog:open-file',
  dialogSaveFile: 'dialog:save-file',
  dialogSelectDirectory: 'dialog:select-directory',

  filesReadText: 'files:read-text',
  filesWriteText: 'files:write-text',

  updateCheck: 'update:check',

  diagnosticsCopy: 'diagnostics:copy',
  diagnosticsSave: 'diagnostics:save',

  shellNavigate: 'shell:navigate',
} as const;

export type ChannelName = (typeof CHANNELS)[keyof typeof CHANNELS];

/** Maximum size accepted by `files.readText` (10 MiB). */
export const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
/** Maximum size accepted by `files.writeText` (10 MiB). */
export const MAX_TEXT_WRITE_BYTES = 10 * 1024 * 1024;
/** Hard cap for a single sidecar protocol line. */
export const MAX_RPC_LINE_BYTES = 8 * 1024 * 1024;
