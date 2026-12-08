import type { MicState } from '../../engine/audio/mic-constraints';

/**
 * The status line of a Microphone node. The node's own summary ("+16 dB · heard") only describes its settings, so it says
 * nothing about whether any sound is really coming in: until the microphone is open, say what is missing instead.
 */
export function micStatusLine(summary: string, audioRunning: boolean, micState: MicState): string {
  if (!audioRunning) return 'Not listening yet: tap Enable audio';
  switch (micState) {
    case 'blocked':
      return 'Microphone blocked: allow it in the browser\'s site settings, then tap Enable audio';
    case 'unavailable':
      return 'No microphone could be opened';
    case 'opening':
      return 'Waiting for the microphone: tap Allow if asked';
    case 'off':
      return 'Not listening yet: tap Enable audio';
    default:
      return summary ? `Listening · ${summary}` : 'Listening';
  }
}
