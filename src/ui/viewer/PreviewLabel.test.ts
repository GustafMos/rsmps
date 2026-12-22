import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PreviewReason } from '../../io/preview-reason';
import { PreviewLabel, openPreviewQuality } from './PreviewLabel';

const html = (pct: number, reason: PreviewReason | null) => renderToStaticMarkup(createElement(PreviewLabel, { pct, reason, onOpen: () => undefined }));

describe('PreviewLabel', () => {
  it('says why next to the number, and a full sentence in the tooltip', () => {
    expect(html(25, 'viewer')).toContain('>Preview 25% · small view</button>');
    expect(html(25, 'speed')).toContain('>Preview 25% · for speed</button>');
    expect(html(25, 'memory')).toContain('>Preview 25% · low memory</button>');
    expect(html(50, 'chosen')).toContain('>Preview 50% · your choice</button>');
    expect(html(25, 'viewer')).toContain('a quarter size because the view is small');
    expect(html(100, null)).toContain('>Preview 100%</button>');
  });

  it('activating it opens Settings at Preview quality', () => {
    const openDialog = vi.fn();
    const el = PreviewLabel({ pct: 25, reason: 'speed', onOpen: () => openPreviewQuality({ openDialog }) });
    el.props.onClick();
    expect(openDialog).toHaveBeenCalledWith('settings');
  });
});
