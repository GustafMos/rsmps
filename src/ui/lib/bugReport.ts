import pkg from '../../../package.json';

/** The last lines of every report: app version, browser and GPU. Nothing about the project. */
export const reportFooter = (gpu: string, userAgent: string, appVersion: string = pkg.version): string[] => [`App: RSMPS ${appVersion}`, `Browser: ${userAgent}`, `GPU: ${gpu}`];

/** The GPU's name as WebGPU reports it, or 'unknown'. */
export async function gpuDescription(): Promise<string> {
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } };
    const i = (await nav.gpu?.requestAdapter())?.info;
    return i ? [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU (no description)' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The page for a new bug report, with only the app version, the browser and the GPU filled in (nothing about the project). */
export function bugReportUrl(gpu = 'unknown', userAgent: string = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent): string {
  const body = ['## What happened', '', '', '## Steps', '1. ', '', '## Expected', '', '', '---', ...reportFooter(gpu, userAgent)].join('\n');
  return `https://github.com/GustafMos/rsmps/issues/new?body=${encodeURIComponent(body)}`;
}
