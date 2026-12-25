/** What a room has to show, fetched from the host: wall pictures, figures, the face, the screen's picture and the painted title. */
import type { Host, NodeGpu, RoomValue } from '../../types';
import { heldPicture, mippedNamed, paintedTexture, setOf, type Picture, type RoomPictures } from './render';
import { titleBox, type Shape } from './sets';
import { paintTitle } from './title';
import { mod } from './camera';
import { SIDES } from './sides';

export interface LoadOptions {
  seconds: number;
  /** Wait for the pictures; false: take what is here (the host fetches the rest and says when). */
  wait: boolean;
  /** Which wall picture the screen shows; null = none needed. */
  screen: number | null;
  /** A picture the host has let go stays as it was last shown, instead of going missing. */
  hold?: boolean;
}

export async function loadRoom(gpu: NodeGpu, host: Host, room: RoomValue, shape: Shape, o: LoadOptions): Promise<RoomPictures> {
  const data = room.data;
  const frame = async (id: string, side: number): Promise<{ tex: Picture['tex'] | null; aspect: number } | null> => {
    const info = host.assetInfo(id);
    if (!info || !info.width || !info.height) return null;
    const image = !o.wait && host.assetFrameNow ? host.assetFrameNow(id, side) : await host.assetFrame(id, o.seconds, side);
    const moving = info.kind === 'video' ? `|${Math.round(o.seconds * 30)}` : '';
    const name = `${id}|${side}`;
    const tex = image ? mippedNamed(gpu, name, `asset ${id}|${host.assetVersion?.(id) ?? 0}${moving}`, image) : o.hold ? heldPicture(gpu, name) : null;
    return { tex, aspect: info.width / info.height };
  };
  const full = (p: { tex: Picture['tex'] | null; aspect: number } | null): Picture | null => (p?.tex ? { tex: p.tex, aspect: p.aspect } : null);

  const list = data.pictures.assets;
  const walls: (Picture | null)[] = [];
  if (list.length) for (let i = 0; i < data.pictures.spots.length; i++) walls.push(full(await frame(list[mod(data.pictures.first + i, list.length)], SIDES.wall)));
  const figures: RoomPictures['figures'] = [];
  const used = new Set(data.figures.spots.map((s) => s.picture - 1));
  for (let i = 0; i < data.figures.assets.length; i++) figures.push(used.has(i) ? await frame(data.figures.assets[i], SIDES.figure) : null);
  const face = data.face ? await frame(data.face.asset, SIDES.face) : null;
  const screen = o.screen !== null && list.length ? full(await frame(list[mod(o.screen, list.length)], SIDES.screen)) : null;

  let title: Picture | null = null;
  if (data.title.text.trim() && host.rasterizeText) {
    const families: string[] = [];
    for (const id of data.title.fonts.slice(0, 2)) families.push((await host.fontFamily?.([id])) ?? '');
    const face1 = families[0] ? `"${families[0]}", sans-serif` : 'sans-serif';
    const face2 = families[1] ? `"${families[1]}", sans-serif` : 'sans-serif';
    const box = titleBox(data.title.at, setOf(gpu, room, shape).built);
    const raster = host.rasterizeText.bind(host);
    title = paintedTexture(gpu, `title ${room.key}|${box.maxW.toFixed(2)}x${box.maxH.toFixed(2)}|${face1}|${face2}`, () =>
      paintTitle(raster, { ...data.title, font: face1, secondFont: face2, weight: families[0] ? 400 : 800 }, box.maxW, box.maxH),
    );
  }
  return { walls, figures, face, title, screen };
}
