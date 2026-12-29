/**
 * Issue 438: what the owner reads above the decision on a payroll draft whose
 * month has an entry already, or that older rules made, and on the tax return
 * for months that were posted by them. The gallery's made-up figures.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  BOTH_WAYS,
  BY_OLDER_RULES,
  HAS_ONE,
} from '../gallery/sample/payrollMonth';
import { translate } from '../src/lib/i18n';
import { payrollOlder } from '../src/lib/payrollMonth';
import { ledgerChecks } from '../src/lib/pitReturn';
import { LANGS } from '../src/locales';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);

async function shown(entries: object[]) {
  const links: string[] = [];
  const Notice = loadSfc(
    src('components/PayrollMonthNotice.vue')
  ) as DefineComponent;
  const app = createSSRApp({ render: () => h(Notice, { entries }) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      links.push((p.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = (await renderToString(app)).replace(/<!--.*?-->/g, '');
  return { links, text: html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ') };
}

test('438: the month has a payroll entry already', async (t) => {
  const { links, text } = await shown([{ payrollMonth: HAS_ONE }]);
  t.deepEqual(links, ['JV-1012', 'JV-1014'], 'both can be opened');
  t.ok(/JV-1012\u2060? is posted/.test(text), text);
  t.ok(/JV-1014\u2060? is waiting/.test(text));
  t.ok(text.includes('normal for a bonus or another group of staff'));
  t.notOk(text.includes('rules that have ended'), 'only what there is');
});

test('438: drafted by rules that had ended, in a batch', async (t) => {
  const { links, text } = await shown([
    { name: 'JV-1011', payrollMonth: BY_OLDER_RULES },
  ]);
  t.deepEqual(links, ['JV-1011']);
  t.ok(/employees’ insurance is too low by 361,000.VND/.test(text), text);
  t.ok(/employer’s insurance is too low by 779,000.VND/.test(text));
  t.ok(/tax withheld is too high by 72,200.VND/.test(text));
  t.notOk(/union fee/.test(text), 'nothing of an amount of 0');
  const both = (await shown([{ payrollMonth: BOTH_WAYS }])).text;
  t.ok(/employer’s insurance is too high by 53,000.VND/.test(both), both);
  t.ok(/union fee is too low by 4,000.VND/.test(both));
  t.notOk(/-\d{2},/.test(both), 'no amount below zero');
});

test('438: in every language, with nothing left open', (t) => {
  for (const lang of LANGS) {
    const say = (key: string, params?: Record<string, string | number>) =>
      translate(lang, key, params);
    const [older] = payrollOlder({ payrollMonth: BY_OLDER_RULES }, say);
    const [both] = payrollOlder({ payrollMonth: BOTH_WAYS }, say);
    const lines = ledgerChecks(
      ['PAYROLL_OLDER_RULES', 'PAYROLL_RULES_DIFFER'].map((code) => ({
        ...{ code, message: '' },
        months: ['2026-07', '2026-08'],
      })),
      say
    ).map((x) => x.text);
    for (const text of [older.text, both.text, ...lines])
      t.ok(text.length > 40 && !/[{}]/.test(text), `${lang}: ${text}`);
  }
  t.end();
});

test('438: each page shows it, only while it is undecided', (t) => {
  for (const [name, guard] of [
    [
      'ApprovalDetail',
      '!approval.decision && !reader && approval.payrollMonth',
    ],
    ['BatchDetail', 'batch.payrollMonths?.length'],
    ['DocumentPage', "state === 'draft' && payrollMonth"],
  ]) {
    const text = fs.readFileSync(src(`pages/${name}.vue`), 'utf8');
    const at = text.indexOf('<PayrollMonthNotice');
    t.ok(at > 0 && text.slice(at, at + 200).includes(guard), name);
  }
  t.end();
});
