import { describe, expect, it } from 'vitest';
import { endsBelow, lookedAt, skyOf, WorldsEnd, type Look, type Rgb } from '../../src/core/far-sky';

const WIDE = 64, NONE = [0, 0, 0, 0];
/** 14 rows: 0.1, 3, 8 and 18° over the horizon, then from 0.1 to 2° under it. */
const picture = (of: (row: number, column: number) => readonly number[]) => Array.from({ length: WIDE * 14 }, (_, i) => { const c = of(Math.floor(i / WIDE), i % WIDE); return c.length === 3 ? [...c, 255] : c; }).flat();
const BLACK = [0, 0, 0], SEA = [60, 110, 160], ROAD = [90, 90, 90];
/** What a look writes for this light, and back. */
const light = (byte: number) => { const v = (byte / 255) ** 2; return v / (1 - v); };

describe('is there nothing above the horizon', () => {
  it('the ground goes up to it, and above it everything is the same dark: yes', () => {
    expect(lookedAt(picture((y) => (y < 4 ? BLACK : SEA)))?.empty).toBe(true);
    expect(lookedAt(picture((y, x) => (y < 2 && x < 28 ? ROAD : y < 4 ? BLACK : SEA)))?.empty, 'towers in front of it').toBe(true);
    expect(lookedAt(picture((y) => (y < 9 ? BLACK : SEA)))?.empty, 'the sea ends a degree below it, seen from a low height').toBe(true);
  });
  it('a board in the dark, or a dungeon whose floor is lost in the dark: no', () => {
    expect(lookedAt(picture(() => BLACK))?.empty).toBe(false);
    expect(lookedAt(picture((y) => (y < 11 ? BLACK : ROAD)))?.empty).toBe(false);
    expect(lookedAt(picture((y, x) => (y > 3 && x < 40 ? ROAD : BLACK)))?.empty, 'its floor ends at the side').toBe(false);
  });
  it('a sky of the page, in one colour or in many: no', () => {
    expect(lookedAt(picture((y) => (y < 4 ? [120, 170, 220] : SEA)))?.empty).toBe(false);
    expect(lookedAt(picture((y, x) => (y < 4 ? [y * 2, x % 7, 12 + (x % 5)] : SEA)))?.empty, 'a night with stars and haze').toBe(false);
  });
  it('who looks at his feet, or up, says nothing', () => {
    expect(lookedAt(picture((y) => (y < 4 ? NONE : SEA)))).toBeNull();
    expect(lookedAt(picture((y) => (y < 4 ? BLACK : NONE)))).toBeNull();
  });
});

describe('the colour of the sky', () => {
  const HOUSE = [200, 80, 50];
  it('is the one where the ground meets the emptiness, not that of the houses before it', () => {
    const said = lookedAt(picture((y, x) => (y === 0 && x < 44 ? HOUSE : y < 4 ? BLACK : y === 4 ? (x < 44 ? HOUSE : x < 48 ? [250, 250, 240] : SEA) : ROAD)))!;
    said.color!.forEach((v, i) => { expect(v).toBeCloseTo(light(SEA[i]!), 5); });
  });
  it('nobody knows while houses hide the horizon', () => {
    expect(lookedAt(picture((y, x) => (y === 0 && x > 4 ? HOUSE : y < 4 ? BLACK : ROAD)))!.color).toBeNull();
  });
  it('a sea may end a little before the horizon, and the roofs that stick out over its edge are not it', () => {
    const said = lookedAt(picture((y, x) => (y < 4 ? BLACK : x < 40 ? HOUSE : y < 7 ? BLACK : SEA)))!;
    expect(said.empty).toBe(true);
    said.color!.forEach((v, i) => { expect(v).toBeCloseTo(light(SEA[i]!), 5); });
  });
  it('follows the ground when the sky there is our own, and houses are still no horizon', () => {
    const own = skyOf([light(110), light(140), light(180)]).horizon, byte = own.map((v) => Math.round(255 * Math.sqrt(v / (1 + v)))), NIGHT = [20, 30, 60];
    const said = lookedAt(picture((y, x) => (y === 0 ? (x < 40 ? HOUSE : byte.map((v) => v + (x % 3) - 1)) : y < 4 ? byte.map((v) => v - y) : y === 4 && x < 40 ? HOUSE : NIGHT)), own)!;
    expect(said.color![2]).toBeCloseTo(light(NIGHT[2]!), 5);
  });
  it('is a little lighter at the horizon, and no lamp', () => {
    const { horizon, zenith } = skyOf([0.2, 0.3, 0.4]);
    expect(horizon[2]).toBeCloseTo(0.5, 5);
    expect(zenith[2]).toBeCloseTo(0.34, 5);
    expect(Math.max(...skyOf([0.9, 0.95, 0.9]).horizon)).toBeLessThan(1);
    expect(skyOf([2, 2, 2] as Rgb).horizon, 'bright already').toEqual([2, 2, 2]);
  });
});

it('the picture of a page ends below the horizon, or it does not', () => {
  const rad = Math.PI / 180;
  expect(endsBelow(Math.sin(60 * rad), 25 * rad)).toBe(true);
  expect(endsBelow(Math.sin(26 * rad), 25 * rad), 'nearly in sight').toBe(false);
  expect(endsBelow(Math.sin(10 * rad), 25 * rad)).toBe(false);
  expect(endsBelow(0, 25 * rad)).toBe(false);
});

describe('the end of the world, out of several looks', () => {
  const HOUSES: Rgb[] = [[155, 125, 113], [125, 109, 112], [62, 65, 84], [175, 161, 151], [131, 103, 96]], SEA_: Rgb = [110, 149, 159];
  const look = (edge: Rgb[], around = 0.2): Look => ({ empty: true, color: null, edge, around: [around, around, around] });
  const many = (c: Rgb, n: number) => Array.from({ length: n }, (_, i) => c.map((v) => v + (i % 5)) as Rgb);
  const isSea = (c: Rgb | null) => c!.forEach((v, i) => { expect(Math.abs(v - light(SEA_[i]!))).toBeLessThan(0.06); });
  it('is what comes back in every direction, and not the houses of one street', () => {
    const end = new WorldsEnd();
    end.take(look(many(SEA_, 30)));
    for (const h of HOUSES) isSea(end.take(look([...many(h, 14), ...many(SEA_, 8)])));
  });
  it('gets dark with the world while houses hide it, and stays as it is in a street that is a little darker', () => {
    const end = new WorldsEnd(), day = end.take(look(many(SEA_, 30)))!;
    expect(end.take(look([], 0.15))).toEqual(day);
    expect(end.take(look([], 0.02))![2]).toBeLessThan(day[2]! * 0.2);
    expect(end.take(look(many([20, 30, 60], 10), 0.02))![2], 'seen again: the night itself').toBeCloseTo(light(62), 2);
  });
  it('is the ground all around when nobody has ever seen it, but not at once', () => {
    const end = new WorldsEnd();
    for (let i = 0; i < 7; i++) expect(end.take(look([]))).toBeNull();
    expect(end.take(look([]))).toEqual([0.2, 0.2, 0.2]);
  });
});
