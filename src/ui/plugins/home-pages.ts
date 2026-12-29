/** Of the pages installed packs add, the ones that belong to this project: each pack's first page, when the graph holds a node of the pack. */
export function homePages<T extends { packId: string }>(pages: readonly T[], nodes: readonly { type: string }[]): T[] {
  const seen = new Set<string>();
  return pages.filter((p) => {
    if (seen.has(p.packId)) return false;
    seen.add(p.packId);
    return nodes.some((n) => n.type.startsWith(`${p.packId}/`));
  });
}
