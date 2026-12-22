import { describe, expect, it } from 'vitest';
import { RecipeError, runRecipe } from './index';

describe('building kit', () => {
  it('makes each piece, standing where its line says', () => {
    for (const text of ['window 1 1.4', 'window 1 1.4 arch=1 shutters=1', 'window 1 1.4 glass=1', 'door 1 2.2 arch=1', 'roof gable 4 3 1 overhang=0.2', 'roof hip 4 3 1', 'roof flat 4 3 0.3', 'stairs 5 2 1 2', 'awning 3 1 0.5 stripes=6 odd=1', 'railing 3 1', 'bricks 4 2']) expect(runRecipe(text).mesh.f.length, text).toBeGreaterThan(3);
  });
  it('leaves the openings of a wall open', () => {
    const faces = (text: string) => runRecipe(text).mesh.f.length;
    expect(faces('wall 4 3 0.3')).toBe(6);
    expect(faces('wall 4 3 0.3 0,1.5 1,1')).toBe(4 * 6);
  });
  it('keeps a recipe that used a kit word as its own name', () => {
    expect(runRecipe('wall = box 1 1 1\nwall | at 0 1 0').mesh.f.length).toBe(6);
  });
  it('says how a piece is written', () => {
    expect(() => runRecipe('roof 4 3 1')).toThrow(RecipeError);
    expect(() => runRecipe('window 1')).toThrow(/window w h/);
  });
});
