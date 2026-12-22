import { bestQualityGraph } from '../../engine/lib/work-mode';
import { batchCount, enabledOutputs, outputNodes } from '../../engine/graph';
import { CheckField } from '../components/fields';
import { NumberField } from '../components/NumberField';
import { useState } from 'react';
import { useApp, useEd } from '../store/context';
import { isGameProject } from '../store/editor';
import { frameSize, hasFrameParams } from '../viewer/FrameControl';
import { KIND_SHORT, describeOutput, hasKind, kindOptions } from '../lib/outputInfo';
import { describeExportSound } from '../lib/exportSound';
import { needsFfmpeg } from '../../io/export-codecs';
import { loopsOf } from '../../io/util';
import { webGameLiveNodes } from '../../io/web-game';
import { ffmpegInstalled, useAddons } from './AddonsSection';
import { Dialog } from './Dialog';

/** Export dialog. The per-output checkboxes ARE the outputs' `enabled` param, so the choice lives in the project. */
export function ExportDialog() {
  const { io, ed } = useApp();
  const graph = useEd((s) => s.graph);
  const item = useEd((s) => s.item);
  const projectId = useEd((s) => s.activeProject);
  const outputs = outputNodes(graph, io.registry);
  const enabled = enabledOutputs(graph, io.registry);
  const count = batchCount(graph, io.registry);
  const prefs = ed.exportPrefs(projectId);
  const items = count > 1 ? prefs.items : 'current';
  const addons = useAddons(io);
  const usesFfmpeg = (o: (typeof outputs)[number]) => ['auto', 'video'].includes(String(o.params.kind ?? 'auto')) && needsFfmpeg(String(o.params.codec ?? ''));
  const missingFfmpeg = enabled.filter(usesFfmpeg);
  const canInstall = io.addons.supported;
  const loops = loopsOf(graph.project);
  const passSeconds = Math.max(1, Math.round(graph.project.duration * graph.project.fps)) / graph.project.fps;
  const keepsOnePass = enabled.some((o) => ['sequence', 'spritesheet'].includes(String(o.params.kind ?? 'auto')));
  const loopNote = loops <= 1
    ? 'Plays the timeline once.'
    : `Videos and sound play the ${Number(passSeconds.toFixed(2))} s timeline ${loops} times: ${Number((passSeconds * loops).toFixed(2))} s in total.${keepsOnePass ? ' Image sequences and sprite sheets keep one pass only.' : ''}`;
  const sound = describeExportSound(graph, io.registry, (id) => io.library.assetInfo(id), item);
  // Sound goes into video files only: say what it will be when a video is among the enabled outputs.
  const pictureOuts = enabled.filter((o) => Object.values(io.registry.get(o.type)?.inputs ?? {}).some((i) => (i as { type: string }).type === 'image'));
  const exportsVideo = pictureOuts.some((o) => o.params.kind === 'video') || (pictureOuts.some((o) => String(o.params.kind ?? 'auto') === 'auto') && (sound.kind !== 'none' || sound.unheard));

  const isGame = useEd((s) => isGameProject(s, io.registry));
  const liveNodes = isGame ? webGameLiveNodes(graph, io.registry) : [];
  const [webBusy, setWebBusy] = useState(false);
  const [webNote, setWebNote] = useState<string | null>(null);
  const exportWeb = async () => {
    setWebBusy(true);
    setWebNote(null);
    const problem = await ed.exportWebGame();
    setWebBusy(false);
    if (problem) setWebNote(problem);
    else ed.openDialog(null);
  };

  const quality = prefs.renderQuality;
  const bestChanges = quality === 'high' ? bestQualityGraph(graph, io.registry).changes : [];

  const start = () => {
    ed.openDialog(null);
    void ed.runExport([], items, prefs.zip);
  };

  return (
    <Dialog
      title="Export"
      onClose={() => ed.openDialog(null)}
      footer={
        <>
          <button className="rs-btn" onClick={() => ed.openDialog(null)}>Close</button>
          <button className="rs-btn rs-btn--primary" onClick={start} disabled={enabled.length === 0}>
            Export {enabled.length} output{enabled.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      {isGame && (
        <div className="rs-dlg__sec">
          <span className="rs-caps">Web game</span>
          <p className="rs-dlg__note">Packs this game into one .zip that anyone can play in a browser: upload it to itch.io as an HTML5 game, or put the unzipped folder on any web site. Only the pictures and sounds the game uses go in. Fonts installed on your own computer are not included.</p>
          {liveNodes.length > 0 && <p className="rs-dlg__note" role="note">Heads up: {liveNodes.join(', ')} need a camera, microphone, web address or AI model, so they will not work in the exported game.</p>}
          <div className="rs-dlg__row">
            <button className="rs-btn rs-btn--primary" onClick={() => void exportWeb()} disabled={webBusy}>{webBusy ? 'Packing the game…' : 'Web game (.zip)'}</button>
          </div>
          {webNote && <p className="rs-dlg__note" role="alert">{webNote}</p>}
        </div>
      )}
      {outputs.length === 0 ? (
        <p className="rs-dlg__note">There is no Output node in this graph. Add one (Shift+A → Output) and connect your result to it.</p>
      ) : (
        <>
          <div className="rs-dlg__sec">
            <div className="rs-dlg__row">
              <span className="rs-caps">Outputs to export</span>
              <span className="rs-dlg__spacer" />
              <button className="rs-btn rs-btn--ghost" onClick={() => outputs.forEach((o) => ed.setParam(o.id, 'enabled', true))}>All on</button>
              <button className="rs-btn rs-btn--ghost" onClick={() => outputs.forEach((o) => ed.setParam(o.id, 'enabled', false))}>All off</button>
            </div>
            <div className="rs-dlg__list">
              {outputs.map((o) => {
                const def = io.registry.get(o.type);
                const fs = hasFrameParams(def) ? frameSize(graph.project, o) : null;
                const px = Number(o.params.pixelSize ?? 1);
                return (
                  <div key={o.id} className="rs-exp__row">
                    <CheckField value={o.params.enabled !== false} onChange={(v) => ed.setParam(o.id, 'enabled', v)} label={o.label || def?.title || o.type} />
                    {def && hasKind(def) && <select className="rs-select rs-side__kind" value={String(o.params.kind ?? 'auto')} aria-label="Export type" onChange={(e) => ed.setParam(o.id, 'kind', e.target.value)}>{kindOptions(def).map((k) => <option key={k.value} value={k.value}>{KIND_SHORT[k.value] ?? k.label}</option>)}</select>}
                    <span className="rs-exp__info rs-num">
                      {def ? describeOutput(def, o, graph.project) : ''}
                      {usesFfmpeg(o) && <span className="rs-ffmpeg-tag">needs FFmpeg</span>}
                      {fs ? '' : ''}
                      {px > 1 ? ` · pixel ${px}×` : ''}
                      {o.bypass ? ' · bypassed' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          {missingFfmpeg.length > 0 && !ffmpegInstalled(addons) && (
            <div className="rs-exp__ffmpeg" role="alert">
              {canInstall ? (
                <>
                  <span>{missingFfmpeg.map((o) => o.label || io.registry.get(o.type)?.title || o.type).join(', ')} uses a video format that needs FFmpeg, which is not set up yet.</span>
                  <button className="rs-btn" onClick={() => ed.openDialog('plugins')}>Install FFmpeg…</button>
                </>
              ) : (
                <span>{missingFfmpeg.map((o) => o.label || io.registry.get(o.type)?.title || o.type).join(', ')} uses a video format that needs the desktop app, or the free command-line tool (docs/CLI.md). Pick another video codec to export here.</span>
              )}
            </div>
          )}
          {exportsVideo && (
            <div className="rs-dlg__sec">
              <span className="rs-caps">Sound in the video</span>
              <p className="rs-dlg__note">{sound.text}</p>
              {sound.unheard && (
                <div className="rs-dlg__row">
                  <button className="rs-btn" onClick={() => { if (ed.ensureAudioOutput()) void io.player.enableAudio().catch(() => undefined); }}>
                    Add an Audio Output for it
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="rs-dlg__sec">
            <span className="rs-caps">Render quality</span>
            <div className="rs-dlg__seg">
              <button className={`rs-btn${quality === 'proxy' ? ' is-on' : ''}`} onClick={() => ed.setExportPrefs(projectId, { renderQuality: 'proxy' })}>Proxy (fast check)</button>
              <button className={`rs-btn${quality === 'high' ? ' is-on' : ''}`} onClick={() => ed.setExportPrefs(projectId, { renderQuality: 'high' })}>High quality</button>
            </div>
            {quality === 'proxy' ? (
              <p className="rs-dlg__note">Half resolution inside, uses your caches and current settings. Good for checking timing. The file still has the full size.</p>
            ) : bestChanges.length === 0 ? (
              <p className="rs-dlg__note">Everything is already at its best settings.</p>
            ) : (
              <>
                <p className="rs-dlg__note">For this render only, nothing in your project changes:</p>
                <ul className="rs-exp__changes">
                  {bestChanges.map((c) => <li key={c.nodeId}><strong>{c.title}</strong>: {c.text}</li>)}
                </ul>
              </>
            )}
          </div>
          <div className="rs-dlg__sec">
            <span className="rs-caps">What to render</span>
            <div className="rs-dlg__seg">
              <button className={`rs-btn${items === 'current' ? ' is-on' : ''}`} onClick={() => ed.setExportPrefs(projectId, { items: 'current' })}>Current item{count > 1 ? ` (${item + 1})` : ''}</button>
              <button className={`rs-btn${items === 'all' ? ' is-on' : ''}`} disabled={count < 2} onClick={() => ed.setExportPrefs(projectId, { items: 'all' })}>Whole batch{count > 1 ? ` (${count})` : ''}</button>
            </div>
            <div className="rs-exp__loops"><NumberField label="Loops" value={loops} min={1} max={100} integer unit="cycles" defaultValue={1} title="How many times the timeline plays in an exported video or sound file" onChange={(v) => ed.setProject({ loops: v })} /></div>
            <p className="rs-dlg__note">{loopNote}</p>
            <CheckField value={prefs.zip} onChange={(v) => ed.setExportPrefs(projectId, { zip: v })} label="Pack into a ZIP when there is more than one file" />
            <p className="rs-dlg__note">These choices are remembered for this project.</p>
          </div>
        </>
      )}
    </Dialog>
  );
}
