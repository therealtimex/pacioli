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
  DAY_MISSING,
  HAS_ONE,
  ONE_RUN,
  PAID_TOGETHER,
  TOLD,
  TOLD_OTHERWISE,
} from '../gallery/sample/payrollMonth';
import { translate } from '../src/lib/i18n';
import {
  payrollOlder,
  payrollTogether,
  payrollTold,
} from '../src/lib/payrollMonth';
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
  t.ok(/posted\. It is for other people, which is normal/.test(text));
  t.ok(/waiting\. Pacioli can’t tell whether the same people/.test(text));
  t.notOk(/normal for a bonus/.test(text), 'a bonus is never called normal');
  t.notOk(text.includes('rules that have ended'), 'only what there is');
});

test('438: the same people are paid twice in one month', async (t) => {
  const { links, text } = await shown([{ payrollMonth: PAID_TOGETHER }]);
  t.deepEqual([...new Set(links)], ['JV-1019', 'JV-1021']);
  t.ok(/also in JV-1019.*JV-1021.*paid in .*: 3\. Each/.test(text), text);
  t.ok(/4,185,000.VND is missing/.test(text));
  t.ok(/Don’t approve this one yet.*less what JV-1019/.test(text));
  t.notOk(/Don’t approve either/.test(text));
  const one = (await shown([{ payrollMonth: ONE_RUN }])).text;
  t.ok(/Don’t approve either.*in one payroll/.test(one), one);
  t.ok(text.includes('Some of the same people are in it'));
  t.notOk(text.includes('normal'));
});

test('445: a day of payment is missing', async (t) => {
  const { links, text } = await shown([{ payrollMonth: DAY_MISSING }]);
  t.ok(links.includes('JV-1035') && links.includes('JV-1032'));
  t.ok(
    /missing for JV-1035.*If both were paid in.*: tell your agent/.test(text),
    text
  );
  t.notOk(/Too little|Don’t approve|VND/.test(text.split('This month')[0]));
  t.end();
});

test('445: what the agent gave as paid earlier in the month', async (t) => {
  const same = (await shown([{ payrollMonth: TOLD }])).text;
  t.ok(/paid: 60,000,000.VND\. Tax already withheld: 360,000.VND/.test(same));
  t.ok(same.includes('Pacioli’s own payrolls have the same'), same);
  t.notOk(/something else|no other payroll/.test(same));
  const other = (await shown([{ payrollMonth: TOLD_OTHERWISE }])).text;
  t.ok(/something else\. People: 2.*2,040,000.VND.*240,000.VND/.test(other));
  t.ok(/Don’t approve it before you know why/.test(other), other);
  t.ok(/knows no other payroll of that month.*People: 1/.test(other));
  t.ok(/Dependants or tax residence aren’t the same.*People: 1/.test(other));
  t.notOk(other.includes('have the same'));
  const equal = { people: 2, paid: '40000000', taxWithheld: '240000' };
  const insurance = (
    await shown([
      {
        payrollMonth: {
          ...TOLD,
          told: { ...TOLD.told!, differs: { told: equal, inPacioli: equal } },
        },
      },
    ])
  ).text;
  t.ok(/Pay and tax are the same, but the insurance/.test(insurance));
  t.notOk(/Pacioli has 40,000,000/.test(insurance), 'no two equal pairs');
  const one = { people: 1, paid: null, taxWithheld: null };
  const told = { ...one, month: '2027-01', unknown: 0, otherPerson: 0 };
  const single = (
    await shown([
      {
        payrollMonth: {
          ...TOLD,
          told: { ...told, differs: { told: one, inPacioli: one } },
        },
      },
    ])
  ).text;
  t.ok(/one person’s pay/.test(single), single);
  t.notOk(/VND|null/.test(single), 'no amount of one person');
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
    const [twice] = payrollTogether({ payrollMonth: PAID_TOGETHER }, say);
    const told = payrollTold({ payrollMonth: TOLD_OTHERWISE }, say);
    t.equal(told.length, 4, 'each finding on a line of its own');
    const lines = ledgerChecks(
      [
        'PAYROLL_OLDER_RULES',
        'PAYROLL_RULES_DIFFER',
        'PAYROLL_PAID_TOGETHER',
        'PAYROLL_DEDUCTION_ONCE',
        'PIT_PAYMENT_DAY_UNKNOWN',
        'PIT_PAYMENT_DAYS_DIFFER',
        'PIT_FILED_BY_PERIOD',
        'PIT_TWELVE_DEDUCTIONS',
        'PIT_FEWER_DEDUCTIONS',
      ].map((code) => ({
        ...{ code, message: '' },
        months: ['2026-07', '2026-08'],
      })),
      say
    ).map((x) => x.text);
    for (const text of [
      older.text,
      both.text,
      twice.text,
      ...told.map((x) => x.text),
      ...lines,
    ])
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
