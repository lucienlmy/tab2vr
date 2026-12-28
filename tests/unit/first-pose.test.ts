import { expect, it } from 'vitest';
import { FirstPose } from '../../src/core/first-pose';

const head = (yaw = 0, x = 0, emulatedPosition = false) => {
  const a = (yaw * Math.PI) / 360;
  return { emulatedPosition, transform: { position: { x, y: 1.6, z: 0 }, orientation: { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) } } };
};
type Head = ReturnType<typeof head> | null;

/** A session whose front is set in its third frame. `steps`: ms since the frame before, the pose, whether the page is seen. Gives the frames in which the front was asked again. */
function run(steps: readonly (readonly [number, Head, string?])[]): { again: number[]; settled: number | null } {
  const p = new FirstPose(), again: number[] = [];
  let now = 0;
  for (const [i, [ms, pose, seen = 'visible']] of steps.entries()) {
    const asks = p.step(now += ms, seen, pose);
    if (asks) again.push(i + 1);
    if (i === 2 || asks) p.asked(false);
    if (p.settled) return { again, settled: i + 1 };
  }
  return { again, settled: null };
}
const many = (n: number, ms: number, pose: (i: number) => Head, seen?: string) => Array.from({ length: n }, (_, i) => [ms, pose(i), seen] as const);

it('a player who looks around while the world loads keeps his front, however slow it is', () => {
  for (const ms of [14, 100, 300, 1500]) {
    const turn = Math.min(40, ms * 0.2); // 200° in a second
    expect(run([...many(3, ms, () => head()), ...many(6, ms, (i) => head((i + 1) * turn, i * 0.02)), ...many(20, 14, () => head(6 * turn, 0.1))]).again, `${ms} ms`).toEqual([]);
  }
});

it('one long stop, and he has turned meanwhile', () => {
  expect(run([...many(5, 14, () => head()), [4000, head(90)], ...many(20, 14, () => head(90))])).toEqual({ again: [], settled: 14 });
});

it('a made-up pose is made good soon, said to be made up or not', () => {
  for (const [n, guess] of [[12, true], [6, false]] as const) expect(run([...many(n, 14, () => head(120, 1, guess)), ...many(20, 14, () => head())]).again, String(guess)).toEqual([n + 3]);
});

it('and just as well while the world loads', () => {
  expect(run([...many(6, 300, () => head(120, 1, true)), ...many(20, 300, () => head())]).again).toEqual([9]);
});

it('a guess, by the word of the headset, is made good at any speed, also one that is not far off', () => {
  for (const ms of [14, 100, 300, 1500]) expect(run([...many(6, ms, () => head(30, 0, true)), ...many(20, ms, () => head())]).again, `${ms} ms`).toEqual([9]);
});

it('he turns while the headset still guesses, and keeps his front when it knows', () => {
  for (const ms of [14, 100, 300, 1500]) {
    const turn = Math.min(40, ms * 0.2);
    expect(run([...many(3, ms, () => head(0, 0, true)), ...many(20, ms, (i) => head((i + 1) * turn, 0, i < 3))]).again, `${ms} ms`).toEqual([]);
  }
});

it('from the floor to the height of the head: however long the frame took', () => {
  const floor = head(); floor.transform.position.y = 0;
  for (const ms of [14, 300, 3000]) expect(run([...many(6, ms, () => floor), ...many(20, ms, () => head())]).again, `${ms} ms`).toEqual([9]);
});

it('an old pose after a stop', () => {
  expect(run([[14, head()], [3000, head()], ...many(20, 14, () => head(12))]).again).toEqual([5]);
});

it('the page is not seen at first, or the head is not known', () => {
  for (const [pose, seen] of [[head(70), 'hidden'], [head(70), 'visible-blurred']] as const) expect(run([...many(9, 14, () => pose, seen), ...many(20, 14, () => head())]).again, seen).toEqual([12]);
  expect(run([...many(4, 14, () => head(70)), ...many(5, 14, () => null), ...many(20, 14, () => head())]).again).toEqual([12]);
});

it('some headsets only ever guess: he who turns there keeps his front too', () => {
  expect(run(many(500, 14, (i) => head(i, 0, true)))).toEqual({ again: [], settled: 180 });
});
