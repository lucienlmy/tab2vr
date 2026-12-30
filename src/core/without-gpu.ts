// Some pages keep the scenes of three.js and draw them with a WebGPU renderer of their own, behind the same functions. Such a picture can't be
// taken to a headset when its camera isn't found in what the graphics card is told. But a page like that has usually another way: where the
// browser has no WebGPU it draws with three.js itself, with WebGL. So the page opens again without WebGPU, when the player asks for VR.
import type { Log } from './log';

type Win = Window & typeof globalThis;
/** `seen`: it draws with a renderer of its own; `works`: without WebGPU it has gone on with WebGL; `needs`: it has not. */
type Known = 'seen' | 'works' | 'needs';
type Turn = 'try' | 'tried' | 'works';

const PAGE = 'tab2vr.withoutGpu', TAB = 'tab2vr.withoutGpu.now';

export const OPENS_AGAIN = 'This game draws in a way that can\'t go into VR, but it may have another one: press Enter VR, and the page opens again (save your game first)';

export class WithoutGpu {
  /** The page doesn't get WebGPU now. */
  readonly on: boolean;
  /** The player has just asked for VR, and that has opened the page again. */
  readonly asked: boolean;

  /** Before the page asks for its graphics card. */
  constructor(private readonly win: Win, private readonly log: Log) {
    const turn = this.tab as Turn | null;
    if (turn === 'tried') { // opened again by the player after a page that never drew: it gets everything back
      this.tab = null;
      this.known = 'needs';
      log.info('without WebGPU the page has not drawn: it gets it back');
    }
    this.on = turn === 'try' || turn === 'works';
    this.asked = turn === 'try';
    if (!this.on) return;
    if (turn === 'try') this.tab = 'tried';
    log.info('the page gets no WebGPU: with it, its picture can\'t go into VR');
    const proto = (win as unknown as { GPU?: { prototype: { requestAdapter(): Promise<null> } } }).GPU?.prototype;
    if (proto) proto.requestAdapter = async () => null;
  }

  /** The page draws the scenes of three.js with WebGPU of its own. */
  seen(): void { if (!this.known) this.known = 'seen'; }

  /** The page has a renderer with WebGL. */
  drawsWithGl(): void {
    if (!this.on || this.tab === 'works') return;
    this.tab = 'works';
    this.known = 'works';
  }

  /** Is opening it again worth a try? `draws`: the page draws with WebGPU at the moment. */
  helps(draws: boolean): boolean { return draws && !this.on && (this.known === 'seen' || this.known === 'works'); }

  openAgain(): void {
    this.tab = 'try';
    if (this.tab !== 'try') return this.log.info('the page has no storage: it can\'t be opened again without WebGPU');
    this.log.info('the page opens again without WebGPU');
    this.win.location.reload();
  }

  private get known(): Known | null { return this.read('localStorage', PAGE) as Known | null; }
  private set known(v: Known) { this.write('localStorage', PAGE, v); }
  private get tab(): Turn | null { return this.read('sessionStorage', TAB) as Turn | null; }
  private set tab(v: Turn | null) { this.write('sessionStorage', TAB, v); }

  /** One site may have several games. */
  private read(kind: 'localStorage' | 'sessionStorage', key: string): string | null { try { return this.win[kind].getItem(this.name(key)); } catch { return null; } }
  private write(kind: 'localStorage' | 'sessionStorage', key: string, v: string | null): void {
    try { if (v === null) this.win[kind].removeItem(this.name(key)); else this.win[kind].setItem(this.name(key), v); } catch { /* a page without storage */ }
  }
  private name(key: string): string { return key + ':' + this.win.location.pathname; }
}
