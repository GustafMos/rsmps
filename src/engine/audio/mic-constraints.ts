/**
 * What to ask the browser for when opening a microphone. Pure, so it can be tested without a browser.
 *
 * Phones are fussy: Android Chrome lists the system default as the id "default" (or "communications") and an `exact` request
 * for it can fail or give a dead track, and a very strict request can be refused with "OverconstrainedError". So the attempts
 * go from the most specific to the plainest: the chosen microphone, then the system default with our settings, then whatever
 * microphone the browser gives for a plain `audio: true`.
 */
export interface MicSettings {
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
}

/** Ids that mean "whatever the system uses": never asked for as an exact device. */
export function isSystemDefaultId(id: string): boolean {
  return id === '' || id === 'default' || id === 'communications';
}

export type MicAttempt = { label: 'chosen' | 'default' | 'plain'; audio: MediaTrackConstraints | true };

/** The attempts to make, in order, for a microphone chosen as `device` ('' = the system default). */
export function micAttempts(device: string, s: MicSettings): MicAttempt[] {
  const base: MediaTrackConstraints = { echoCancellation: s.echoCancellation, noiseSuppression: s.noiseSuppression, autoGainControl: s.autoGainControl };
  const out: MicAttempt[] = [];
  if (!isSystemDefaultId(device)) out.push({ label: 'chosen', audio: { ...base, deviceId: { exact: device } } });
  out.push({ label: 'default', audio: base });
  out.push({ label: 'plain', audio: true });
  return out;
}

/** True for a refusal that retrying with other constraints cannot fix (the user or the system said no). */
export function isPermissionRefusal(errName: string): boolean {
  return errName === 'NotAllowedError' || errName === 'SecurityError' || errName === 'PermissionDeniedError';
}

export type MicState = 'off' | 'opening' | 'ready' | 'blocked' | 'unavailable';

/** The aggregate state shown to the user, from what each microphone node reports. 'blocked' wins over 'unavailable' over 'opening'. */
export function worstMicState(states: readonly MicState[]): MicState {
  for (const s of ['blocked', 'unavailable', 'opening'] as const) if (states.includes(s)) return s;
  return states.length ? 'ready' : 'off';
}
