import { expect, test, type Page } from '@playwright/test';
import { BACK } from '../../src/core/way-back';
import { enterVr, xrFrames } from './helpers';

// What the panel says while there is no VR: why, and what to do.
const said = (page: Page) => page.locator('.bar span');
const enter = (page: Page) => page.getByRole('button', { name: 'Enter VR' });

async function open(page: Page, url: string, headset = true): Promise<void> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  if (!headset) await page.addInitScript(() => { (navigator.xr as unknown as { isSessionSupported(): Promise<boolean> }).isSessionSupported = () => Promise.resolve(false); });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(url);
}

for (const [engine, text] of [['unity', 'made with Unity'], ['babylon', 'made with Babylon.js'], ['unknown', 'other than three.js'], ['worker', 'in the background']] as const) {
  test(`a page of another engine says so: ${engine}`, async ({ page }) => {
    await open(page, '/other.html?engine=' + engine);
    await expect(said(page)).toContainText(text, { timeout: 12_000 });
    await expect(said(page)).toBeVisible();
    expect(await said(page).evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight), 'the whole text can be read').toBe(true);
    await expect(enter(page)).toBeDisabled();
  });
}

test('a page that has only looked whether there is WebGL may still load three.js', async ({ page }) => {
  await open(page, '/other.html?engine=asked');
  await page.waitForTimeout(8000);
  await expect(said(page)).toContainText('No 3D scene on this page yet');
});

test('a page without 3D says what is needed', async ({ page }) => {
  await open(page, '/other.html');
  await expect(said(page)).toContainText('No 3D scene on this page yet');
  await expect(enter(page), 'a world may still come').toBeEnabled();
});

/** As in a browser: no VR without a press of the player just before. */
const strict = (page: Page) => page.evaluate(() => {
  // The questions of a test count as presses for the browser, so the presses are counted here.
  let pressed = -Infinity;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, (e) => { if (e.isTrusted) pressed = performance.now(); }, true);
  Object.defineProperty(navigator, 'userActivation', { value: { get isActive() { return performance.now() - pressed < 5000; } } });
  const xr = navigator.xr!, ask = xr.requestSession.bind(xr), w = window as unknown as { __asks: number };
  w.__asks = 0;
  xr.requestSession = ((...a: Parameters<typeof ask>) => { w.__asks++; return navigator.userActivation.isActive ? ask(...a) : Promise.reject(new DOMException('no press', 'SecurityError')); }) as typeof ask;
});
const inVr = (page: Page) => page.evaluate(() => window.__tab2vr.presenting);

test('VR asked for on a form with a name opens with the press that starts the game', async ({ page }) => {
  await open(page, '/form.html?after=1500');
  await strict(page);
  await enter(page).click();
  await expect(said(page)).toContainText('VR will open when the 3D world is there');
  await page.getByPlaceholder('Your name').click();
  await page.keyboard.type('Den');
  expect(await inVr(page)).toBe(false);
  await page.keyboard.press('Enter');
  await expect.poll(() => inVr(page), { timeout: 20_000 }).toBe(true);
  expect(await page.evaluate(() => [(window as unknown as { __player: string }).__player, (window as unknown as { __asks: number }).__asks])).toEqual(['Den', 1]);
});

test('a world that comes long after the last press waits for the next one', async ({ page }) => {
  await open(page, '/form.html?after=7000');
  await strict(page);
  await enter(page).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(said(page)).toContainText('click anywhere to open VR', { timeout: 25_000 });
  expect(await inVr(page)).toBe(false);
  await page.mouse.click(300, 300);
  await expect.poll(() => inVr(page)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBe(1);
});

for (const by of ['Enter', 'Play']) test(`a world that comes behind the form does not cut the name short, ${by} opens VR`, async ({ page }) => {
  await open(page, '/form.html?behind=2500');
  await strict(page);
  await enter(page).click();
  await page.getByPlaceholder('Your name').click();
  await page.keyboard.type('De');
  await expect(said(page)).toContainText('The 3D world is there', { timeout: 20_000 });
  await page.keyboard.type('nis', { delay: 400 });
  await page.waitForTimeout(500);
  const asks = () => page.evaluate(() => (window as unknown as { __asks: number }).__asks);
  expect([await inVr(page), await asks()]).toEqual([false, 0]);
  if (by === 'Enter') await page.keyboard.press('Enter'); else await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => inVr(page)).toBe(true);
  expect([await page.evaluate(() => (window as unknown as { __player: string }).__player), await asks()]).toEqual(['Denis', 1]);
});

test('a world that is there already opens with a key, too', async ({ page }) => {
  await open(page, '/form.html?after=7000');
  await strict(page);
  await enter(page).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(said(page)).toContainText('click anywhere to open VR', { timeout: 25_000 });
  expect(await inVr(page)).toBe(false);
  await page.keyboard.press('Space');
  await expect.poll(() => inVr(page)).toBe(true);
});

test('VR asked for early can be taken back', async ({ page }) => {
  await open(page, '/form.html');
  await enter(page).click();
  await page.waitForTimeout(1100); // the second press of a double click does not count
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(said(page)).toContainText('No 3D scene on this page yet');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(said(page)).toHaveText('Ready: press Enter VR and put on the headset', { timeout: 20_000 });
  expect(await inVr(page)).toBe(false);
});

test('a game that is ready says what to press', async ({ page }) => {
  await open(page, '/');
  await expect(said(page)).toHaveText('Ready: press Enter VR and put on the headset');
  await expect(said(page), 'only when somebody asks: the row is over the game').toBeHidden();
  await enter(page).hover();
  await expect(said(page)).toBeVisible();
  await expect(enter(page)).toBeEnabled();
});

test('a game that can\'t be drawn in VR: out of the black, with a reason', async ({ page }) => {
  await open(page, '/');
  await expect(enter(page)).toBeEnabled();
  await page.evaluate(() => { (window.__tab2vr as unknown as { recenterIfAsked(): void }).recenterIfAsked = () => { throw new Error('test'); }; });
  await enter(page).click();
  await expect(said(page)).toContainText('can\'t draw this game', { timeout: 15_000 });
  await expect(enter(page)).toBeEnabled();
});

test('no headset: known before the press, and forgotten when it is connected', async ({ page }) => {
  await open(page, '/', false);
  await expect(said(page)).toContainText('No headset found: connect it');
  await page.evaluate(() => {
    (navigator.xr as unknown as { isSessionSupported(): Promise<boolean> }).isSessionSupported = () => Promise.resolve(true);
    window.dispatchEvent(new Event('focus'));
  });
  await expect(said(page)).toContainText('Ready');
});

for (const [name, message, text] of [['InvalidStateError', 'There is already an active, immersive XRSession.', 'VR is busy'], ['NotAllowedError', 'denied', 'allow VR for this site']] as const) {
  test(`the browser refuses with ${name}: the reason stays on the panel`, async ({ page }) => {
    await open(page, '/');
    await expect(enter(page)).toBeEnabled();
    await page.evaluate(([n, m]) => { navigator.xr!.requestSession = () => Promise.reject(new DOMException(m, n)); }, [name, message] as const);
    await enter(page).click();
    await expect(said(page)).toContainText(text);
    await page.waitForTimeout(1200); // the panel is written anew twice a second
    await expect(said(page)).toContainText(text);
    await expect(enter(page)).toBeEnabled();
  });
}

test('the diagnostics tell why, and not who', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin }).catch(() => {});
  await open(page, '/other.html?engine=unity&token=abcdefghijklmnop');
  await expect(said(page)).toContainText('made with Unity', { timeout: 12_000 });
  await page.evaluate(() => {
    window.__tab2vr.log.info('failed: https://a.example/me?mail=den@example.com');
    (window as unknown as { __copied: string }).__copied = '';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as unknown as { __copied: string }).__copied = t; } } });
  });
  await enter(page).hover({ force: true });
  await page.getByRole('button', { name: 'Copy diagnostics' }).click();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string }).__copied);
  const report = JSON.parse(copied) as { start: { other: { name: string }; says: string } };
  expect(report.start.other.name).toBe('Unity');
  expect(report.start.says).toContain('made with Unity');
  expect(copied).not.toMatch(/abcdefghijklmnop|den@/);
});

test('it may start on a page that is already there', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/other.html');
  await page.addScriptTag({ path: 'dist/tab2vr.user.js' });
  await expect(page.locator('tab2vr-panel')).toHaveCount(1);
  expect(await page.evaluate(() => typeof (window as unknown as { __tab2vr?: object }).__tab2vr)).toBe('object');
  expect(errors).toEqual([]);
});

const inside = (page: Page) => page.frames().find((f) => f.parentFrame() === page.mainFrame());
const framesInside = (page: Page) => inside(page)?.evaluate(() => (window.__tab2vr?.presenting ? window.__tab2vr.frameStats.frames : 0)).catch(() => 0) ?? 0;

test('a game that opens another page stays in VR, with nothing pressed: also when that page goes on, or loads itself again', async ({ page }) => {
  await open(page, '/');
  await enterVr(page);
  await page.evaluate(() => {
    Object.assign(window, { first: true });
    new AudioContext();
    document.querySelector('canvas')!.addEventListener('webglcontextlost', () => location.reload());
    location.href = '/?race=1';
  });
  await expect.poll(() => framesInside(page), { timeout: 20_000 }).toBeGreaterThan(10);
  expect(page.url()).toContain('race=1');
  const old = await page.evaluate(() => window.__fixture!.frames);
  for (const go of [() => { location.href = '/?race=2'; }, () => { location.reload(); }, () => { top!.location.href = '/?race=3'; }]) {
    await inside(page)!.evaluate(() => { Object.assign(window, { seen: true }); });
    await inside(page)!.evaluate(go).catch(() => {});
    await expect.poll(() => inside(page)?.evaluate(() => !('seen' in window)).catch(() => false)).toBe(true);
    await expect.poll(() => framesInside(page), { timeout: 20_000 }).toBeGreaterThan(10);
  }
  expect(page.url()).toContain('race=3');
  const late = await inside(page)!.evaluate(() => new Promise<number>((done) => { requestAnimationFrame((time) => done(time - performance.now())); }));
  expect(Math.abs(late), 'the time of a frame is by the clock of the page that gets it').toBeLessThan(1000);
  await inside(page)!.evaluate(() => { addEventListener('pointerdown', () => { Object.assign(window, { sound: new AudioContext() }); }, { once: true }); });
  await page.evaluate(() => { window.__xrDevice.controllers.right!.updateButtonValue('trigger', 1); });
  await expect.poll(() => inside(page)!.evaluate(() => (window as unknown as { sound?: AudioContext }).sound?.state), 'the trigger starts the sound').toBe('running');
  expect(await page.evaluate(() => 'first' in window), 'the tab has not changed its page').toBe(true);
  expect(await page.evaluate(() => window.__fixture!.frames), 'the first page stands still').toBeLessThanOrEqual(old + 1);
  await inside(page)!.evaluate(() => window.__tab2vr.exit());
  await expect.poll(() => page.evaluate(() => window.__tab2vr.presenting)).toBe(false);
  await inside(page)!.getByRole('button', { name: 'Enter VR' }).click();
  await expect.poll(() => framesInside(page)).toBeGreaterThan(10);
});

test('a page that looks into every frame as soon as it is there, as cookie banners do: the next page goes on in VR all the same', async ({ page }) => {
  await open(page, '/');
  await enterVr(page);
  await page.evaluate(() => {
    new MutationObserver(() => { for (const f of document.querySelectorAll('iframe')) void f.contentWindow!.document; }).observe(document, { childList: true, subtree: true });
    location.href = '/?race=1';
    void document.querySelector('iframe')?.contentWindow!.document;
  });
  await expect.poll(() => framesInside(page), { timeout: 20_000 }).toBeGreaterThan(10);
  expect(page.url()).toContain('race=1');
});

test('outside VR the page changes as ever', async ({ page }) => {
  await open(page, '/');
  await page.evaluate(() => { location.href = '/?race=1'; });
  await expect(said(page)).toHaveText('Ready: press Enter VR and put on the headset');
  expect(inside(page)).toBeUndefined();
});

for (const how of ['with a header', 'with an error']) test(`a page that may not open in a frame, the site says so ${how}: one press there goes back into VR, and only for a player who was in VR`, async ({ page }) => {
  await page.route(/race=/, async (route) => {
    const request = route.request();
    if (how === 'with an error') return request.isNavigationRequest() && request.frame().parentFrame() ? route.fulfill({ status: 403, contentType: 'text/html', body: '<h1>403 Forbidden</h1>' }) : route.fallback();
    const r = await route.fetch();
    await route.fulfill({ response: r, headers: { ...r.headers(), 'x-frame-options': 'DENY' } });
  });
  await open(page, '/');
  await enterVr(page);
  await page.evaluate(() => { location.href = '/?race=1'; });
  await expect(said(page)).toHaveText(BACK);
  await expect(said(page)).toBeVisible();
  await page.mouse.click(400, 400);
  await expect.poll(() => xrFrames(page)).toBeGreaterThan(10);
  await page.evaluate(() => window.__tab2vr.exit());
  await page.waitForTimeout(500);
  await page.evaluate(() => { location.href = '/?race=2'; });
  await expect(said(page)).toHaveText('Ready: press Enter VR and put on the headset');
  await page.mouse.click(400, 400);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__tab2vr.presenting)).toBe(false);
});
