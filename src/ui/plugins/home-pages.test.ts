import { describe, expect, it } from 'vitest';
import { homePages } from './home-pages';

describe('homePages', () => {
  const pages = [{ packId: 'a', id: 'a/main' }, { packId: 'a', id: 'a/editor' }, { packId: 'b', id: 'b/main' }];
  it('gives each pack its first page, only where the graph holds a node of the pack', () => {
    expect(homePages(pages, [{ type: 'a/map' }, { type: 'noise' }]).map((p) => p.id)).toEqual(['a/main']);
    expect(homePages(pages, [{ type: 'noise' }, { type: 'ab/x' }])).toEqual([]);
  });
});
