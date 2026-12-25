/**
 * Issue 298, second head: the contractors that changed after a return's last
 * day to file, and a bill in the bank list whose supplier was named too late.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { CONTRACTOR_NOW, NOT_BY_BANK } from '../gallery/sample/notByBank';
import {
  VAT_RETURN_CONTRACTORS_LATE,
  VAT_RETURN_OCTOBER,
} from '../gallery/sample/vatReturn';
import { day } from '../src/lib/format';
import { session, t as say } from '../src/lib/session';
import { loadSfc } from './sfc';

const load = (name: string) =>
  loadSfc(
    path.resolve(__dirname, `../src/components/${name}.vue`)
  ) as DefineComponent;
const Sheet = load('VatReturnSheet');
const Bank = load('NotByBankNotice');

async function shown(of: DefineComponent, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(of, props) });
  app.component('RouterLink', {
    setup:
      (_: unknown, { slots }) =>
      () =>
        h('a', slots.default?.()),
  });
  return (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
}

/** In each language, as the owner reads it. */
async function each(check: (lang: 'en' | 'vi' | 'pl') => Promise<void>) {
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      await check(lang);
    }
  } finally {
    session.lang = before;
  }
}

test('issue 298: who changed, and the lines on that day and now', async (t) => {
  const ret = VAT_RETURN_CONTRACTORS_LATE;
  const words = {
    en: ['added: ', 'taken off: ', 'other terms: '],
    vi: ['thêm: ', 'bỏ: ', 'đổi điều khoản: '],
    pl: ['dodano: ', 'usunięto: ', 'inne warunki: '],
  };
  await each(async (lang) => {
    const text = await shown(Sheet, { ret });
    const [added, off, terms] = words[lang];
    t.ok(
      text.includes(
        `${added}Sample Studio Ltd, Sample Cloud Inc; ${off}Sample Survey GmbH; ${terms}Sample Design Pte. `
      ),
      `${lang}: ${text.slice(0, 1500)}`
    );
    t.ok(/\[24\] 8[.,\s]200[.,\s]000\D+5[.,\s]000[.,\s]000/.test(text), lang);
    t.ok(
      text.includes(`${day('2026-11-20')} ${say('vatReturn.changes.now')}`),
      `${lang}: the day is the first column's head`
    );
    t.notOk(/contractorChanges|from the server|[{}]/.test(text), lang);
  });
  const one = {
    ...ret,
    contractorChanges: { ...ret.contractorChanges!, added: [], otherTerms: [] },
  };
  const text = await shown(Sheet, { ret: one });
  t.ok(text.includes('): taken off: Sample Survey GmbH. The'), 'one kind');
  t.notOk(
    (await shown(Sheet, { ret: VAT_RETURN_OCTOBER })).includes(
      'after the filing deadline'
    ),
    'nothing changed'
  );
});

test('issue 298: a bill whose supplier was named too late', async (t) => {
  const words = {
    en: 'You withhold VAT for Công ty Mẫu An Bình now. If the return for August 2026',
    vi: 'Nay bạn giữ lại và nộp thay thuế GTGT cho Công ty Mẫu An Bình. Nếu tờ khai của',
    pl: 'Công ty Mẫu An Bình: firma potrąca teraz VAT temu dostawcy. Jeśli deklaracja za',
  };
  const props = { of: 'vat', opened: true };
  await each(async (lang) => {
    const text = await shown(Bank, { ...props, views: [CONTRACTOR_NOW] });
    t.ok(text.includes(words[lang]), `${lang}: ${text}`);
    t.notOk(/contractorNow|[{}]/.test(text), lang);
    const other = await shown(Bank, { ...props, views: [NOT_BY_BANK] });
    t.notOk(other.includes(words[lang]), `${lang}: only there`);
  });
  const quarter = {
    ...CONTRACTOR_NOW,
    off: {
      ...CONTRACTOR_NOW.off,
      rows: CONTRACTOR_NOW.off.rows.map((r) => ({
        ...r,
        deductedIn: '2026-Q3',
      })),
    },
  };
  const text = await shown(Bank, { ...props, views: [quarter] });
  t.ok(/return for [^.]*3[^.]*2026 is corrected/.test(text), text);
});
