// Styles of today name colours as oklch(), oklab() or color(), and so do computed styles. Whoever wants to know how dark or how clear one is gets it as rgba() here.
const NAMED = /(oklch|oklab|lch|lab|color)\(([^()]*)\)/g;
const KEPT = 500;
const known = new Map<string, string>();

const linear = (c: number) => Math.sign(c) * (Math.abs(c) <= 0.04045 ? Math.abs(c) / 12.92 : ((Math.abs(c) + 0.055) / 1.055) ** 2.4);
const curved = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function fromOklab(l: number, a: number, b: number): number[] {
  const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3) as [number, number, number];
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
}

function fromLab(l: number, a: number, b: number): number[] {
  const y = (l + 16) / 116, back = (t: number) => (t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2);
  const [X, Y, Z] = [0.9642956 * back(y + a / 500), back(y), 0.8251046 * back(y - b / 200)] as const; // D50
  return [3.1341359 * X - 1.6173864 * Y - 0.4906619 * Z, -0.9787955 * X + 1.9162544 * Y + 0.0334427 * Z, 0.0719553 * X - 0.2289768 * Y + 1.4053861 * Z];
}

function plain(all: string, kind: string, inside: string): string {
  const [values = '', clear] = inside.split('/'), words = values.trim().split(/\s+/), space = kind === 'color' ? words.shift()! : '';
  const num = (s: string | undefined, whole = 1) => (!s || s === 'none' ? 0 : s.endsWith('%') ? (parseFloat(s) / 100) * whole : parseFloat(s));
  const [p, q, r] = [num(words[0], kind.startsWith('ok') || space ? 1 : 100), num(words[1]), num(words[2])], turn = (r * Math.PI) / 180;
  const light = kind === 'oklab' ? fromOklab(p, q, r) : kind === 'oklch' ? fromOklab(p, q * Math.cos(turn), q * Math.sin(turn))
    : kind === 'lab' ? fromLab(p, q, r) : kind === 'lch' ? fromLab(p, q * Math.cos(turn), q * Math.sin(turn))
    : space === 'srgb-linear' ? [p, q, r] : space === 'srgb' || space === 'display-p3' ? [p, q, r].map(linear) : null; // p3 is a little stronger: near enough for a plate
  if (!light || light.some(Number.isNaN)) return all;
  const rgb = light.map((c) => Math.round(Math.min(1, Math.max(0, curved(c))) * 255)).join(', '), a = clear === undefined ? 1 : Math.min(1, num(clear.trim()));
  return a < 1 ? `rgba(${rgb}, ${Math.round(a * 1000) / 1000})` : `rgb(${rgb})`;
}

/** The same colour or background with nothing but rgb() and rgba() in it, and without the space its gradients are mixed in. */
export function plainColors(css: string): string {
  if (!/(?:lab|lch|color)\(| in [a-z]/.test(css)) return css;
  let to = known.get(css);
  if (to === undefined) {
    to = css.replace(NAMED, plain).replace(/(gradient\([^,()]*?)\s*\bin [a-z0-9-]+(?: (?:shorter|longer|increasing|decreasing) hue)?\s*(?=,)/g, '$1').replace(/gradient\(\s*,\s*/g, 'gradient(');
    known.set(css, to);
    if (known.size > KEPT) known.delete(known.keys().next().value!);
  }
  return to;
}
