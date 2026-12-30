/**
 * Issue 277: the CIT return says above its figures that the books show losses
 * of earlier years, once, and in the reader's language.
 */
import path from 'path';
import test from 'tape';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';
import { session } from '../src/lib/session';
import { mountPage, textOf } from './sfc';

const LOSSES = {
  code: 'CIT_EARLIER_LOSSES',
  message: 'for the agent',
  words: { en: 'Losses (en).', vi: 'Lỗ (vi).', pl: 'Straty (pl).' },
  rules: [
    { en: 'All of it (en).', vi: 'Hết (vi).', pl: 'Całość (pl).' },
    { en: 'Last (en).', vi: 'Cuối (vi).', pl: 'Ostatnia (pl).' },
  ],
};
const mount = (props: Record<string, unknown>) =>
  mountPage(path.resolve(__dirname, '../src/components/CitReturnSheet.vue'), {
    props,
  });

test('277: the losses are said once, with the result', async (t) => {
  const before = session.lang;
  const ret = {
    ...CIT_RETURN_PAYABLE,
    issues: [...CIT_RETURN_PAYABLE.issues, LOSSES],
  };
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const page = await mount({ ret });
    const words = textOf(page.root);
    t.equal(
      textOf(page.one('cit-return-earlier-losses')!).trim(),
      [LOSSES.words, ...LOSSES.rules].map((w) => w[lang]).join('')
    );
    t.equal(words.split(LOSSES.words[lang]).length, 2, `${lang}: once`);
    t.notOk(words.includes(LOSSES.message), 'not the agent’s');
    t.ok(
      words.indexOf(LOSSES.words[lang]) < words.indexOf('[A1]'),
      'above the figures'
    );
    page.unmount();
  }
  session.lang = before;
  const { rules, ...older } = LOSSES;
  const old = await mount({ ret: { ...ret, issues: [older] } });
  t.equal(
    textOf(old.one('cit-return-earlier-losses')!).trim(),
    LOSSES.words[before],
    `an answer without the ${rules.length} lines`
  );
  old.unmount();
  for (const props of [
    { ret: CIT_RETURN_PAYABLE },
    { ret, comparison: true },
  ]) {
    const page = await mount(props);
    t.equal(page.one('cit-return-earlier-losses'), null, 'not here');
    page.unmount();
  }
  t.end();
});

test('277: a loss year says more only when it may be exempt', async (t) => {
  const before = session.lang;
  const rule = { en: 'If (en).', vi: 'Nếu (vi).', pl: 'Jeśli (pl).' };
  const lossOf = async (rules?: unknown[]) => {
    const page = await mount({
      ret: {
        ...CIT_RETURN_PAYABLE,
        loss: '40000000.00',
        issues: [{ code: 'CIT_LOSS_YEAR', message: 'for the agent', rules }],
      },
    });
    const words = textOf(page.one('cit-return-loss')!).trim();
    page.unmount();
    return words;
  };
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const plain = await lossOf([]);
    t.ok(plain.includes('[C2]'), `${lang}: asks about exempt income`);
    t.equal(await lossOf(), plain, 'an older answer has no rules');
    t.equal(await lossOf([rule]), `${plain} ${rule[lang]}`);
  }
  session.lang = before;
  t.end();
});
