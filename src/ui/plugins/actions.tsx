import { useState } from 'react';
import { pluginHost, type PackAction } from '../../io/plugin-host';
import type { ActionCtx, InspectorAction } from '../inspector/inspectorActions';
import { makePluginEditor } from './runtime';

function PackActionButton({ a, ctx }: { a: PackAction; ctx: ActionCtx }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="rs-insp__sec" data-pack-action={a.id}>
      <button
        className="rs-btn"
        disabled={busy}
        onClick={() => {
          // the whole action is ONE undo step, even when its code waits for something
          const { ed } = ctx;
          setBusy(true);
          ed.beginHold();
          void Promise.resolve()
            .then(() => a.run(makePluginEditor(ed), ctx.id))
            .catch((err: unknown) => ed.toast(`${a.label}: ${err instanceof Error ? err.message : String(err)}`, 'error'))
            .finally(() => { ed.endHold(); setBusy(false); });
        }}
      >
        {a.label}
      </button>
      {a.hint && <p className="rs-insp__hint">{a.hint}</p>}
    </div>
  );
}

/** The Do more buttons plugin packs add for a node type (`api.inspector.addAction`), as inspector helpers grouped under the pack's name. */
export function packActionsFor(nodeType: string): InspectorAction[] {
  return pluginHost.actionsFor(nodeType).map((a) => ({
    id: a.id,
    page: 'add' as const,
    section: pluginHost.info(a.packId)?.name ?? 'Plugin',
    applies: () => true,
    Panel: (ctx: ActionCtx) => <PackActionButton a={a} ctx={ctx} />,
  }));
}
