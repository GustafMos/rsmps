import { useMemo } from 'react';
import { changeCount, editionLabel, editionOf, isOlder, madeInLabel } from '../../io/project-upgrade';
import { useApp, useEd } from '../store/context';
import { Dialog } from '../dialogs/Dialog';
import './upgrade.css';

/** "This project was made in an older version": shown when a project from an older edition opens, and from the top-bar chip. */
export function UpgradeDialog() {
  const { ed } = useApp();
  const graph = useEd((s) => s.graph);
  const result = useEd((s) => s.upgradeResult);
  const plan = useMemo(() => ed.upgradePreview(), [ed, graph]);
  const lines = plan.flatMap((p) => p.changes);

  if (result) {
    const n = changeCount(result);
    const done = result.flatMap((r) => r.changes);
    return (
      <Dialog title="Converted" onClose={() => ed.closeUpgrade()} width={460} footer={<button className="rs-btn rs-btn--primary" onClick={() => ed.closeUpgrade()}>Done</button>}>
        <p className="rs-up__lead">{n === 0 ? 'Converted. Nothing looks different.' : `Converted. ${n} ${n === 1 ? 'thing' : 'things'} changed.`}</p>
        {done.length > 0 && <ul className="rs-up__list">{done.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      </Dialog>
    );
  }

  const from = madeInLabel(graph);
  return (
    <Dialog
      title="This project was made in an older version"
      onClose={() => ed.closeUpgrade()}
      width={480}
      footer={
        <div className="rs-up__btns">
          <button className="rs-btn rs-btn--primary" onClick={() => ed.closeUpgrade()}>Keep as it was</button>
          <button className="rs-btn" onClick={() => void ed.convertCopy()}>Convert a copy</button>
          <button className="rs-btn" onClick={() => void ed.convertInPlace()}>Convert</button>
        </div>
      }
    >
      <p className="rs-up__lead">Made in {from}. Some things work differently now.</p>
      {lines.length > 0 ? (
        <>
          <p className="rs-dlg__note">Converting changes:</p>
          <ul className="rs-up__list">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </>
      ) : (
        <p className="rs-dlg__note">Nothing in this project should look different.</p>
      )}
      <p className="rs-dlg__note rs-up__hint">
        Keep as it was opens it unchanged. Convert a copy leaves this one alone and opens a converted copy. Convert changes this project (a backup is saved first, and Undo works).
      </p>
    </Dialog>
  );
}

/** A small quiet chip beside the project name while an older-edition project is open. Tap to reopen the question. */
export function OlderChip() {
  const { ed } = useApp();
  const old = useEd((s) => isOlder(s.graph) && s.mode !== 'scan');
  if (!old) return null;
  return (
    <button className="rs-up__chip" onClick={() => ed.offerUpgrade(true)} title={`Made in ${editionLabel(editionOf(ed.state.graph))}. Tap to keep it as it was or convert it.`}>
      Older version
    </button>
  );
}
