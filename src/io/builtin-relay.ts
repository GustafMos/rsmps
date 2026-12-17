/**
 * The desktop app's built-in relay for Crowd Cameras and Screen Wall: the phone link server (desktop/phone/service.mjs) also answers the relay's
 * paths, so a room can be made on this computer with no Cloudflare account. The app talks to it on loopback; phones and screens
 * use the computer's address on the Wi-Fi (or its Tailscale name) from the QR code. Only exists in the desktop app.
 */
import { type DesktopClient, type LanCandidate, type LanInfo } from './desktop';

/** The loopback address the app itself uses, from the phone link's `wss://127.0.0.1:<port>`; '' when there is none. */
export function loopbackBase(info: Pick<LanInfo, 'ws'>): string {
  return /^wss:\/\/(127\.0\.0\.1|localhost):\d+$/.test(info.ws) ? info.ws.replace(/^wss:/, 'https:') : '';
}

/** The address phones should use: the Tailscale name when there is one (trusted certificate), else the first Wi-Fi/Ethernet address, else any. '' = none. */
export function publicBaseOf(info: Pick<LanInfo, 'candidates'>): string {
  const rank = (c: LanCandidate) => (c.kind === 'tailscale' ? 0 : c.kind === 'lan' ? 1 : 2);
  return [...info.candidates].sort((a, b) => rank(a) - rank(b))[0]?.url.replace(/\/+$/, '') ?? '';
}

export interface BuiltInRelay {
  /** Start the phone link server if needed (its consent dialog may appear) and say where the app and the phones reach it. Throws plain words. */
  ensure(): Promise<{ base: string; publicBase: string }>;
  /** Is this address the built-in relay's loopback address? */
  owns(base: string): boolean;
  /** The address to put on a QR code for a room on `base` (`base` itself when it is not the built-in relay). */
  publicOf(base: string): string;
  /** Known to be running right now (as of the last answer). */
  running(): boolean;
}

export class DesktopBuiltInRelay implements BuiltInRelay {
  private base = '';
  private pub = '';
  private on = false;

  constructor(private client: Pick<DesktopClient, 'lanInfo' | 'lanStart'>) {}

  private take(info: LanInfo): void {
    this.on = info.state === 'on';
    const b = loopbackBase(info);
    if (b) this.base = b;
    if (this.on) this.pub = publicBaseOf(info) || this.pub;
  }

  async ensure(): Promise<{ base: string; publicBase: string }> {
    let info: LanInfo;
    try {
      info = await this.client.lanStart();
    } catch (e) {
      throw new Error(`This computer could not start the built-in relay: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.take(info);
    if (info.declined) throw new Error('The built-in relay needs your OK to open a port on this computer. Press the button again and choose Allow, or use your own Cloudflare relay.');
    if (info.state !== 'on' || !this.base) throw new Error(info.error ? `The built-in relay could not start: ${info.error}` : 'The built-in relay could not start on this computer.');
    if (!this.pub) throw new Error('This computer has no Wi-Fi or network address phones could use. Connect to a network (a phone hotspot works) and try again.');
    return { base: this.base, publicBase: this.pub };
  }

  owns(base: string): boolean {
    return !!this.base && base.replace(/\/+$/, '') === this.base;
  }

  publicOf(base: string): string {
    return this.owns(base) && this.pub ? this.pub : base;
  }

  running(): boolean {
    return this.on;
  }
}
