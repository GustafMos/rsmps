import { setLightDevice } from '../engine/lib/device-class';
import type { Io } from '../io/api';
import { installDeviceDefaults } from './settings/apply';
import { appSettingsStore } from './settings/prefs';
import { viewportStore } from './responsive/viewport';
import { lightBrowser } from './responsive/deviceDefaults';
import { installPluginRuntime } from './plugins/runtime';

/**
 * The only place the UI reaches for the io implementation. Throws a readable error when
 * WebGPU is unavailable (createIo does that).
 */
export async function bootIo(): Promise<Io> {
  const { setGpuPowerPreference } = await import('../engine/gpu/gpu');
  setGpuPowerPreference(appSettingsStore.get().gpuPower === 'low' ? 'low-power' : 'high-performance'); // read once, here: "Takes effect after restart"
  setLightDevice(lightBrowser()); // before anything is drawn: what nodes' Automatic settings pick
  const mod = await import('../io');
  const io = await mod.createIo();
  installPluginRuntime(io); // React, the small component kit and the editor for plugin packs (before restore: packs register then)
  await io.plugins.restore().catch((e: unknown) => console.warn('Plugin restore failed', e));
  installDeviceDefaults(io);
  // Raytraced pictures are made on a computer: a phone (phone layout and a finger) shows the normal picture
  io.library.raytraceAllowed = () => {
    const v = viewportStore.snapshot();
    return !(v.cls === 'phone' && v.coarse);
  };
  await io.library.restore().catch((e: unknown) => console.warn('Library restore failed', e));
  return io;
}
