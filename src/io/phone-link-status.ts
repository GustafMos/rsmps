/**
 * What a Phone Link node says about itself, in plain words: what is arriving from the phone right now. Pure (the UI polls the facts).
 */
import type { PhoneMedia } from '../phone/link-modes';
import type { PhoneState } from './api';

export interface PhoneLinkFacts {
  /** The node reads this device's own sensors (no phone is linked). */
  thisDevice: boolean;
  /** The pairing token saved in the node ('' = none yet). */
  token: string;
  /** State of the session, null when there is none (never made, or lost with a page reload). */
  state: PhoneState | null;
  /** Does a camera picture flow (from the phone's hello); null before it. */
  media: PhoneMedia | null;
  /** Motion packets are arriving. */
  motionLive: boolean;
  /** The phone says its motion is switched on (it pressed Start and the browser allowed it). */
  motionOn: boolean;
}

export interface PhoneLinkStatus {
  text: string;
  tone: 'ok' | 'wait' | 'bad';
}

export function phoneLinkStatus(f: PhoneLinkFacts): PhoneLinkStatus {
  if (f.thisDevice) return f.motionLive ? { text: "This device's movement", tone: 'ok' } : { text: "Waiting for this device's sensors…", tone: 'wait' };
  if (!f.token || !f.state) return { text: 'Not linked: scan the code', tone: 'wait' };
  if (f.state === 'expired') return { text: 'Code expired: make a new one', tone: 'bad' };
  if (f.state === 'disconnected') return { text: 'Phone disconnected', tone: 'bad' };
  if (f.state === 'waiting') return { text: 'Waiting for the phone…', tone: 'wait' };
  const picture = f.media === 'video';
  if (picture && f.motionLive) return { text: 'Picture + movement', tone: 'ok' };
  if (picture) return { text: f.motionOn ? 'Picture only: no movement arriving' : 'Picture only: movement is off on the phone', tone: 'ok' };
  if (f.motionLive) {
    const why = f.media === 'refused' ? 'camera not allowed on the phone' : 'picture is off on the phone';
    return { text: `Movement only: ${why}`, tone: 'ok' };
  }
  if (f.media === 'refused') return { text: 'Linked: camera not allowed, press Start for movement', tone: 'wait' };
  return { text: 'Linked: press Start on the phone', tone: 'wait' };
}
