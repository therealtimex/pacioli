/**
 * Issue 293: what the returns, the approval and the draft's page say about
 * purchases of 5 million đồng or more not paid by bank. Rendered on the
 * server; the bills are the gallery's, made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h, nextTick } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  CASH_COST,
  CASH_COST_HOUSEHOLD,
  CASH_COST_PART,
  CASH_COSTS_MANY,
  CASH_YEAR,
  CASH_YEAR_BEFORE,
  IN_TIME,
  NOT_BY_BANK,
  NOT_BY_BANK_MANY,
  NOT_IN_DONG,
} from '../gallery/sample/notByBank';
import { translate } from '../src/lib/i18n';
import {
  cashCostWords,
  hasNotByBank,
  reasonCounts,
  reasonWords,
  inTimeWords,
  sumCashCosts,
  unnamedWords,
} from '../src/lib/notByBank';
import { Lang, LANGUAGES } from '../src/locales';
import { loadSfc, mountSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);
const load = (name: string) =>
  loadSfc(src(`components/${name}.vue`)) as DefineComponent;
const NotByBankNotice = load('NotByBankNotice');
const CashCostNotice = load('CashCostNotice');
const en = (key: string, params?: Record<string, string | number>) =>
  translate('en', key, params);

async function shown(component: DefineComponent, props: object) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      links.push((p.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/[\u2060\s]+/g, ' ');
  return { html, links, text, items: (html.match(/<li/g) ?? []).length };
}

test('293: the VAT return names three groups, each with its own sum', async (t) => {
  const { html, links, text } = await shown(NotByBankNotice, {
    views: [NOT_BY_BANK],
    of: 'vat',
    opened: true,
  });
  t.ok(text.includes('VAT that may not be deductible: 1,500,000'), 'off');
  t.ok(text.includes('VAT that can be deducted again: 500,000'), 'back');
  t.ok(text.includes('To check, not added up'), 'to check has no sum');
  t.ok(text.includes('figures aren’t changed'), 'no figure changes');
  t.equal(links.length, 7, 'every bill is a link');
  t.ok(
    text.includes('PINV-1051 (invoice 121)') && text.includes('Mẫu An Bình'),
    'with its number and supplier'
  );
  t.ok(/<details[^>]*>[^]*PINV-1057/.test(html), 'undated bills are folded');
  t.end();
});

test('293: above the VAT return the bills are folded, the sums are not', async (t) => {
  const { text, links } = await shown(NotByBankNotice, {
    views: [NOT_BY_BANK],
    of: 'vat',
  });
  t.equal(links.length, 0, 'no bill yet');
  t.ok(
    text.includes('VAT that may not be deductible: 1,500,000') &&
      text.includes(
        'Bills paid in cash: 2; Past due and not paid by bank: 1'
      ) &&
      text.includes('VAT that can be deducted again: 500,000') &&
      text.includes('Pacioli can’t tell the period: 1'),
    'the sums and how many bills for each reason'
  );
  t.ok(text.includes('Give this list to your accountant'), 'and what to do');
  const page = mountSfc(src('components/NotByBankNotice.vue'), {
    views: [NOT_BY_BANK],
    of: 'vat',
  });
  t.equal(page.byTest('not-by-bank-toggle')!.props['aria-expanded'], false);
  t.ok(page.byTest('not-by-bank-sums'), 'folded');
  page.click('not-by-bank-toggle');
  await nextTick();
  t.equal(page.byTest('not-by-bank-toggle')!.props['aria-expanded'], true);
  t.notOk(page.byTest('not-by-bank-sums'), 'opened: the bills instead');
  t.ok(page.byTest('amount'), 'each with its amount');
  page.unmount();
  t.end();
});

test('293: many bills are five and a button', async (t) => {
  const { text, items } = await shown(NotByBankNotice, {
    views: [NOT_BY_BANK_MANY],
    of: 'vat',
    opened: true,
  });
  t.equal(items, 5 + 1 + 2 + 1, 'five of the 48');
  t.ok(text.includes('Show the other 43'), 'and how many are left');
  t.end();
});

test('293: beside the costs, two years', async (t) => {
  const { text } = await shown(NotByBankNotice, {
    views: [CASH_YEAR, CASH_YEAR_BEFORE],
    of: 'cost',
  });
  t.ok(
    text.includes('Paid in cash in 2026, may not be deductible: 10,000,000'),
    'the year'
  );
  t.ok(
    text.includes('Paid in cash in 2025: 5,000,000. If these goods') &&
      text.includes('only became a cost in 2026'),
    'the year before, with its condition'
  );
  t.ok(text.includes('isn’t a deductible cost either'), 'the VAT lost');
  t.end();
});

test('293: nothing to name, and books not in đồng', async (t) => {
  const empty = {
    ...NOT_BY_BANK,
    off: { rows: [], total: '0' },
    back: { rows: [], total: '0' },
    toCheck: [],
  };
  t.notOk(hasNotByBank(empty) || hasNotByBank(null), 'nothing');
  t.equal(
    (await shown(NotByBankNotice, { views: [empty], of: 'vat' })).text.trim(),
    '',
    'no notice'
  );
  t.ok(
    (
      await shown(NotByBankNotice, { views: [NOT_IN_DONG], of: 'vat' })
    ).text.includes('weren’t checked'),
    'and it says when it didn’t look'
  );
  t.end();
});

test('293: cash that names no bill', async (t) => {
  const cost = await shown(NotByBankNotice, { views: [CASH_YEAR], of: 'cost' });
  t.ok(
    cost.text.includes('without naming a bill: 1') &&
      cost.text.includes('Công ty Mẫu An Bình: 5,500,000 in cash, last on'),
    'the supplier, the amount and the day'
  );
  t.ok(
    cost.links.includes('JV-1201') && cost.links.includes('PAY-1202'),
    'each payment is a link'
  );
  const only = {
    ...CASH_YEAR,
    off: { rows: [], total: '0' },
    toCheck: [],
  };
  t.ok(hasNotByBank(only), 'the notice is there for it alone');
  t.ok(
    (await shown(NotByBankNotice, { views: [only], of: 'vat' })).text.includes(
      'without naming a bill: 1'
    ),
    'said above the VAT return too, folded'
  );
  t.end();
});

test('293: before the payment', async (t) => {
  const one = await shown(CashCostNotice, { costs: [CASH_COST] });
  t.ok(
    one.text.includes('VAT of 400,000') && one.text.includes('4,000,000 may'),
    'what it may cost'
  );
  t.ok(one.text.includes('a transfer from'), 'and what to do instead');
  t.notOk(one.text.includes('Only the part'), 'nothing was paid before');
  t.same(one.links, ['PINV-1051', 'PINV-1052'], 'the bill and its day’s other');

  const part = cashCostWords([CASH_COST_PART], en).join(' ');
  t.ok(part.includes('Ask your accountant'), 'an old bill: to check');
  t.notOk(part.includes('VAT of'), 'without a figure');
  t.ok(part.includes('Only the part paid by transfer'), 'part paid before');

  const home = cashCostWords([CASH_COST_HOUSEHOLD], en).join(' ');
  t.notOk(home.includes('VAT'), 'a household hears nothing about VAT');
  t.ok(home.includes('4,400,000 may not count'), 'only its cost');
  t.ok(home.includes('keeps it a deductible cost'), 'and how to keep it');
  t.ok(
    cashCostWords([{ ...CASH_COST_HOUSEHOLD, paidBefore: true }], en)
      .join(' ')
      .includes('stays a deductible cost'),
    'also when part was paid before'
  );
  const early = cashCostWords(
    [
      {
        ...CASH_COST_HOUSEHOLD,
        bills: [{ ...CASH_COST_HOUSEHOLD.bills[0], check: 'householdRule' }],
      },
    ],
    en
  ).join(' ');
  t.ok(
    early.includes('before the rule of 5 March 2026') &&
      !early.includes('older limit'),
    'a household’s earlier bill: why to ask'
  );

  const many = await shown(CashCostNotice, { costs: CASH_COSTS_MANY });
  t.equal(sumCashCosts(CASH_COSTS_MANY).vat, '4800000', 'a batch is added up');
  t.equal(many.items, 5, 'and lists five');
  t.end();
});

test('293: every reason has its words in each language', (t) => {
  const reasons = [
    'paidInCash',
    'pastDue',
    'paidByBankLater',
    'noDueDate',
    'otherAccount',
    'writtenOff',
    'paymentNamesNoBill',
    'debitNote',
    'olderRule',
    'householdRule',
    'dueSoon',
    'offTwicePastDue',
    'offTwiceCash',
  ] as const;
  for (const { code } of LANGUAGES) {
    const counts = reasonCounts(
      reasons.map((reason) => ({ ...NOT_BY_BANK.toCheck[0], reason })),
      (k, p) => translate(code, k, p)
    );
    t.notOk(/notByBank\.|[{}]/.test(counts), `${code}: counted too`);
    const words = reasons.map((reason) =>
      reasonWords(
        { ...NOT_BY_BANK.toCheck[0], reason, method: 'Bank' },
        (k, p) => translate(code, k, p)
      )
    );
    t.notOk(
      words.some((w) => w.includes('notByBank.') || /[{}]/.test(w)),
      code
    );
    t.equal(new Set(words).size, reasons.length, `${code}: each its own`);
  }
  t.end();
});

test('293: the notice stands right above the decision', (t) => {
  for (const page of ['ApprovalDetail', 'BatchDetail']) {
    const text = fs.readFileSync(src(`pages/${page}.vue`), 'utf8');
    const notice = text.indexOf('<CashCostNotice');
    const panel = text.indexOf('<DecidePanel');
    t.ok(notice > 0 && notice < panel, `${page}: before the panel`);
    t.notOk(
      /<NoticeAbove/.test(text.slice(notice, panel)),
      `${page}: nothing between`
    );
  }
  const sheet = fs.readFileSync(src('components/VatReturnSheet.vue'), 'utf8');
  t.ok(
    sheet.indexOf('<NotByBankNotice') < sheet.indexOf('"vat-return-lines"'),
    '01/GTGT: before the figures'
  );
  t.end();
});

test('293: what a bank payment still saves comes first', async (t) => {
  const { text: raw, links } = await shown(NotByBankNotice, {
    views: [IN_TIME],
    of: 'vat',
    toPay: true,
  });
  // A date is an element of its own, which leaves a space behind it.
  const text = raw.replace(/ ([.,;])/g, '$1');
  const at = (words: string) => {
    const i = text.indexOf(words);
    t.ok(i >= 0, words);
    return i;
  };
  const order = [
    at('Still in time to pay by bank: 2. VAT that may come off: 1,000,000'),
    at('if you pay these bills by bank by 2026-09-30, no VAT comes off'),
    at(
      'due on 2026-09-10 and not paid by bank. Draft PAY-1190 pays it by bank.'
    ),
    at(
      'due on 2026-10-02; pay it by bank by then. It is due after this return’s period. If it isn’t paid by bank in time, its VAT comes off a later return. Draft PAY-1191 pays it in cash. The VAT on what you pay in cash can’t be deducted.'
    ),
    at('May already be paid, so check before you pay. Not added up: 1'),
    at('due on 2026-09-25; pay it by bank by then. A payment to this supplier'),
    at('VAT that may not be deductible: 500,000'),
    at(
      'goods sent back on 2026-09-12. Of the VAT that this return takes off for them, 200,000 may already have come off because the bill was past due'
    ),
    at(
      'Ask your accountant before you file, so that it doesn’t come off twice'
    ),
  ];
  t.same(
    order,
    [...order].sort((a, b) => a - b),
    'in this order'
  );
  t.equal(
    text.split('It is due after').length,
    2,
    'only the one due after the period'
  );
  t.ok(
    links.includes('PAY-1190') && links.includes('PAY-1191'),
    'the drafts are links'
  );
  const soonOnly = { ...IN_TIME.inTime!, rows: IN_TIME.inTime!.rows.slice(1) };
  const none = await shown(NotByBankNotice, {
    views: [{ ...IN_TIME, inTime: soonOnly }],
    of: 'vat',
    toPay: true,
  });
  t.notOk(none.text.includes('Past due: if you pay'), 'with none past due');
  const only = {
    ...NOT_BY_BANK,
    off: { rows: [], total: '0' },
    back: { rows: [], total: '0' },
    toCheck: [],
    inTime: IN_TIME.inTime,
  };
  t.ok(hasNotByBank(only), 'the notice is there for it alone');
  const folded = await shown(NotByBankNotice, { views: [IN_TIME], of: 'vat' });
  t.ok(
    /: 1; Due soon: 1\s+May already be paid.*: 1\s+Due soon: 1\s/.test(
      folded.text
    ) && folded.links.length === 0,
    'folded without the way from Home'
  );
  t.end();
});

test('293: what already pays a bill: how much, and when', (t) => {
  const [row] = IN_TIME.inTime!.rows;
  const [draft] = row.drafts!;
  const say = (more: Partial<typeof draft>, code = 'en') =>
    inTimeWords(
      { ...row, drafts: [{ ...draft, ...more }] },
      '2026-09-30',
      (key, params) => translate(code as Lang, key, params)
    ).join(' ');
  t.equal(
    say({ part: true, amount: '1000000' }),
    'Draft PAY-1190 pays only 1,000,000 of it by bank.',
    'a part'
  );
  t.equal(
    say({ late: true, date: '2026-10-01' }),
    'Draft PAY-1190 pays it by bank. It is dated 2026-10-01, but this bill should be paid by bank by 2026-09-30.',
    'too late'
  );
  t.equal(
    say({ posted: true, date: '2026-09-25' }),
    'PAY-1190, posted with the date 2026-09-25, pays 5,500,000 by bank.',
    'posted already'
  );
  t.notOk(
    say({ kind: 'cash', late: true }).includes('should be paid'),
    'in cash the day doesn’t matter'
  );
  for (const { code } of LANGUAGES) {
    const all = (['bank', 'cash', 'unknown'] as const).flatMap((kind) => [
      say({ kind }, code),
      say({ kind, part: true }, code),
      say({ kind, posted: true }, code),
    ]);
    t.equal(new Set(all).size, 9, `${code}: each its own`);
    t.notOk(/notByBank\.|[{}]/.test(all.join(' ')), `${code}: all worded`);
  }
  t.end();
});

test('293: money from an account that doesn’t say isn’t called cash', async (t) => {
  const [paid] = CASH_YEAR.namesNoBill!;
  const say = (unclear?: true) =>
    LANGUAGES.map(({ code }) =>
      unnamedWords({ ...paid, unclear }, (key, params) =>
        translate(code, key, params)
      )
    );
  t.ok(say()[0].includes('5,500,000 in cash, last on'), 'from the till');
  t.ok(
    say(true)[0].includes('from an account that doesn’t say cash or bank'),
    'from 113'
  );
  say().forEach((words, i) =>
    t.notEqual(words, say(true)[i], `${LANGUAGES[i].code}: not the same`)
  );
  t.end();
});
