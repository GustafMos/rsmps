import type { NodeInstance } from '../../engine/types';

/**
 * Keeps a Screen Touch pointed at the right room. A Screen Touch stores the ROOM of the wall it listens to (so its dropdown reads as a wall of
 * this project), and a wall's room can change: it is made a moment after the wall is added, and "Make a new room" replaces it. So:
 *  - a wall whose room changed from one room to another takes the Screen Touches that listened to the old one along;
 *  - a Screen Touch with no room at all, in a project with exactly one wall that has a room, listens to that wall (the dropdown shows it; it is
 *    never done to a Screen Touch that already has a room, and it changes nothing but that Screen Touch's own setting).
 * Pure: `last` is what each wall's room was the last time (wall node id -> room) and is updated here.
 */
export function touchRoomEdits(nodes: readonly NodeInstance[], last: Map<string, string>): { id: string; room: string }[] {
  const walls = nodes.filter((n) => n.type === 'screen-wall');
  const moved = new Map<string, string>();
  for (const w of walls) {
    const room = String(w.params.session ?? '');
    const was = last.get(w.id);
    if (was && room && was !== room) moved.set(was, room);
    if (room || !was) last.set(w.id, room); // a wall between two rooms keeps the old one in mind
  }
  for (const id of [...last.keys()]) if (!walls.some((w) => w.id === id)) last.delete(id);
  const withRoom = walls.filter((w) => String(w.params.session ?? ''));
  const only = withRoom.length === 1 && walls.length === 1 ? String(withRoom[0].params.session) : '';
  const edits: { id: string; room: string }[] = [];
  for (const t of nodes) {
    if (t.type !== 'screen-touch') continue;
    const room = String(t.params.room ?? '');
    const next = moved.get(room) ?? (!room ? only : '');
    if (next && next !== room) edits.push({ id: t.id, room: next });
  }
  return edits;
}
