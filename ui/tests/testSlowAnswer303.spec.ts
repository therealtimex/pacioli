/** Issue 303: the page says why an answer takes long, and only then. */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { askPatiently, slowAnswer } from '../src/lib/slowAnswer';

const later = (ms: number) => new Promise<void>((d) => setTimeout(d, ms));

test('303: an answer that waits behind a large batch', async (t) => {
  const real = globalThis.setTimeout;
  const looks: (() => void)[] = [];
  // Two seconds are over when the spec says so.
  globalThis.setTimeout = ((f: () => void, ms: number) =>
    ms === 2000 ? looks.push(f) : real(f, ms)) as typeof setTimeout;
  const pass = async () => {
    looks.splice(0).forEach((f) => f());
    await later(5);
  };
  let busy = false;
  const ask = () => {
    let answer = () => undefined as void;
    const done = askPatiently(
      () => new Promise((ok) => (answer = () => ok({} as Response))),
      () => Promise.resolve(busy)
    );
    return () => (answer(), done);
  };
  const first = ask();
  t.equal(slowAnswer.busy, false, 'nothing at first');
  await pass();
  t.equal(slowAnswer.busy, false, 'slow, but not because of a batch');
  busy = true;
  await pass();
  t.equal(slowAnswer.busy, true, 'it looks again');
  const second = ask();
  t.equal(looks.length, 1, 'and asks only after two seconds');
  await pass();
  await first();
  t.equal(slowAnswer.busy, true, 'another one still waits');
  await second();
  t.equal(slowAnswer.busy, false, 'gone with the last answer');
  // The answer comes while the page still asks why it takes so long.
  let say = (_: boolean) => undefined as void;
  let answer = () => undefined as void;
  const third = askPatiently(
    () => new Promise((ok) => (answer = () => ok({} as Response))),
    () => new Promise((ok) => (say = ok))
  );
  await pass();
  answer();
  await third;
  say(true);
  await later(5);
  t.equal(slowAnswer.busy, false, 'not said once the answer is there');
  const failing = askPatiently(
    () => later(20).then(() => Promise.reject(new Error('away'))),
    () => Promise.resolve(true)
  );
  await pass();
  t.equal(slowAnswer.busy, true);
  t.equal(await failing.catch((e: Error) => e.message), 'away');
  t.equal(slowAnswer.busy, false, 'also after one that failed');
  globalThis.setTimeout = real;
});

test('303: the band hides nothing that can be pressed', (t) => {
  const css = (f: string) =>
    fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  const band = css('components/BusyBand.vue');
  t.ok(band.includes("useBandHeight('--busy-band')"), 'its height is known');
  t.ok(/\.busy-band p \{[^}]*pointer-events: auto;/.test(band), 'a tap stays');
  t.ok(
    /\.shell-main \{[^}]*padding-bottom: var\(--busy-band\);/.test(
      css('components/AppShell.vue')
    ),
    'the page gets as much room at its end'
  );
  for (const f of ['components/till/PayBar.vue', 'pages/VndRates.vue'])
    t.ok(/^  bottom: var\(--busy-band\);/m.test(css(f)), `${f}: held above it`);
  t.end();
});
