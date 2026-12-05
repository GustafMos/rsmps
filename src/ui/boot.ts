import type { Io } from '../io/api';
import { installDeviceDefaults } from './settings/apply';
import { appSettingsStore } from './settings/prefs';

/**
 * The only place the UI reaches for the io implementation. Throws a readable error when
 * WebGPU is unavailable (createIo does that).
 */
export async function bootIo(): Promise<Io> {
  const { setGpuPowerPreference } = await import('../engine/gpu/gpu');
  setGpuPowerPreference(appSettingsStore.get().gpuPower === 'low' ? 'low-power' : 'high-performance'); // read once, here: "Takes effect after restart"
  const mod = await import('../io');
  const io = await mod.createIo();
  await io.plugins.restore().catch((e: unknown) => console.warn('Plugin restore failed', e));
  installDeviceDefaults(io);
  await io.library.restore().catch((e: unknown) => console.warn('Library restore failed', e));
  return io;
}
