/**
 * The runtime of an exported web game: the engine, the media and the Player in lean mode, without the editor. `loadGame` puts a game
 * (game.json and its media) into a library; `startRuntime` boots the GPU and plays it into a canvas.
 */
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { setLightDevice } from '../engine/lib/device-class';
import { lightBrowser } from '../ui/responsive/deviceDefaults';
import { Gpu, createBrowserDevice } from '../engine/gpu/gpu';
import { registerBuiltins } from '../engine/nodes';
import { createAudioBridge } from '../io/audio-bridge';
import { readGameControl } from '../io/game-input';
import { EvalGate } from '../io/gate';
import { Library } from '../io/library';
import { PlayerImpl } from '../io/player';
import { PathRouter } from '../io/picture-tap';
import { SignalRouter } from '../io/signals';
import { parseGameFile, type GameFile } from '../io/web-game';

export interface Runtime {
  game: GameFile;
  player: PlayerImpl;
  library: Library;
  gpu: Gpu;
}

const MIME_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', glb: 'model/gltf-binary' };
const mimeOf = (name: string, given?: string): string => given || MIME_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] || '';

/** Read game.json and every media file it lists, relative to `base`, into `library`. */
export async function loadGame(base: string, library: Library, fetcher: typeof fetch = fetch): Promise<GameFile> {
  const res = await fetcher(new URL('game.json', base).href);
  if (!res.ok) throw new Error('The game file (game.json) is missing next to this page.');
  const game = parseGameFile(await res.text());
  const blobOf = async (path: string, name: string, type?: string): Promise<File> => {
    const r = await fetcher(new URL(path, base).href);
    if (!r.ok) throw new Error(`A file of the game is missing: ${path}`);
    return new File([await r.arrayBuffer()], name, { type: mimeOf(path, type) });
  };
  for (const a of game.assets) {
    if (a.frames?.length) {
      const frames = await Promise.all(a.frames.map((p) => blobOf(p, p.split('/').pop() ?? 'frame.png')));
      library.loadKnown(a.info, frames[0]!, frames);
    } else if (a.file) library.loadKnown(a.info, await blobOf(a.file, a.info.name, a.type));
  }
  return game;
}

export interface RuntimeOptions {
  /**
   * When time runs on past the project length instead of following Loop. 'always' (default, games): the clock never wraps.
   * 'without-loop' (live wallpaper): a project with Loop on keeps looping, one with Loop off runs on.
   */
  runOn?: 'always' | 'without-loop';
}

/** The pieces the Player needs (a small copy of createIo: no projects, no phone link, no models, no exporter). */
export async function startRuntime(canvas: HTMLCanvasElement, base: string, options: RuntimeOptions = {}): Promise<Runtime> {
  const device = await createBrowserDevice();
  const gpu = new Gpu(device);
  const registry = new Registry();
  registerBuiltins(registry);
  const library = new Library(gpu);
  setLightDevice(lightBrowser());
  const engine = new Engine(gpu, registry, library);
  library.onInvalidate = () => engine.clear();
  const gate = new EvalGate(engine);
  const audio = createAudioBridge();
  const router = new SignalRouter();
  router.live = (id, name) => audio.signal(id, name);
  router.game = readGameControl;
  library.signals = router;
  const paths = new PathRouter();
  paths.live = (id, path) => audio.setPath(id, path);
  library.paths = paths;
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, paths });
  library.liveNow = () => player.nowSeconds();
  router.onExportEnd = () => player.invalidate();
  library.subscribe(() => player.invalidate());
  void device.lost.then((info) => player.deviceLost(info.message || info.reason || 'The graphics device was lost.'));

  const game = await loadGame(base, library);
  engine.resetState();
  player.setCanvas(canvas);
  player.setRunOn(options.runOn === 'without-loop' ? !game.graph.project.loop : true);
  player.setLean(true);
  player.setView({ graph: game.graph, node: game.output, item: 0, itemCount: 1, activeOutput: game.output });
  return { game, player, library, gpu };
}
