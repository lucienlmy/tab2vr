/** Rows of things with the same corners, as three.js r172 draws them: they share one shape, and only what is another one than for the last row is told. */
export function rowsOn(gl: Record<string, unknown>, heard: boolean) {
  const shape = {}, places = [{ name: 'row 0' }, { name: 'row 1' }], ARRAY = 0x8892;
  const card = { buffer: null as { name: string } | null, shape: null as object | null, reads: null as { name: string } | null };
  const call = (n: string, ...a: unknown[]): unknown => (gl[n] as (...a: unknown[]) => unknown)(...a);
  const under = (n: string, f: (...a: never[]) => unknown): void => { (gl.under as Record<string, unknown>)[n] = f; };
  const stood: Array<string | undefined> = [];
  under('createVertexArray', () => shape);
  under('bindVertexArray', (s: object | null) => { card.shape = s; });
  under('bindBuffer', (t: number, b: { name: string } | null) => { if (t === ARRAY) card.buffer = b; });
  under('vertexAttribPointer', () => { if (card.shape === shape) card.reads = card.buffer; });
  under('drawElementsInstanced', () => { stood.push(card.shape === shape ? card.reads?.name : 'no shape'); });
  under('getVertexAttrib', (_: number, n: number) => (n === 0x889f ? card.reads : 0));
  under('getVertexAttribOffset', () => 0);
  let last: object | null = null;
  const tell = (i: number): void => { last = places[i]!; call('bindBuffer', ARRAY, last); call('vertexAttribPointer', 0, 4, 5126, false, 64, 0); };
  if (heard) call('createVertexArray');
  else { card.reads = places[1]!; last = card.reads; } // it was there before anybody listened
  const rows = {
    order: [0, 1], stood, now: () => card.reads?.name,
    draw(): void { for (const i of rows.order) { call('bindVertexArray', shape); if (last !== places[i]) tell(i); (gl.count as () => void)(); call('drawElementsInstanced', 4, 36, 5123, 0, 67); } call('bindVertexArray', null); },
  };
  return rows;
}
