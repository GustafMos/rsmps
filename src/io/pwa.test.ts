import { describe, expect, it } from 'vitest';
import { shouldRegisterWorker } from './pwa';

const base = { prod: true, protocol: 'https:', hasWorkerApi: true, desktop: false };
describe('shouldRegisterWorker', () => {
  it('registers in a production web build', () => {
    expect(shouldRegisterWorker(base)).toBe(true);
    expect(shouldRegisterWorker({ ...base, protocol: 'http:' })).toBe(true);
  });
  it('never in dev, the desktop app, file:, or without the API', () => {
    expect(shouldRegisterWorker({ ...base, prod: false })).toBe(false);
    expect(shouldRegisterWorker({ ...base, desktop: true, protocol: 'app:' })).toBe(false);
    expect(shouldRegisterWorker({ ...base, protocol: 'file:' })).toBe(false);
    expect(shouldRegisterWorker({ ...base, hasWorkerApi: false })).toBe(false);
  });
});
