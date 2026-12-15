import { useMemo, useState } from 'react';
import { CATEGORIES, type Category } from '../../engine/types';
import { GROUP_GUIDE_STEPS, GROUP_ICONS, GROUP_TEXT_MAX, groupData, makeGroup, type GroupIcon } from '../../engine/group';
import { makeNode, settingChoices, settingKey, settingNames, suggestCategory, type SettingChoice } from '../../engine/make-node';
import { useApp, useEd } from '../store/context';
import { Icon, type IconName } from '../components/Icon';
import { CheckField } from '../components/fields';
import { Dialog } from './Dialog';
import './make-node.css';

interface Row {
  on: boolean;
  /** A name the user typed (otherwise the automatic one is used). */
  name?: string;
  advanced: boolean;
}

/**
 * "Make it a node": one sheet from "I built something" to "it is a node I can reuse and give away". Name, category (its add-menu drawer
 * and colour), icon, a "How to use" line and steps, the settings to show on the node (the ones the user changed are already ticked),
 * and a summary of the inputs and outputs the wires made. "Make node" replaces the selection in place (one undo step) and keeps it in
 * My nodes. Full screen on a phone (the shared dialog does that).
 */
export function MakeNodeDialog() {
  const { ed, io } = useApp();
  const ids = useEd((s) => s.makeNodeIds);
  const level = useEd((s) => s.level);
  const close = () => ed.openDialog(null);
  const choices = useMemo(() => (ids ? settingChoices(level, ed.registry, ids) : []), [ids, level, ed]);
  const preview = useMemo(() => {
    if (!ids) return null;
    try {
      return groupData(makeGroup(level, ed.registry, ids).group);
    } catch {
      return null;
    }
  }, [ids, level, ed]);
  const [name, setName] = useState('My node');
  const [category, setCategory] = useState<Category>(() => (ids ? suggestCategory(level, ed.registry, ids) : 'math'));
  const [icon, setIcon] = useState<GroupIcon>('stack');
  const [does, setDoes] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(choices.map((c) => [settingKey(c), { on: c.ticked, advanced: c.advanced }])));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [inNames, setInNames] = useState<Record<string, string>>({});
  const [outNames, setOutNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!ids || !preview) return null;
  const rowOf = (c: SettingChoice): Row => rows[settingKey(c)] ?? { on: c.ticked, advanced: c.advanced };
  const setRow = (c: SettingChoice, patch: Partial<Row>) => setRows((r) => ({ ...r, [settingKey(c)]: { ...rowOf(c), ...patch } }));
  const ticked = choices.filter((c) => rowOf(c).on && !c.wired);
  const auto = settingNames(ticked.map((c) => ({ key: settingKey(c), label: c.label, nodeLabel: c.nodeLabel })));
  const nameOf = (c: SettingChoice) => rowOf(c).name ?? auto.get(settingKey(c)) ?? c.label;
  const byNode = new Map<string, SettingChoice[]>();
  for (const c of choices) byNode.set(c.node, [...(byNode.get(c.node) ?? []), c]);
  const stop = (e: React.KeyboardEvent) => e.stopPropagation();

  const make = async (save: boolean) => {
    if (!name.trim()) return;
    setBusy(true);
    const parts = [...byNode.values()].map((l) => l[0].nodeLabel);
    const spec = {
      title: name.trim(),
      category,
      icon,
      does: does.trim() || `Made from ${parts.slice(0, 4).join(', ')}${parts.length > 4 ? ' and more' : ''}. Double-click it to see the parts.`,
      steps,
      settings: ticked.map((c) => ({ node: c.node, param: c.param, label: nameOf(c), advanced: rowOf(c).advanced })),
      inputNames: inNames,
      outputNames: outNames,
    };
    const gid = ed.makeNode(spec, ids);
    if (!gid) return setBusy(false);
    close();
    const node = ed.level.nodes.find((n) => n.id === gid);
    if (save && node) {
      try {
        await io.nodePresets.save(node, { name: name.trim(), category, description: does.trim() });
        ed.toast(`Made "${name.trim()}" and kept it in the add menu under My nodes`, 'ok');
      } catch (err) {
        ed.toast(`Made the node, but could not keep it: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
    } else ed.toast(`Made "${name.trim()}"`, 'ok');
  };

  return (
    <Dialog
      title="Make it a node"
      onClose={close}
      width={560}
      footer={
        <>
          <button className="rs-btn" disabled={busy || !name.trim()} onClick={() => void make(false)} title="Put the node in this graph only">Make node without saving</button>
          <button className="rs-btn rs-btn--primary" disabled={busy || !name.trim()} onClick={() => void make(true)} title="Put the node in this graph and keep it in the add menu under My nodes">Make node</button>
        </>
      }
    >
      <p className="rs-dlg__note">The {ids.length} nodes you selected become one node. Choose what it is called and which settings sit on it. You can open it later to see the parts.</p>
      <label className="rs-dlg__field">
        <span>Name</span>
        <input className="rs-input rs-mkn__in" autoFocus value={name} maxLength={GROUP_TEXT_MAX.title} placeholder="Name your node" onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { stop(e); if (e.key === 'Enter') void make(true); }} />
      </label>
      <label className="rs-dlg__field">
        <span>Category (the add-menu drawer, and its color)</span>
        <span className="rs-mkn__cat">
          <span className="rs-mkn__chip" style={{ background: CATEGORIES[category].color }} />
          <select className="rs-input rs-mkn__in" value={category} onChange={(e) => setCategory(e.target.value as Category)} onKeyDown={stop}>
            {(Object.keys(CATEGORIES) as Category[]).map((c) => (
              <option key={c} value={c}>{CATEGORIES[c].title}</option>
            ))}
          </select>
        </span>
      </label>
      <div className="rs-dlg__field" role="radiogroup" aria-label="Icon">
        <span>Icon</span>
        <div className="rs-mkn__icons">
          {GROUP_ICONS.map((i) => (
            <button key={i} role="radio" aria-checked={icon === i} className={`rs-mkn__icon${icon === i ? ' is-on' : ''}`} title={i} aria-label={i} onClick={() => setIcon(i)}>
              <Icon name={i as IconName} size={18} />
            </button>
          ))}
        </div>
      </div>
      <label className="rs-dlg__field">
        <span>How to use, in one line</span>
        <input className="rs-input rs-mkn__in" value={does} maxLength={GROUP_TEXT_MAX.does} placeholder="Splits the colors for a glitchy edge" onChange={(e) => setDoes(e.target.value)} onKeyDown={stop} />
      </label>
      <div className="rs-dlg__field">
        <span>Steps (optional, up to {GROUP_GUIDE_STEPS})</span>
        {steps.map((t, i) => (
          <span key={i} className="rs-mkn__step">
            <input className="rs-input rs-mkn__in" value={t} maxLength={GROUP_TEXT_MAX.step} placeholder={`Step ${i + 1}`} onChange={(e) => setSteps((s) => s.map((x, j) => (j === i ? e.target.value : x)))} onKeyDown={stop} aria-label={`Step ${i + 1}`} />
            <button className="rs-btn rs-btn--icon rs-btn--ghost rs-mkn__x" onClick={() => setSteps((s) => s.filter((_, j) => j !== i))} title="Remove this step" aria-label="Remove this step"><Icon name="close" size={12} /></button>
          </span>
        ))}
        {steps.length < GROUP_GUIDE_STEPS && <button className="rs-btn rs-btn--ghost rs-mkn__add" onClick={() => setSteps((s) => [...s, ''])}><Icon name="plus" size={14} /> Add a step</button>}
      </div>

      <div className="rs-dlg__sec">
        <div className="rs-mkn__h">Settings to show on the node</div>
        <p className="rs-dlg__note">Ticked settings can be changed right on the node. The ones you changed are already ticked. Under Advanced they stay out of the way until “Advanced settings” is ticked.</p>
        {choices.length === 0 && <p className="rs-dlg__note">These nodes have no settings.</p>}
        {[...byNode.entries()].map(([nodeId, list]) => {
          const shown = open[nodeId] ? list : list.filter((c) => rowOf(c).on || c.changed || c.wired);
          const hidden = list.length - shown.length;
          return (
            <div key={nodeId} className="rs-mkn__node">
              <div className="rs-mkn__nodename">{list[0].nodeLabel}</div>
              {shown.length === 0 && <p className="rs-dlg__note">Nothing changed here yet.</p>}
              {shown.map((c) => {
                const r = rowOf(c);
                return (
                  <div key={settingKey(c)} className={`rs-mkn__row${r.on && !c.wired ? ' is-on' : ''}`}>
                    <CheckField value={r.on && !c.wired} disabled={c.wired} onChange={(v) => setRow(c, { on: v })} label={c.label} title={c.wired ? 'A wire drives this setting, so it cannot also be set on the node' : undefined} />
                    {c.wired && <span className="rs-mkn__hint">driven by a wire</span>}
                    {r.on && !c.wired && (
                      <span className="rs-mkn__opts">
                        <input className="rs-input rs-mkn__in rs-mkn__rename" value={nameOf(c)} maxLength={GROUP_TEXT_MAX.label} aria-label={`Name of ${c.label}`} onChange={(e) => setRow(c, { name: e.target.value })} onKeyDown={stop} />
                        <button className={`rs-btn rs-mkn__adv${r.advanced ? ' is-on' : ''}`} aria-pressed={r.advanced} onClick={() => setRow(c, { advanced: !r.advanced })} title="Advanced settings stay hidden until “Advanced settings” is ticked on the node">{r.advanced ? 'Advanced' : 'Main'}</button>
                      </span>
                    )}
                  </div>
                );
              })}
              {hidden > 0 && <button className="rs-btn rs-btn--ghost rs-mkn__add" onClick={() => setOpen((o) => ({ ...o, [nodeId]: true }))}>Show {hidden} more setting{hidden === 1 ? '' : 's'}</button>}
            </div>
          );
        })}
      </div>

      {(preview.inputs.length > 0 || preview.outputs.length > 0) && (
        <div className="rs-dlg__sec">
          <div className="rs-mkn__h">Inputs and outputs</div>
          <p className="rs-dlg__note">Made from the wires that cross your selection. Rename them if you like.</p>
          {preview.inputs.map((p) => (
            <label key={p.id} className="rs-mkn__port"><span className={`rs-insp__dot rs-sock--${p.type}`} /><span className="rs-mkn__pl">In</span>
              <input className="rs-input rs-mkn__in" value={inNames[p.id] ?? p.name} maxLength={GROUP_TEXT_MAX.label} aria-label={`Input ${p.name}`} onChange={(e) => setInNames((n) => ({ ...n, [p.id]: e.target.value }))} onKeyDown={stop} /></label>
          ))}
          {preview.outputs.map((p) => (
            <label key={p.id} className="rs-mkn__port"><span className={`rs-insp__dot rs-sock--${p.type}`} /><span className="rs-mkn__pl">Out</span>
              <input className="rs-input rs-mkn__in" value={outNames[p.id] ?? p.name} maxLength={GROUP_TEXT_MAX.label} aria-label={`Output ${p.name}`} onChange={(e) => setOutNames((n) => ({ ...n, [p.id]: e.target.value }))} onKeyDown={stop} /></label>
          ))}
        </div>
      )}
    </Dialog>
  );
}
