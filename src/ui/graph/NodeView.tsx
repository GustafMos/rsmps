import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { presetKindOf, presetMark } from '../../engine/presets';
import { paramHintText } from '../lib/paramHint';
import { clockOf } from '../../engine/lib/clock';
import { libraryAssetName, nodeDisplayName } from '../lib/nodeTitle';
import { motionLabels } from '../lib/driveLabels';
import { MOTION_PORT } from '../../engine/define';
import { nodeColor } from '../lib/family';
import { defOf, groupData, GROUP_INPUT_TYPE, GROUP_TYPE, isBoundaryNode, NEW_PORT, PATH_SEP } from '../../engine/group';
import { activeProcess } from '../../engine/process';
import type { AnyNodeDef, InputSchema, NodeInstance, OutputSchema, ParamDef, SocketType } from '../../engine/types';
import { Icon, type IconName } from '../components/Icon';
import { KIND_ICON, kindOptions } from '../lib/outputInfo';
import { NumberField } from '../components/NumberField';
import { LoopSyncField } from '../components/LoopSyncField';
import { CheckField, ColorField, SelectField, TextField, Vec2Field } from '../components/fields';
import { hexOf } from '../lib/drag';
import { paletteInputPort } from '../lib/sockets';
import { bundleAxes } from '../lib/compat';
import { PaletteHint } from '../components/PaletteHint';
import { DeviceField } from '../components/DeviceField';
import { FontField } from '../components/FontField';
import { CurveField } from '../components/CurveField';
import { RangeField } from '../components/RangeField';
import { LayerList } from './LayerList';
import { Socket } from './Socket';
import { StopRows } from './StopRows';
import { FamilySelect } from '../components/FamilySelect';
import { missingCapabilities } from '../lib/requirements';
import { shopLinksAllowed, useMissingPack } from '../plugins/missing';
import { useWorkModeNote } from '../lib/workModeNote';
import { PhoneChip, hasSessionParam } from '../inspector/PhonePanel';
import { CROWD_NODE, CrowdChip } from '../inspector/CrowdPanel';
import { WALL_NODE, WallChip } from '../inspector/ScreenWallPanel';
import { frameSize, hasFrameParams } from '../viewer/FrameControl';
import { useKeyboardTarget } from '../playKeys';
import { bodyPins, layersHeight, inboundSignature, multiCounts, wiredIoOf, layoutNode, parsePortSignature, portSignature, HEAD_H, ROW_H, SUMMARY_H, stopsHeight, type ParamRow, type Row , isParamPort } from '../lib/layout';
import { useApp, useDef, useEd, usePlayer } from '../store/context';
import type { Io } from '../../io/api';
import { speedTone } from '../viewer/speedText';
import { useSelector } from '../store/createStore';
import { nodeViewStore, setShowAll } from '../store/nodeView';
import { bakeStatusOf } from '../lib/bake';
import { frozenIds, statusDeps } from '../store/bake';
import { isActiveJob, processBadge } from '../lib/process';
import { jobOf, processStore } from '../store/processes';
import { micStatusLine } from '../lib/mic-status';
import { colorSocketHint, missingInputs, socketHint, summaryLine } from '../lib/guide';
import { useGuessSummary } from '../lib/useDepthModel';
import './node.css';
import './bake.css';
import '../layers.css';
import { rateSwitch } from '../lib/rateSwitch';
import { applyFixes, fixFor, noteWithout, useFaceVersion } from '../lib/noteFix';

/** Equal when every value of two plain records is the same (one subscription per node, so a change elsewhere does not re-render it). */
const shallowRecordEqual = <T extends Record<string, unknown>>(a: T, b: T) => {
  for (const k in a) if (a[k] !== b[k]) return false;
  return true;
};

const catColor = (def: AnyNodeDef | undefined) => (def ? nodeColor(def) : '#ff5c6c');


/** Full path id of a node of the shown level (what the viewer, the engine and processes use). */
const pathId = (path: readonly string[], id: string) => (path.length ? [...path, id].join(PATH_SEP) : id);

export const NodeView = memo(function NodeView({ node }: { node: NodeInstance }) {
  const app = useApp();
  const { ed, graphCtl } = app;
  const regDef = useDef(node.type);
  // groups and the boundary of an open group get their ports and params from their own params
  const def = useMemo(() => defOf({ get: () => regDef }, node) ?? regDef, [regDef, node]);
  const isGroup = node.type === GROUP_TYPE;
  const presetKind = presetKindOf(node);
  const boundary = isBoundaryNode(node);
  const { io } = useApp();
  // ONE subscription for everything this node reads from the editor (plain values, compared one by one): a change elsewhere in the
  // graph, or a slider on another node, runs this selector once and re-renders nothing here unless one of these values changed.
  const { fullId, selected, viewed, debug, wiredSig, portSig, ioSig, labelSig, clockKey, frameTxt, frozen } = useEd(
    (s) => {
      const fid = pathId(s.path, node.id);
      const ios = def ? wiredIoOf(def, node.id, s.level.edges, s.level.nodes).join(',') : '';
      return {
        fullId: fid,
        selected: s.selection.includes(node.id),
        viewed: s.viewedNodeId === fid,
        debug: s.prefs.debug,
        wiredSig: inboundSignature(s.level.edges, node.id),
        portSig: def ? '|' : portSignature(s.level.edges, node.id),
        ioSig: ios,
        labelSig: def && ios ? JSON.stringify(motionLabels(s.level.nodes, s.level.edges, node.id, io.registry, libraryAssetName(io.library))) : '',
        // Loop snapping: a summary can say when the loop switch changed a typed value ("speed 2 → 3 to loop"); it gets the project's loop / length / rate.
        clockKey: `${s.level.project.loop ? 1 : 0}|${clockOf(s.level.project).loopFrames}|${s.level.project.fps}`,
        frameTxt: hasFrameParams(def) ? (() => { const z = frameSize(s.level.project, node); return `${z.width}×${z.height}`; })() : '',
        frozen: !s.path.length && frozenIds(app, s.graph).has(node.id),
      };
    },
    shallowRecordEqual,
  );
  const rawError = usePlayer((s) => s.errors.get(fullId));
  const missingReq = useMemo(() => missingCapabilities(io, def), [io, def]);
  const workNote = useWorkModeNote(node, def, fullId);
  const liveWarn = workNote?.kind === 'live' || workNote?.kind === 'madefor' ? workNote.text : '';
  // one clear message instead of the raw engine error when the app cannot run this node here
  const error = missingReq.length ? (rawError ? missingReq[0].explanation : undefined) : rawError;
  const wired = useMemo(() => new Set(wiredSig ? wiredSig.split(',') : []), [wiredSig]);
  const palPort = def ? paletteInputPort(def) : null;
  const hint = !!palPort && !wired.has(palPort);
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    if (def) for (const p of Object.keys(multiCounts(def, [], node.id))) m[p] = wiredSig.split(',').filter((x) => x === p).length;
    return m;
  }, [def, wiredSig, node.id]);
  const { legacyPins, near, accepts, legacyOpen, bundles } = useSelector(
    nodeViewStore,
    (s) => ({ legacyPins: s.pins[node.id], near: s.near[node.id], accepts: s.accepts.includes(node.id), legacyOpen: !!s.expanded[node.id], bundles: s.bundles }),
    shallowRecordEqual,
  );
  const nearSig = near ? near.join(',') : '';
  const pinned = useMemo(() => (def ? bodyPins(def, node, legacyPins, nearSig ? nearSig.split(',') : undefined) : legacyPins), [def, node, legacyPins, nearSig]);
  const expanded = node.showAll ?? legacyOpen;
  const view = useMemo(() => ({ pinned, expanded, wired: def ? [...wired].filter((k) => isParamPort(def, k)) : [], bundles, wiredIo: ioSig ? ioSig.split(',') : [], labels: labelSig ? (JSON.parse(labelSig) as Record<string, string>) : undefined }), [pinned, expanded, wired, def, bundles, ioSig, labelSig]);
  const layout = layoutNode(node, def, def ? undefined : parsePortSignature(portSig), hint, counts, view);
  const [renaming, setRenaming] = useState(false);
  const kbd = useKeyboardTarget() === node.id;
  const hasEnabled = !!def && def.category === 'output' && 'enabled' in def.params;
  const exportOff = hasEnabled && node.params.enabled === false;
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === node.id) setRenaming(true); };
    window.addEventListener('rsmps:rename', on);
    return () => window.removeEventListener('rsmps:rename', on);
  }, [node.id]);

  useEffect(() => {
    const e = el.current;
    if (!e) return;
    graphCtl.nodeEls.set(node.id, e);
    return () => {
      if (graphCtl.nodeEls.get(node.id) === e) graphCtl.nodeEls.delete(node.id);
    };
  }, [graphCtl, node.id]);

  const audioInfo = usePlayer((st) => st.audio, (a, b) => a === b);
  // fed by a Live Depth that is only guessing: the node says so instead of its usual line
  const guessLine = useGuessSummary(fullId, wired);
  // a summary may tell what the last run found (Live Depth): it is asked again when that changes
  const faceVersion = useFaceVersion();
  const baseSummary = useMemo(() => {
    if (!def?.summary && !missingInputs(def, wired).length) return '';
    try {
      const params: Record<string, unknown> = {};
      for (const [k, p] of Object.entries(def!.params as Record<string, ParamDef>)) params[k] = node.params[k] ?? p.absent ?? p.default;
      const [lp, fr, fp] = clockKey.split('|').map(Number);
      // a part says whether it goes anywhere
      const told = def?.partOf && ioSig.split(',').includes('out:part') ? new Set([...wired, 'out:part']) : wired;
      return summaryLine(def, params, told, { loop: lp === 1, frames: fr, fps: fp });
    } catch {
      return '';
    }
  }, [def, node.params, wired, ioSig, clockKey, guessLine, faceVersion]);
  // a Microphone says whether sound is really coming in, not just what it is set to
  const usualSummary = node.type === 'microphone' && !node.bypass && !missingInputs(def, wired).length ? micStatusLine(baseSummary, audioInfo.running, audioInfo.micState) : baseSummary;
  const shownSummary = guessLine && !node.bypass && !missingInputs(def, wired).length ? guessLine : usualSummary;
  // a live simulation still stepping toward the frame asked for says so ("Catching up · frame 12 of 90") in front of its usual line
  const catchUp = usePlayer((st) => st.notes.get(fullId));
  const fix = fixFor(def, node);
  const note = catchUp && fix ? noteWithout(catchUp, fix.note) : catchUp;
  const summary = note && shownSummary ? `${note} · ${shownSummary}` : shownSummary;

  const missing = !def;
  const hasAudioOut = !!def && Object.values(def.outputs as OutputSchema).some((o) => o.type === 'audio');
  // Cache / Bake: a small grey badge (baked / stale / baking N%), and a dimmed look for everything a bake has made unnecessary.
  const title = nodeDisplayName(node, def, libraryAssetName(app.io.library));
  const touchy = typeof document !== 'undefined' && !!document.documentElement.dataset.touch; // no keyboard hints in tooltips on touch
  const keyHint = (k: string) => (touchy ? '' : ` (${k})`);
  const isCache =node.type === 'cache';
  const hasProcess = !!activeProcess(def, node.params);
  const activeProject = useEd((s) => s.activeProject) ?? 'project';
  // Process mode: the scheduler's job for this node (null for nodes without a process: no work at all for them).
  const job = useSelector(processStore, (s) => (hasProcess ? jobOf(s.jobs, activeProject, fullId) : null));
  const bakeFraction = isCache && isActiveJob(job) ? job!.progress : undefined;
  const bake = useEd((s) => (isCache ? bakeStatusOf(s.level, node, statusDeps(app, s.level, bakeFraction === undefined ? null : { fraction: bakeFraction })) : null), (a, b) => a?.badge === b?.badge && a?.kind === b?.kind);
  // Other process nodes: queued / % / done / stale / failed / lost.
  const pbadge = useEd(
    (s) => (hasProcess && !isCache ? processBadge(def!.process!.title, app.io.processes.status(s.graph, pathId(s.path, node.id))?.state ?? 'none', job) : null),
    (a, b) => a?.text === b?.text && a?.kind === b?.kind,
  );
  const processing = isActiveJob(job);

  return (
    <div
      ref={el}
      className={`rs-node${isGroup ? ' rs-node--group' : ''}${boundary ? ' rs-node--boundary' : ''}${selected ? ' is-selected' : ''}${viewed ? ' is-viewed' : ''}${node.bypass ? ' is-bypassed' : ''}${def?.category === 'terrain' ? ' rs-node--terrain' : ''}${def?.category === 'game' ? ' rs-node--game' : ''}${missing ? ' rs-node--missing' : ''}${error ? ' has-error' : ''}${liveWarn ? ' has-livewarn' : ''}${node.collapsed ? ' is-collapsed' : ''}${exportOff ? ' is-notexported' : ''}${frozen ? ' is-frozen' : ''}${processing ? ' is-processing' : ''}${accepts ? ' is-accepts' : ''}${nearSig ? ' is-near' : ''}`}
      data-node-id={node.id}
      title={frozen ? 'Frozen: everything after this node is baked, so it is not calculated any more' : undefined}
      style={{ transform: `translate(${node.x}px, ${node.y}px)`, width: layout.width, height: layout.height, ['--cat' as string]: catColor(def), ...(processing ? { ['--p' as string]: `${Math.round((job?.progress ?? 0) * 100)}%` } : null) }}
    >
      {exportOff && <span className="rs-node__off">not exported</span>}
      {kbd && <span className="rs-node__kbd" title="Computer keys play this node. Esc or deselect to release.">Keyboard plays this node</span>}
      <div className="rs-node__head" data-node-head>
        <button
          className="rs-node__hbtn rs-node__chev"
          data-nodrag
          title={node.collapsed ? `Expand${keyHint('H')}` : `Collapse${keyHint('H')}`}
          aria-label={node.collapsed ? 'Expand' : 'Collapse'}
          onClick={() => ed.toggleCollapse([node.id])}
        >
          <Icon name={node.collapsed ? 'chevronRight' : 'chevronDown'} size={16} />
        </button>
        {presetKind && (
          <button className="rs-node__hbtn rs-node__presets" data-nodrag title="Presets" aria-label="Presets" onClick={() => ed.openPresets({ kind: presetKind, nodeId: node.id })}>
            <Icon name="palette" size={16} />
          </button>
        )}
        {isGroup && !presetMark(node) && (
          <button className="rs-node__hbtn rs-node__stack" data-nodrag title="A group: double-click (or Tab) to open it" aria-label="Open group" onClick={() => ed.enterGroup(node.id)}>
            <Icon name={(groupData(node).icon ?? (groupData(node).kind === 'loop' ? 'loop' : 'stack')) as IconName} size={16} />
          </button>
        )}
        {renaming ? (
          <input
            className="rs-node__rename"
            data-nodrag
            autoFocus
            defaultValue={node.label ?? ''}
            placeholder={def?.title ?? node.type}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setRenaming(false);
            }}
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              setRenaming(false);
              if (v !== (node.label ?? '')) ed.setNode(node.id, { label: v || undefined });
            }}
          />
        ) : (
          <span className="rs-node__title" onDoubleClick={() => setRenaming(true)} title={def ? def.description : `Missing node type "${node.type}". Install the plugin that provides it (Plugins).`}>
            {title}
          </span>
        )}
        {missingReq.length > 0 && (
          <span className="rs-node__req" data-nodrag title={`${missingReq[0].label}: ${missingReq[0].explanation}`} aria-label={missingReq[0].label}>
            <Icon name="warn" size={16} />
          </span>
        )}
        {error && !missingReq.length && (
          <span className="rs-node__err" data-nodrag title={error} aria-label={`Error: ${error}`}>
            <Icon name="warn" size={16} />
          </span>
        )}
        {bake?.badge && (
          <span className="rs-node__bake rs-num" data-nodrag data-kind={bake.kind} style={bakeFraction !== undefined ? ({ ['--p' as string]: `${Math.round(bakeFraction * 100)}%` }) : undefined} title={bake.text}>
            {bake.badge}
          </span>
        )}
        {pbadge && (
          <span className="rs-node__bake rs-node__proc rs-num" data-nodrag data-kind={pbadge.kind} style={processing ? ({ ['--p' as string]: `${Math.round((job?.progress ?? 0) * 100)}%` }) : undefined} title={pbadge.title}>
            {pbadge.text}
          </span>
        )}
        {debug && <NodeTiming id={fullId} group={isGroup} />}
        {hasEnabled && (
          <button className={`rs-node__hbtn rs-node__exp${exportOff ? '' : ' is-on'}`} data-nodrag title={exportOff ? 'Excluded from export: click to include' : 'Included in export: click to exclude'} aria-label={exportOff ? 'Excluded from export' : 'Included in export'} aria-pressed={!exportOff} onClick={() => ed.setParam(node.id, 'enabled', exportOff)}>
            <Icon name="exportBox" size={16} />
          </button>
        )}
        {!boundary && <button
          className={`rs-node__hbtn rs-node__byp${node.bypass ? ' is-on' : ''}`}
          data-nodrag
          title={node.bypass ? `Bypassed: ${touchy ? 'tap' : 'click'} to enable${keyHint('B')}` : `Bypass${keyHint('B')}`}
          aria-label="Bypass"
          aria-pressed={!!node.bypass}
          onClick={() => ed.toggleBypass(node.id)}
        >
          <Icon name="bypass" size={16} />
        </button>}
        {!boundary && <button
          className={`rs-node__hbtn rs-node__eye${viewed ? ' is-on' : ''}`}
          data-nodrag
          title={`View this node${touchy ? '' : ' (Ctrl+Shift+click)'}`}
          aria-label="View this node"
          aria-pressed={viewed}
          onClick={() => ed.setViewed(fullId)}
        >
          <Icon name="monitor" size={16} />
        </button>}
        {hasAudioOut && <Meter id={node.id} />}
      </div>

      {node.collapsed
        ? (
          <>
            {def && Object.entries(def.inputs as InputSchema).slice(0, 1).map(([port, d]) => <Socket key={port} node={node.id} port={port} type={d.type} dir="in" />)}
            {def && Object.entries(def.outputs as OutputSchema).slice(0, 1).map(([port, d]) => <Socket key={port} node={node.id} port={port} type={d.type} dir="out" />)}
          </>
        )
        : layout.rows.map((row, i) => <RowView key={i} row={row} node={node} wired={wired} />)}

      {!node.collapsed && hasSessionParam(def) && layout.summaryY !== null && <div style={{ position: 'absolute', left: 0, right: 0, top: layout.summaryY, height: SUMMARY_H }}><PhoneChip node={node} /></div>}
      {!node.collapsed && node.type === CROWD_NODE && layout.summaryY !== null && <div style={{ position: 'absolute', left: 0, right: 0, top: layout.summaryY, height: SUMMARY_H }}><CrowdChip node={node} /></div>}
      {!node.collapsed && node.type === WALL_NODE && layout.summaryY !== null && <div style={{ position: 'absolute', left: 0, right: 0, top: layout.summaryY, height: SUMMARY_H }}><WallChip node={node} /></div>}
      {!node.collapsed && summary && layout.summaryY !== null && !hasSessionParam(def) && node.type !== CROWD_NODE && node.type !== WALL_NODE && (
        <div className="rs-node__summary" style={{ top: layout.summaryY, height: SUMMARY_H }} title={summary}>
          <span>{frameTxt ? `${frameTxt} · ${summary}` : summary}</span>
        </div>
      )}
      {error && !node.collapsed && <div className="rs-node__errtext" role="alert" title={error}>{error}</div>}
      {(liveWarn || fix) && !error && !node.collapsed && (
        <div className="rs-node__below">
          {fix && (
            <div className="rs-node__fix" role="note">
              <span>{fix.note}</span>
              <button className="rs-btn rs-node__fixbtn" data-nodrag onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); applyFixes(ed, [{ path: fullId.split(PATH_SEP), fix }]); }}>
                {fix.label}
              </button>
            </div>
          )}
          {liveWarn && <div className="rs-node__warntext" role="note" title={liveWarn}>{liveWarn}</div>}
        </div>
      )}
      {boundary && (
        <div className="rs-row rs-row--io rs-node__newport" style={{ top: layout.height + 2, height: ROW_H }} title={node.type === GROUP_INPUT_TYPE ? 'Drag a wire from an inner input here to add a group input' : 'Drag a wire from an inner output here to add a group output'}>
          {node.type === GROUP_INPUT_TYPE ? (
            <>
              <span className="rs-row__label rs-row__label--out">+ input</span>
              <Socket node={node.id} port={NEW_PORT} type="image" dir="out" />
            </>
          ) : (
            <>
              <Socket node={node.id} port={NEW_PORT} type="image" dir="in" />
              <span className="rs-row__label">+ output</span>
            </>
          )}
        </div>
      )}
      {missing && !node.collapsed && (
        <div className="rs-node__missing" style={{ top: HEAD_H + 6 + ROW_H * Math.max(1, layout.rows.length) }}>
          <MissingNodeLabel type={node.type} />
        </div>
      )}
    </div>
  );
});

/** "Needs the <name> plugin" for a node whose plugin pack is missing; the plain old text when the type has no pack name. A "Get it" button when the project knows where. */
function MissingNodeLabel({ type }: { type: string }) {
  const m = useMissingPack(type);
  if (!m) return <>Missing node type</>;
  const canGet = m.state === 'not-installed' && !!m.buyUrl && shopLinksAllowed();
  return (
    <span className="rs-node__needs" data-missing-plugin={m.id} title={m.state === 'not-installed' ? 'Install the plugin, or tap Get it.' : (m.message ?? 'Open Plugins to fix this.')}>
      Needs the {m.name} plugin
      {canGet && <button className="rs-node__getit" data-nodrag onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); window.open(m.buyUrl, '_blank', 'noopener,noreferrer'); }} title={`Opens ${m.buyUrl} in a new tab`}>Get it</button>}
    </span>
  );
}

function KindSelect({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const def = useDef(node.type)!;
  const value = String(node.params.kind ?? 'auto');
  return (
    <div className="rs-nodekind" data-nodrag>
      <Icon name={(KIND_ICON as Record<string, IconName>)[value] ?? 'file'} size={14} />
      <SelectField value={value} options={kindOptions(def)} onChange={(v) => ed.setParam(node.id, 'kind', v)} label="Export type" title="What this output writes" />
    </div>
  );
}

function NodeTiming({ id, group }: { id: string; group?: boolean }) {
  // a group's time is the sum of what rendered inside it
  const t = usePlayer((s) => {
    if (!group) return s.timings.get(id);
    let sum: number | undefined;
    const prefix = id + PATH_SEP;
    s.timings.forEach((v, k) => {
      if (k.startsWith(prefix)) sum = (sum ?? 0) + v;
    });
    return sum === undefined ? undefined : Math.round(sum * 10) / 10;
  });
  // red for the node that costs most right now (when it is not trivial), amber for other slow ones
  const top = usePlayer((s) => {
    let best = '';
    let ms = 0;
    s.timings.forEach((v, k) => {
      if (v > ms) { ms = v; best = k; }
    });
    return best === id || (!!group && best.startsWith(id + PATH_SEP));
  });
  if (t === undefined) return null;
  const tone = speedTone(t, top);
  return <span className={`rs-node__ms rs-num${tone === 'ok' ? '' : ` rs-node__ms--${tone}`}`}>{t}ms</span>;
}

/** One shared animation loop for every audio meter. It runs only while something is playing or live audio is on. */
type MeterBar = { id: string; a: React.RefObject<HTMLSpanElement | null>; b: React.RefObject<HTMLSpanElement | null> };
const meterBars = new Set<MeterBar>();
let meterIo: Io | null = null;
let meterRaf = 0;
let meterOff: (() => void) | null = null;

function meterActive(io: Io): boolean {
  const st = io.player.getState();
  return st.playing || st.audio.running;
}

function meterDraw(zero: boolean): void {
  const io = meterIo;
  if (!io) return;
  for (const m of meterBars) {
    const v = zero ? null : io.player.meter(m.id);
    if (m.a.current) m.a.current.style.width = `${Math.min(1, v?.[0] ?? 0) * 100}%`;
    if (m.b.current) m.b.current.style.width = `${Math.min(1, v?.[1] ?? 0) * 100}%`;
  }
}

function meterSync(): void {
  const io = meterIo;
  if (!io) return;
  if (meterActive(io)) {
    if (!meterRaf) {
      const tick = () => {
        meterDraw(false);
        meterRaf = meterActive(io) ? requestAnimationFrame(tick) : 0;
        if (!meterRaf) meterDraw(true);
      };
      meterRaf = requestAnimationFrame(tick);
    }
  } else if (meterRaf) {
    cancelAnimationFrame(meterRaf);
    meterRaf = 0;
    meterDraw(true);
  }
}

function meterAdd(io: Io, bar: MeterBar): () => void {
  if (meterIo !== io) {
    meterOff?.();
    cancelAnimationFrame(meterRaf);
    meterRaf = 0;
    meterIo = io;
    meterOff = io.player.subscribe(meterSync);
  }
  meterBars.add(bar);
  meterSync();
  return () => {
    meterBars.delete(bar);
    if (meterBars.size === 0) {
      cancelAnimationFrame(meterRaf);
      meterRaf = 0;
      meterOff?.();
      meterOff = null;
      meterIo = null;
    }
  };
}

function Meter({ id }: { id: string }) {
  const { io } = useApp();
  const a = useRef<HTMLSpanElement>(null);
  const b = useRef<HTMLSpanElement>(null);
  useEffect(() => meterAdd(io, { id, a, b }), [io, id]);
  return (
    <span className="rs-node__meter" aria-hidden="true">
      <span ref={a} />
      <span ref={b} />
    </span>
  );
}

function RowView({ row, node, wired }: { row: Row; node: NodeInstance; wired: Set<string> }) {
  const { ed } = useApp();
  if (row.kind === 'io') {
    return (
      <div className="rs-row rs-row--io" style={{ top: row.y, height: ROW_H }}>
        {row.input && (
          <>
            {!row.input.multi && <Socket node={node.id} port={row.input.port} type={row.input.type} dir="in" wired={wired.has(row.input.port)} title={row.input.hint ? `${row.input.label}: ${row.input.hint}` : undefined} />}
            <span className="rs-row__label" title={row.input.hint ? `${row.input.label}: ${row.input.hint}` : row.input.label}>{row.input.label}</span>
            {row.input.required && !wired.has(row.input.port) && <span className="rs-row__need" title={`${row.input.label} is empty: this node does nothing until a ${row.input.type === 'image' ? 'picture' : row.input.type} is wired in`}>{socketHint(row.input.type)}</span>}
          </>
        )}
        {row.output && (
          <>
            <span className="rs-row__label rs-row__label--out" title={row.output.label}>{row.output.label}</span>
            <Socket node={node.id} port={row.output.port} type={row.output.type} dir="out" />
          </>
        )}
      </div>
    );
  }
  if (row.kind === 'more') {
    return (
      <button className="rs-row rs-row--more" data-nodrag data-more-row={node.id} style={{ top: row.y, height: ROW_H }} onClick={() => setShowAll(ed, node.id, !row.expanded)} title={row.expanded ? 'Show only the basic inputs again' : 'Open every input on the node (or drop a wire here to pick one)'}>
        {row.expanded ? 'Show fewer inputs' : `Show all inputs (${row.count} more)`}
      </button>
    );
  }
  if (row.kind === 'kind') {
    return (
      <div className="rs-row" style={{ top: row.y, height: ROW_H + 2 }}>
        <KindSelect node={node} />
      </div>
    );
  }
  if (row.kind === 'family') {
    return (
      <div className="rs-row" style={{ top: row.y, height: ROW_H + 2 }}>
        <FamilySelect node={node} />
      </div>
    );
  }
  if (row.kind === 'layers') {
    return (
      <div className="rs-row rs-row--layers" style={{ top: row.y, height: layersHeight(row.count) }}>
        <LayerList nodeId={node.id} port={row.port} type={row.type} variant="node" topFirst={row.topFirst} firstNote={row.firstNote} addLabel={row.addLabel} title={row.label} />
      </div>
    );
  }
  if (row.kind === 'hint') {
    return (
      <div className="rs-row rs-row--hint" style={{ top: row.y, height: 56 }}>
        <PaletteHint nodeId={node.id} compact />
      </div>
    );
  }
  if (row.kind === 'bundle') {
    const b = row.bundle;
    const isWired = wired.has(b.port);
    const isMotion = b.port === MOTION_PORT;
    const axes = isMotion ? '' : bundleAxes(b);
    return (
      <div className="rs-row rs-row--param rs-row--bundle" data-bundle-port={b.port} style={{ top: row.y, height: ROW_H }} title={isMotion ? 'One Motion wire sets Move and Rotate together. A wire on a single setting still wins for that one.' : `One vector wire sets ${b.label} ${axes.split('').join(', ')} together. A number wired into one of them still wins for that one.`}>
        <Socket node={node.id} port={b.port} type={isMotion ? 'motion' : 'vector'} dir="in" wired={isWired} />
        {isWired ? (
          <div className="rs-row__wired">
            <span>{b.label} <span className="rs-row__axes">{axes}</span></span>
            <Icon name="plug" size={12} />
          </div>
        ) : (
          <span className="rs-row__label">{b.label} <span className="rs-row__axes">{axes}</span></span>
        )}
      </div>
    );
  }
  return <ParamRowView row={row} node={node} isWired={row.socket !== null && wired.has(row.key)} />;
}

function ParamRowView({ row, node, isWired }: { row: ParamRow; node: NodeInstance; isWired: boolean }) {
  const { ed } = useApp();
  const p = row.def;
  if (row.stops && p.type === 'palette') {
    const colors = (node.params[row.key] ?? p.default) as number[][];
    return (
      <div className="rs-row rs-row--param rs-row--stops" data-param-key={row.key} style={{ top: row.y, height: stopsHeight(row.stops.count) }}>
        <StopRows node={node} paramKey={row.key} label={p.label ?? row.key} value={colors} prefix={row.stops.prefix} max={p.stopSockets?.max ?? 0} listSocket={row.socket} />
      </div>
    );
  }
  const label = p.label ?? row.key;
  const value = node.params[row.key] ?? p.absent ?? p.default;
  const set = (v: unknown) => ed.setParam(node.id, row.key, v);
  const def = defOf(ed.registry, node);
  const rate = def ? rateSwitch(def, node, row.key, () => ed.level.project) : null;
  let control: React.ReactNode;
  if (isWired || row.via) {
    control = (
      <div className={`rs-row__wired${isWired ? '' : ' is-via'}`} title={isWired ? (p.type === 'color' ? 'Driven by a connected color or picture (see the Inspector)' : 'Driven by a connected node') : row.via === 'visitor' ? 'Driven by the Visitor wire. Wire a number here to set this one yourself.' : 'Driven by the vector wire of this group. Wire a number here to set this one yourself.'}>
        <span>{label}</span>
        <Icon name="plug" size={12} />
      </div>
    );
  } else {
    switch (p.type) {
      case 'number':
        control = p.unit === 'cycles' ? <LoopSyncField label={label} rate={rate ? { perSecond: rate.perSecond, onSwitch: () => ed.setParams(node.id, rate.patch(!rate.perSecond) ?? {}, `rate:${node.id}:${row.key}:${!rate.perSecond}`) } : undefined} value={value as number} min={p.min} max={p.max} softMax={p.softMax} scrubSpan={p.scrubSpan} askKey={`${node.id}:${row.key}`} step={p.step} integer={p.integer} autoUnder={p.autoUnder} defaultValue={p.default} onChange={set} title={paramHintText(p)} /> : <NumberField label={label} value={value as number} min={p.min} max={p.max} softMax={p.softMax} scrubSpan={p.scrubSpan} askKey={`${node.id}:${row.key}`} step={p.step} unit={p.unit} integer={p.integer} autoUnder={p.autoUnder} defaultValue={p.default} onChange={set} title={paramHintText(p)} />;
        break;
      case 'bool':
        control = <CheckField label={label} value={!!value} onChange={set} title={paramHintText(p)} />;
        break;
      case 'enum':
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            <SelectField value={String(value)} options={p.options} onChange={set} label={label} title={paramHintText(p)} />
          </div>
        );
        break;
      case 'color':
        control = <ColorField label={label} value={value as [number, number, number, number]} onChange={set} />;
        break;
      case 'string':
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            {p.kind === 'font' ? <FontField value={String(value ?? '')} onChange={set} /> : p.kind === 'code' ? <span className="rs-row__label" title="Edit the code in the Inspector">{String(value ?? '').split('\n').length} lines · edit in Inspector</span> : <TextField value={String(value ?? '')} onChange={set} />}
          </div>
        );
        break;
      case 'vec2':
        control = p.range ? <RangeField compact nodeId={node.id} keyName={row.key} value={value as [number, number]} defaultValue={p.default} /> : <Vec2Field value={value as [number, number]} min={p.min} max={p.max} step={p.step} unit={p.unit} defaultValue={p.default} onChange={set} />;
        break;
      case 'palette': {
        const colors = (Array.isArray(value) ? value : []) as number[][];
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            <div className="rs-row__palette" title={`${colors.length} colors`}>
              {colors.slice(0, 16).map((c, i) => (
                <span key={i} style={{ background: hexOf(c) }} />
              ))}
            </div>
          </div>
        );
        break;
      }
      case 'curve':
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            <CurveField nodeId={node.id} keyName={row.key} label={label} value={value} min={p.min} max={p.max} axis={p.axis} />
          </div>
        );
        break;
      case 'device':
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            <DeviceField value={String(value ?? '')} kind={p.device} onChange={set} hint={false} />
          </div>
        );
        break;
      case 'assets': {
        const n = Array.isArray(value) ? value.length : 0;
        control = (
          <div className="rs-row__pair">
            <span className="rs-row__label" title={label}>{label}</span>
            <span className="rs-row__count rs-num">{n === 0 ? 'none' : `${n} file${n > 1 ? 's' : ''}`}</span>
          </div>
        );
        break;
      }
      default:
        control = null;
    }
  }
  return (
    <div className="rs-row rs-row--param" data-param-key={row.key} style={{ top: row.y, height: ROW_H }}>
      {row.socket && <Socket node={node.id} port={row.key} type={row.socket} dir="in" wired={isWired} pix={p.type === 'number' && !!p.perPixel} title={row.socket === 'color' ? colorSocketHint(p.type === 'color' && !!p.perPixel) : p.type === 'number' && p.perPixel ? 'A number, or a picture read pixel by pixel' : undefined} />}
      {control}
    </div>
  );
}
