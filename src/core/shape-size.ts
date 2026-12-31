import type { Box3, BufferGeometry, Sphere } from 'three';

type Row = { array?: ArrayLike<number> | null } | undefined;
/** A page may let go of the corners once the card has them, as the manual of three.js shows: `onUpload(function () { this.array = null; })`.
 * Three.js would fail on such a shape, and leave a size on it that says there is nothing. */
const gone = (row: Row): boolean => row?.array === null || row?.array?.length === 0;
export const cornersGone = (shape: BufferGeometry): boolean => gone(shape.attributes['position'] as Row) || !!(shape.morphAttributes?.position as Row[] | undefined)?.some(gone);

/** Null: nobody can tell any more. */
export function boxOf(shape: BufferGeometry): Box3 | null {
  if (!shape.boundingBox && !cornersGone(shape)) shape.computeBoundingBox();
  return shape.boundingBox;
}
export function ballOf(shape: BufferGeometry): Sphere | null {
  if (!shape.boundingSphere && !cornersGone(shape)) shape.computeBoundingSphere();
  return shape.boundingSphere;
}

/** Where only the ball is left, which three.js draws by: a box around it. Rather too big than too small. */
export function roomOf(shape: BufferGeometry): Pick<Box3, 'min' | 'max'> | null {
  const box = boxOf(shape), ball = box ? null : ballOf(shape);
  if (!ball) return box;
  const { center: c, radius: r } = ball;
  return { min: c.clone().addScalar(-r), max: c.clone().addScalar(r) };
}
