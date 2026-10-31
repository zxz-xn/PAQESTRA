import { describe, expect, it } from 'vitest';
import { isRpcEvent, isRpcNotification, isRpcResponse, NOTIFICATION_METHODS } from './rpc';

describe('RPC protocol guards', () => {
  it('accepts a result response', () => {
    expect(isRpcResponse({ jsonrpc: '2.0', id: 1, result: { ok: true } })).toBe(true);
  });

  it('accepts an error response with a null id', () => {
    expect(
      isRpcResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }),
    ).toBe(true);
  });

  it('rejects malformed responses', () => {
    expect(isRpcResponse({ jsonrpc: '2.0', id: 1 })).toBe(false);
    expect(isRpcResponse({ id: 1, result: 1 })).toBe(false);
    expect(isRpcResponse(null)).toBe(false);
    expect(isRpcResponse([{ jsonrpc: '2.0', id: 1, result: 1 }])).toBe(false);
  });

  it('distinguishes notifications from responses', () => {
    expect(isRpcNotification({ jsonrpc: '2.0', method: 'device.added', params: {} })).toBe(true);
    expect(isRpcNotification({ jsonrpc: '2.0', id: 2, method: 'device.added' })).toBe(false);
    expect(isRpcNotification({ jsonrpc: '2.0', method: 42 })).toBe(false);
  });

  it('recognises the event union by its type tag', () => {
    expect(isRpcEvent({ type: 'sim.progress', progress: {} })).toBe(true);
    expect(isRpcEvent({ type: 3 })).toBe(false);
  });

  it('maps every documented notification method', () => {
    expect(Object.keys(NOTIFICATION_METHODS).sort()).toEqual(
      [
        'device.added',
        'device.removed',
        'device.status',
        'error',
        'log',
        'sidecar.ready',
        'sim.progress',
        'sim.state',
        'state.dirty',
        'tunnel.status',
      ].sort(),
    );
    expect(NOTIFICATION_METHODS['sim.progress']).toBe('sim.progress');
  });
});
