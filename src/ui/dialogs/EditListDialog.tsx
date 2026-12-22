import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime, normalizeEdit } from '../../engine/lib/media-edit';
import { readEditList } from '../../io/edit-lists';
import { Icon } from '../components/Icon';
import { CheckField } from '../components/fields';
import { NumberField } from '../components/NumberField';
import { chooseTimeline, prepareEditList } from '../lib/edit-list-import';
import { IMPORT_ACCEPT } from '../sidebar/pickImport';
import { useApp, useEd } from '../store/context';
import { Dialog } from './Dialog';
import { takeEditLists } from './openEditList';

/** "Import edit list": what the list holds, which of its files are there, and what will not come across. */
export function EditListDialog() {
  const open = useEd((s) => s.editList);
  // a new file starts over (frame rate, tick)
  return open ? <EditListBody key={`${open.name} ${open.text.length}`} {...open} /> : null;
}

function EditListBody({ name, text, target }: { name: string; text: string; target?: string }) {
  const app = useApp();
  const { ed, io } = app;
  const projectFps = useEd((s) => s.graph.project.fps);
  const level = useEd((s) => s.level);
  const selection = useEd((s) => s.selection);
  const [rate, setRate] = useState(projectFps);
  const [tick, setTick] = useState<boolean | null>(null);
  const [media, setMedia] = useState(() => io.library.list());
  useEffect(() => {
    const read = () => setMedia([...io.library.list()]);
    read();
    return io.library.subscribe(read);
  }, [io]);
  const file = useRef<HTMLInputElement>(null);
  const list = useMemo(() => readEditList(text, name, { fps: rate }), [text, name, rate]);
  const prepared = useMemo(() => prepareEditList(list, media), [list, media]);

  const timeline = level.nodes.find((n) => n.id === chooseTimeline(level, selection, target));
  const empty = !timeline || normalizeEdit(timeline.params.edit).clips.length === 0;
  const fps = Math.min(120, Math.max(1, Math.round(list.fps ?? rate)));
  const differs = fps !== projectFps;
  const setFps = differs && (tick ?? empty);
  const missing = prepared.missing.length;

  const close = () => ed.openDialog(null);
  const add = async (files: File[]) => {
    if (!files.length || (await takeEditLists(app, files, target))) return;
    try {
      await io.library.add(files);
    } catch (err) {
      ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  return (
    <Dialog
      title="Import edit list"
      onClose={close}
      width={480}
      footer={
        <button className="rs-btn rs-btn--primary rs-eli__go" disabled={!prepared.clips.length} onClick={() => ed.importEditList(list, { target, fps: setFps ? fps : undefined })}>
          {missing ? `Import without ${missing} ${missing === 1 ? 'file' : 'files'}` : 'Import'}
        </button>
      }
    >
      <div
        className="rs-eli"
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          e.stopPropagation();
          void add(Array.from(e.dataTransfer.files));
        }}
      >
        <div>
          <div className="rs-eli__title">{list.title || name}</div>
          <div className="rs-eli__sum rs-num">{prepared.count} {prepared.count === 1 ? 'clip' : 'clips'} · {prepared.files.length} {prepared.files.length === 1 ? 'file' : 'files'} · {formatTime(prepared.length)} · {list.format}</div>
        </div>
        {list.format === 'EDL' && (
          <div className="rs-eli__rate" title="An EDL does not say its frame rate. Give the rate of the edit it came from.">
            <NumberField label="Frame rate" min={1} max={120} step={0.01} unit="fps" value={rate} defaultValue={projectFps} onChange={setRate} />
          </div>
        )}
        {prepared.files.length > 0 && (
          <ul className="rs-eli__files" aria-label="Files the edit needs">
            {prepared.files.map((f) => (
              <li key={f.source.key} className={f.media ? undefined : 'is-missing'}>
                <span className="rs-eli__mark">{f.media ? <Icon name="check" size={14} /> : null}</span>
                <span className="rs-eli__name" title={f.source.name}>{f.source.name}</span>
                <span className="rs-eli__state">{!f.media ? 'missing' : f.media.name === f.source.name ? 'found' : f.media.name}</span>
              </li>
            ))}
          </ul>
        )}
        {missing > 0 && (
          <>
            <button className="rs-btn rs-eli__add" onClick={() => file.current?.click()}><Icon name="plus" size={14} /> Add media files…</button>
            <input ref={file} type="file" multiple accept={IMPORT_ACCEPT} hidden onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void add(files);
            }} />
          </>
        )}
        {differs && <div className="rs-eli__tick"><CheckField value={setFps} onChange={setTick} label={`Set the project to ${fps} FPS`} /></div>}
        {prepared.notes.length > 0 && (
          <div>
            <div className="rs-caps">Changed or left out</div>
            <ul className="rs-eli__notes">{prepared.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
