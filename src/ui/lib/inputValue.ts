import { useEffect, useState } from 'react';
import type { GraphDoc } from '../../engine/types';
import { useApp, useEd } from '../store/context';

/** The wire that feeds `input` of a node: where it comes from, or null when nothing is wired. */
export const wireInto = (level: GraphDoc, nodeId: string, input: string): { node: string; port: string } | null => {
  const e = level.edges.find((x) => x.to.node === nodeId && x.to.port === input);
  return e ? { node: e.from.node, port: e.from.port } : null;
};

/** Dropdown options for a number that counts items: "1: Wheel", "2: Body". Empty when there is nothing to list. */
export const numberChoices = (names: readonly string[]): { value: string; label: string }[] => names.map((n, i) => ({ value: String(i + 1), label: `${i + 1}: ${n}` }));

/** What the number should show: a value past the last item picks the last one (as the node does). */
export const clampChoice = (value: number, count: number): string => String(Math.min(Math.max(1, Math.round(value) || 1), Math.max(1, count)));

/**
 * The value that arrives at `input` of a node, evaluated (never guessed) and re-read when the graph changes. Null while nothing is wired
 * or the wire cannot be read.
 */
export function useWiredValue(nodeId: string, input: string | null): unknown {
  const { io } = useApp();
  const level = useEd((s) => s.level);
  const graph = useEd((s) => s.graph);
  const path = useEd((s) => s.path);
  const [value, setValue] = useState<unknown>(null);
  const from = input ? wireInto(level, nodeId, input) : null;
  const key = from ? `${from.node}:${from.port}` : '';
  useEffect(() => {
    if (!from) {
      setValue(null);
      return;
    }
    let dead = false;
    const t = setTimeout(() => {
      io.evaluate(graph, [...path, from.node].join('/'), { port: from.port, seconds: io.player.getState().seconds, proxy: 1 })
        .then((v) => !dead && setValue(v))
        .catch(() => !dead && setValue(null));
    }, 150);
    return () => {
      dead = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, key]);
  return value;
}
