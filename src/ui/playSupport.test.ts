// @vitest-environment node
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const hide = vi.hoisted(() => ({ value: true }));
vi.mock('../io/android', () => ({ hideSupportLinks: () => hide.value }));
vi.mock('./store/context', () => ({ useApp: () => ({ ed: { openDialog: () => undefined } }) }));
vi.mock('./dialogs/Dialog', () => ({ Dialog: (p: { children: unknown }) => createElement('div', null, p.children as never) }));

describe('Google Play build has no support entries', () => {
  it('the thank-you box renders nothing', async () => {
    hide.value = true;
    const { ThanksDialog } = await import('./dialogs/ThanksDialog');
    expect(renderToString(createElement(ThanksDialog))).toBe('');
  });
  it('the thank-you box still renders in the normal build', async () => {
    hide.value = false;
    const { ThanksDialog } = await import('./dialogs/ThanksDialog');
    expect(renderToString(createElement(ThanksDialog))).toContain('support page');
  });
  it('openSupportPage opens nothing on Play', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    hide.value = true;
    const { openSupportPage } = await import('./updateNotice');
    openSupportPage();
    expect(open).not.toHaveBeenCalled();
    hide.value = false;
    openSupportPage();
    expect(open).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
