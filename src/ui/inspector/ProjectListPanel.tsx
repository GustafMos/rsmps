import { useEffect, useRef, useState } from 'react';
import { setParam } from '../../engine/graph';
import { MAX_SECTIONS, MAX_TITLE } from '../../engine/lib/page-blocks';
import {
  MAX_PICTURES, MAX_TAGS, MAX_TAG, addPictures, addProject, duplicateProject, movePicture, moveProject, patchProject, setSubject, readDrafts, removePicture, removeProject, writeDrafts,
  type ProjectDraft,
} from '../../engine/lib/project-list';
import type { Point } from '../../engine/lib/subject-points';
import type { AssetInfo, NodeInstance } from '../../engine/types';
import { TextField, Popover } from '../components/fields';
import { Icon } from '../components/Icon';
import { ACCEPT_ATTR, Thumb, fileMatches } from '../components/Thumb';
import { useApp, useAssets } from '../store/context';
import { ProjectFields } from './ProjectFields';
import './page-panel.css';

/** The inspector of a Project List: one card per project, one open at a time; words and pictures together. */
export function ProjectListPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const assets = useAssets();
  const [open, setOpen] = useState(-1);
  const list = readDrafts(node.params.items, node.params.pictures, node.params.subjects);
  const byId = new Map(assets.map((a) => [a.id, a]));

  /** Typing: only the words change, and the steps merge into one undo. */
  const type = (next: ProjectDraft[]) => ed.setParam(node.id, 'items', writeDrafts(next).items);
  /** Anything else: words, pictures and subjects together, one undo step. */
  const step = (next: ProjectDraft[]) => {
    const p = writeDrafts(next);
    ed.editLevel((g) => setParam(setParam(setParam(g, node.id, 'items', p.items), node.id, 'pictures', p.pictures), node.id, 'subjects', p.subjects));
  };
  const move = (i: number, by: number) => {
    setOpen(i + by);
    step(moveProject(list, i, by));
  };

  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Projects</div>
      <div className="rs-page">
        {list.map((d, i) => (
          <div key={i} className="rs-page__card" data-project>
            <button className="rs-btn rs-btn--ghost rs-projects__head" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
              {d.pictures.length > 0 && <Thumb asset={byId.get(d.pictures[0])} size={32} />}
              <span className="rs-projects__name">{i + 1}. {d.title || 'Untitled'}</span>
              <span className="rs-insp__hint">{d.pictures.length === 1 ? '1 picture' : `${d.pictures.length} pictures`}</span>
            </button>
            {open === i && (
              <>
                <div className="rs-page__head rs-projects__tools">
                  <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === 0} aria-label="Move project up" title="Move up" onClick={() => move(i, -1)}><Icon name="chevronDown" size={14} className="rs-page__up" /></button>
                  <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === list.length - 1} aria-label="Move project down" title="Move down" onClick={() => move(i, 1)}><Icon name="chevronDown" size={14} /></button>
                  <button className="rs-btn" disabled={list.length >= MAX_SECTIONS} onClick={() => { setOpen(i + 1); step(duplicateProject(list, i)); }}>Duplicate</button>
                  <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={list.length <= 1} aria-label="Remove project" title="Remove" onClick={() => { setOpen(-1); step(removeProject(list, i)); }}><Icon name="trash" size={14} /></button>
                </div>
                <Pictures draft={d} add={(ids) => step(addPictures(list, i, ids))} remove={(k) => step(removePicture(list, i, k))} shift={(k, by) => step(movePicture(list, i, k, by))} aim={(k, at) => step(setSubject(list, i, k, at))} />
                <ProjectFields item={d} patch={(p) => type(patchProject(list, i, p))} step={(p) => step(patchProject(list, i, p))} />
                <TextField large value={d.tags} placeholder="Tags, with commas: Film, Edit" onChange={(v) => type(patchProject(list, i, { tags: v.slice(0, MAX_TAGS * MAX_TAG) }))} />
              </>
            )}
          </div>
        ))}
        <button className="rs-btn rs-page__open" disabled={list.length >= MAX_SECTIONS} onClick={() => { setOpen(list.length); step(addProject(list).map((d, k) => (k === list.length ? { ...d, title: `Project ${k + 1}`.slice(0, MAX_TITLE) } : d))); }}><Icon name="plus" size={14} /> Project</button>
      </div>
    </div>
  );
}

/** The pictures of one project: add from files or the library; tap one to say where its subject is, to move or to remove it. */
function Pictures({ draft, add, remove, shift, aim }: { draft: ProjectDraft; add(ids: string[]): void; remove(k: number): void; shift(k: number, by: number): void; aim(k: number, at: Point | null): void }) {
  const { io, ed } = useApp();
  const assets = useAssets();
  const byId = new Map(assets.map((a) => [a.id, a]));
  const fileIn = useRef<HTMLInputElement>(null);
  const libBtn = useRef<HTMLButtonElement>(null);
  const [lib, setLib] = useState(false);
  const [picked, setPicked] = useState(-1);
  const [busy, setBusy] = useState(false);
  const candidates = assets.filter((a) => a.kind === 'image' || a.kind === 'video');
  const k = picked < draft.pictures.length ? picked : -1;

  const addFiles = async (files: FileList | null) => {
    const good = Array.from(files ?? []).filter((f) => fileMatches(f, 'image-video'));
    if (!good.length) {
      ed.toast('Choose pictures or videos.', 'error');
      return;
    }
    setBusy(true);
    try {
      add((await io.library.add(good)).map((a) => a.id));
    } catch (err) {
      ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rs-projects__pics" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}>
      {draft.pictures.length > 0 && (
        <div className="rs-projects__grid">
          {draft.pictures.map((id, n) => (
            <button key={`${id}:${n}`} className={`rs-projects__pic${n === k ? ' is-on' : ''}`} aria-pressed={n === k} aria-label={`Picture ${n + 1}`} onClick={() => setPicked(n === k ? -1 : n)}>
              <Thumb asset={byId.get(id)} size={56} />
            </button>
          ))}
        </div>
      )}
      {k >= 0 && <SubjectPick asset={byId.get(draft.pictures[k])} at={draft.subjects[k] ?? null} set={(at) => aim(k, at)} />}
      {k >= 0 && (
        <div className="rs-page__head rs-projects__tools">
          <button className="rs-btn" disabled={k === 0} onClick={() => { shift(k, -1); setPicked(k - 1); }}>Earlier</button>
          <button className="rs-btn" disabled={k === draft.pictures.length - 1} onClick={() => { shift(k, 1); setPicked(k + 1); }}>Later</button>
          <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove picture" title="Remove picture" onClick={() => { setPicked(-1); remove(k); }}><Icon name="trash" size={14} /></button>
        </div>
      )}
      <div className="rs-page__head rs-projects__tools">
        <button className="rs-btn" disabled={busy || draft.pictures.length >= MAX_PICTURES} onClick={() => fileIn.current?.click()}><Icon name="plus" size={14} /> Pictures</button>
        <button ref={libBtn} className="rs-btn" disabled={!candidates.length || draft.pictures.length >= MAX_PICTURES} title="Pick from the media library" onClick={() => setLib((o) => !o)}>Library</button>
      </div>
      <input ref={fileIn} type="file" hidden multiple accept={ACCEPT_ATTR['image-video']} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
      {lib && (
        <Popover anchor={libBtn.current} onClose={() => setLib(false)} width={260}>
          <div className="rs-assets__lib">
            {candidates.map((a) => (
              <button key={a.id} className="rs-assets__libitem" title={a.name} onClick={() => add([a.id])}>
                <Thumb asset={a} size={48} />
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

const STEP: Record<string, Point> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] };

/** One picture, large: a tap (or the arrow keys) says where its subject is. Every crop and every flight into the picture keeps to that point. */
function SubjectPick({ asset, at, set }: { asset: AssetInfo | undefined; at: Point | null; set(at: Point | null): void }) {
  const { io } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const id = asset?.id;
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (id) io.library.thumbnail(id).then((u) => live && setUrl(u)).catch(() => undefined);
    return () => { live = false; };
  }, [io, id]);
  if (!url) return null;
  const place = (x: number, y: number) => set([x, y].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000) as Point);
  return (
    <>
      <button
        className="rs-projects__subject"
        aria-label={at ? `Subject at ${Math.round(at[0] * 100)}% across, ${Math.round(at[1] * 100)}% down` : 'Subject not set'}
        onClick={(e) => {
          if (!e.detail) return; // Enter and Space: the arrow keys move it
          const r = e.currentTarget.getBoundingClientRect();
          place((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
        }}
        onKeyDown={(e) => {
          const d = STEP[e.key];
          if (!d) return;
          e.preventDefault();
          place((at?.[0] ?? 0.5) + d[0], (at?.[1] ?? 0.5) + d[1]);
        }}
      >
        <img src={url} alt="" draggable={false} />
        {at && <span className="rs-projects__dot" style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }} />}
      </button>
      <div className="rs-page__head rs-projects__tools">
        <span className="rs-insp__hint rs-projects__name">{at ? 'Tap to move the point.' : 'Tap the main person or thing.'}</span>
        {at && <button className="rs-btn rs-btn--ghost" onClick={() => set(null)}>Clear</button>}
      </div>
    </>
  );
}
