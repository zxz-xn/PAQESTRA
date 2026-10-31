import { describe, expect, it } from 'vitest';
import { AppError, isAppErrorPayload, redactText, redactUdid, toAppErrorPayload } from './errors';

describe('AppError', () => {
  it('keeps the payload fields', () => {
    const error = new AppError({
      code: 'E_DEVICE_NOT_TRUSTED',
      message: 'Device is not trusted',
      hint: 'Unlock and tap Trust',
      detail: 'pairing pending',
      retriable: true,
    });
    expect(error.message).toBe('Device is not trusted');
    expect(error.hint).toBe('Unlock and tap Trust');
    expect(error.retriable).toBe(true);
    expect(error.toPayload()).toEqual({
      code: 'E_DEVICE_NOT_TRUSTED',
      message: 'Device is not trusted',
      hint: 'Unlock and tap Trust',
      detail: 'pairing pending',
      retriable: true,
    });
  });

  it('detects payload-shaped values', () => {
    expect(isAppErrorPayload({ code: 'E_TIMEOUT', message: 'Timed out', hint: 'Retry' })).toBe(
      true,
    );
    expect(isAppErrorPayload({ code: 'NOT_A_CODE', message: 'x', hint: 'y' })).toBe(false);
    expect(isAppErrorPayload(null)).toBe(false);
    expect(isAppErrorPayload('E_TIMEOUT')).toBe(false);
  });

  it('normalises unknown errors without leaking stack traces', () => {
    const payload = toAppErrorPayload(new Error('boom'));
    expect(payload.code).toBe('E_INTERNAL');
    expect(payload.message).toBe('boom');
    expect(payload.hint).toMatch(/log/i);
  });

  it('passes through an existing payload', () => {
    const payload = {
      code: 'E_IO' as const,
      message: 'Cannot read file',
      hint: 'Pick another file',
    };
    expect(toAppErrorPayload(payload)).toBe(payload);
  });
});

describe('redaction', () => {
  it('keeps only the last four UDID characters', () => {
    expect(redactUdid('00008110-001A2C3E0E91801E')).toBe('***801E');
    expect(redactUdid('')).toBe('unknown');
  });

  it('redacts classic and modern UDIDs in free text', () => {
    const classic = 'device 00112233445566778899aabbccddeeff00112233 connected';
    expect(redactText(classic)).toBe('device ***2233 connected');

    const modern = 'pair 00008110-001A2C3E0E91801E ready';
    expect(redactText(modern)).toBe('pair ***801E ready');
  });

  it('leaves ordinary text untouched', () => {
    expect(redactText('iOS 17.4.1 on iPhone 15 Pro')).toBe('iOS 17.4.1 on iPhone 15 Pro');
  });
});
