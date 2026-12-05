import { useCallback, useRef, useState, type DragEvent } from 'react';
import { moveToBin } from '../lib/mediaOrg';
import { useApp } from '../store/context';
import { RAIL_WIDTH, editOrg } from '../store/media';
import { MediaPanel } from './MediaPanel';
import { MediaRail } from './MediaRail';
import { OutputsSection } from './OutputsSection';
import './sidebar.css';

const ACCEPT = 'image/*,video/*,audio/*,.mid,.midi,.glb,.gltf,.vrm,.obj,.cube,.ply,.splat,.srt,.vtt';

/** Importing files into the library: a hidden file picker, drag-and-drop onto the panel, and a busy flag. Shared by the panel and the rail. */
function useMediaImport() {
  const app = useApp();
  const { io, ed } = app;
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const importFiles = useCallback(
    async (files: File[], bin: string | null = null) => {
      if (!files.length) return;
      setBusy(true);
      try {
        const infos = await io.library.add(files);
        if (bin) editOrg(app, (o) => moveToBin(o, infos.map((i) => i.id), bin));
        ed.toast(`Imported ${infos.length} file${infos.length === 1 ? '' : 's'}`, 'ok');
      } catch (err) {
        ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
      } finally {
        setBusy(false);
      }
    },
    [app, io, ed],
  );
  const pick = useCallback(() => fileIn.current?.click(), []);
  const drop = {
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) {
        e.preventDefault();
        setOver(true);
      }
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: DragEvent) => {
      setOver(false);
      if (e.dataTransfer.files.length) {
        e.preventDefault();
        e.stopPropagation();
        void importFiles(Array.from(e.dataTransfer.files));
      }
    },
  };
  const input = <input ref={fileIn} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { if (e.target.files) void importFiles(Array.from(e.target.files)); e.target.value = ''; }} />;
  return { busy, over, pick, importFiles, drop, input };
}

/** The media panel itself: what goes inside its frame (a column, a drawer, a tab or a pop-out window). Files dropped on it are imported. */
export function MediaContent({ outputs = false }: { outputs?: boolean }) {
  const m = useMediaImport();
  return (
    <div className={`rs-side${m.over ? ' is-drop' : ''}`} {...m.drop}>
      <section className="rs-side__sec rs-side__media">
        <MediaPanel busy={m.busy} pick={m.pick} importFiles={(f, b) => void m.importFiles(f, b)} />
      </section>
      {outputs && <OutputsSection />}
      {m.input}
    </div>
  );
}

/** Media folded to a slim rail at the left edge: one icon per kind of file, the Outputs button and import. Files dropped on it are imported. */
export function MediaRailColumn() {
  const m = useMediaImport();
  return (
    <aside className={`rs-left is-rail${m.over ? ' is-drop' : ''}`} style={{ width: RAIL_WIDTH }} {...m.drop}>
      <div className="rs-side">
        <MediaRail busy={m.busy} onImport={m.pick} />
      </div>
      {m.input}
    </aside>
  );
}

/**
 * The media panel filling a drawer (tablet) or a tab (phone), never the rail. On a phone there is no right column, so the Outputs list
 * rides under it (`outputs`); on a tablet Outputs sit under the Inspector instead.
 */
export function Sidebar({ outputs = false }: { fill?: boolean; outputs?: boolean } = {}) {
  return (
    <aside className="rs-left" style={{ width: '100%' }}>
      <MediaContent outputs={outputs} />
    </aside>
  );
}
