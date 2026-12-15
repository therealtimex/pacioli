/**
 * Task ga7 (Product/UX ga7 ask 3 S3-2; lead OK, team/task/ga7/
 * LEAD-S3-2-datefield.md): a date copied from a page carries the invisible
 * characters that keep it on one line (word joiners round its hyphens).
 * DateField drops U+2060, U+200B, U+FEFF and U+00AD before it reads the
 * text, typed or pasted; a paste is cleaned before maxlength (10) cuts it.
 * A date that's wrong once they're gone is still refused, in today's words.
 *
 * The invisible characters are built with String.fromCharCode, so none is
 * written into this file.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const field = path.resolve(__dirname, '../src/components/ui/DateField.vue');
const WJ = String.fromCharCode(0x2060);
const INVISIBLE = [0x2060, 0x200b, 0xfeff, 0x00ad].map((c) =>
  String.fromCharCode(c)
);
/** A date as copied from a page that keeps it whole. */
const copied = (d: string, mark = WJ) => d.replace(/-/g, `${mark}-${mark}`);

let session: typeof import('../src/lib/session') | null = null;
function signIn() {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(session.session, {
    role: 'approver',
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Stock Co.', currency: 'USD' },
  });
}

async function mountField() {
  const emitted: string[] = [];
  const m = await mountPage(field, {
    props: {
      id: 'ga7-df',
      modelValue: '2026-11-30',
      'onUpdate:modelValue': (v: string) => emitted.push(v),
    },
  });
  const input = () =>
    allNodes(m.root).find(
      (n) => n.tag === 'input' && n.props.type === 'text'
    ) as TestNode;
  const typeIn = async (value: string) => {
    (input().props.onInput as (e: unknown) => void)({ target: { value } });
    await settle(2);
  };
  const error = () => {
    const e = m.byTest('field-error')[0];
    return e ? textOf(e).replace(/\s+/g, ' ').trim() : null;
  };
  return { m, emitted, input, typeIn, error };
}

test('task ga7: a date copied with word joiners round its hyphens is read as the same date', async (t) => {
  signIn();
  const f = await mountField();
  try {
    t.equal(copied('2026-05-01').length, 14, 'as copied: 14 characters');
    await f.typeIn(copied('2026-05-01'));
    t.deepEqual(
      [f.emitted, f.error(), f.input().props.value],
      [['2026-05-01'], null, '2026-05-01'],
      'read as 2026-05-01, no refusal, the field shows it plainly'
    );
  } finally {
    f.m.unmount();
  }
});

test('task ga7: each of the four invisible characters is dropped', async (t) => {
  signIn();
  for (const [i, mark] of INVISIBLE.entries()) {
    const f = await mountField();
    try {
      await f.typeIn(copied('2026-06-30', mark));
      t.deepEqual(
        [f.emitted, f.error()],
        [['2026-06-30'], null],
        `U+${mark.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')} (${
          i + 1
        } of 4): dropped`
      );
    } finally {
      f.m.unmount();
    }
  }
});

test('task ga7: a date that is wrong once they are gone is still refused, in today’s words', async (t) => {
  signIn();
  const f = await mountField();
  try {
    await f.typeIn(copied('2026-02-30'));
    t.deepEqual(
      [f.emitted, f.error()],
      [[], translate('en', 'date.noSuchDay', { date: '2026-02-30' })],
      'no such day: said, nothing read'
    );
    await f.typeIn(`${copied('2026-13-45')}${WJ}`);
    t.deepEqual(
      [f.emitted, f.error()],
      [[], translate('en', 'date.noSuchDay', { date: '2026-13-45' })],
      'the same for a month that does not exist'
    );
    await f.typeIn(copied('30-06-2026'));
    t.deepEqual(
      [f.emitted, f.error()],
      [
        [],
        translate('en', 'date.format', {
          pattern: translate('en', 'date.placeholder'),
        }),
      ],
      'not the form: the form it wants'
    );
  } finally {
    f.m.unmount();
  }
});

test('task ga7: a paste is cleaned before maxlength cuts it; a plain paste is left to the browser', async (t) => {
  signIn();
  const f = await mountField();
  try {
    const paste = (raw: string, value: string, from: number, to: number) => {
      let prevented = false;
      (f.input().props.onPaste as (e: unknown) => void)({
        clipboardData: { getData: () => raw },
        preventDefault: () => (prevented = true),
        target: { value, selectionStart: from, selectionEnd: to },
      });
      return prevented;
    };
    t.equal(f.input().props.maxlength, '10', 'the field still holds 10');
    const cleaned = paste(copied('2026-05-01'), '2026-11-30', 0, 10);
    await settle(2);
    t.deepEqual(
      [cleaned, f.emitted, f.error()],
      [true, ['2026-05-01'], null],
      'over the whole field: the date, cleaned, read'
    );
    const plain = paste('2026-04-01', '2026-05-01', 0, 10);
    await settle(2);
    t.deepEqual(
      [plain, f.emitted],
      [false, ['2026-05-01']],
      'a plain paste: not touched here'
    );
  } finally {
    f.m.unmount();
  }
});

test('teardown: the field compiled here is forgotten', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
