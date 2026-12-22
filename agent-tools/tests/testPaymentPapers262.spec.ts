/**
 * Task rcp1 (#262): the papers that show a payment say the money that moved.
 * A customer pays 100,000 on an invoice of 110,000 and 10,000 is written
 * off: the receipt said "Amount 110,000" and the statement "Payment
 * received 110,000".
 *
 * - The receipt and the payment slip, en, vi and pl: the money received (or
 *   paid) first, the difference closed, the total settled; never "written
 *   off". A draft too. The model keeps `amount` (settled) and adds `money`.
 * - The statement PDF and its CSV: the payment's line is the money, and a
 *   second line closes the difference; the balance runs through both, and
 *   the closing balance, open items and ageing are as before.
 * - Made through the core, as an older file may hold them: a payment written
 *   off in full (nothing received; no payment line on the statement) and a
 *   refund with a write-off, whose two lines add to the customer's balance.
 * - A payment without a write-off: no new key in either model, the same
 *   strings at the same places, and the same CSV as before the task.
 * - A line whose amount isn't the whole payment's (an association's unit
 *   statement) is never split by the whole payment's figures.
 * - Long names and a large amount stay inside the page, and no two strings
 *   on a line overlap.
 *
 * The PDFs are kept in PACIOLI_RECEIPT_OUT when it is set. Companies, names
 * and figures are made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { getPdfEngine } from '../print/pdfEngine';
import { renderStatement } from '../print/statementPdf';
import { linesByMoney } from '../tools/partyStatement';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lang = 'en' | 'vi' | 'pl';
const TOKEN = 'test-approver-token-payment-papers-262';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

const W = {
  received: {
    en: 'Amount received',
    vi: 'Số tiền đã thu',
    pl: 'Kwota otrzymana',
  },
  paid: { en: 'Amount paid', vi: 'Số tiền đã chi', pl: 'Kwota zapłacona' },
  closed: {
    en: 'Difference closed',
    vi: 'Chênh lệch ghi giảm',
    pl: 'Różnica rozliczona',
  },
  settled: {
    en: 'Total settled',
    vi: 'Tổng công nợ được ghi giảm',
    pl: 'Razem rozliczono',
  },
  amount: { en: 'Amount', vi: 'Thành tiền', pl: 'Wartość' },
  kindIn: { en: 'Payment received', vi: 'Thu tiền', pl: 'Wpłata' },
  kindOut: { en: 'Payment made', vi: 'Chi tiền', pl: 'Wypłata' },
};
/** Words a customer must not read on their paper, in any language. */
const HARSH = /writ(e|ten)[- ]?off|bad debt|xóa nợ|xoá nợ|nợ xấu|odpis|umorz/i;

const CUSTOMER =
  'Công ty Cổ phần Thương mại Dịch vụ và Sản xuất Mẫu Thử Nghiệm Phương Nam (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';

const COMPANIES = [
  {
    country: 'Vietnam',
    currency: 'VND',
    lang: 'vi' as Lang,
    n: { moved: '100.000', off: '10.000', settled: '110.000', zero: '0' },
  },
  {
    country: 'United States',
    currency: 'USD',
    lang: 'en' as Lang,
    n: {
      moved: '100,000.00',
      off: '10,000.00',
      settled: '110,000.00',
      zero: '0.00',
    },
  },
  {
    country: 'Singapore',
    currency: 'SGD',
    lang: 'en' as Lang,
    n: {
      moved: '100,000.00',
      off: '10,000.00',
      settled: '110,000.00',
      zero: '0.00',
    },
  },
  {
    country: 'Poland',
    currency: 'PLN',
    lang: 'pl' as Lang,
    n: {
      moved: '100 000,00',
      off: '10 000,00',
      settled: '110 000,00',
      zero: '0,00',
    },
  },
  // Books kept in another currency than the country's, no minor unit.
  {
    country: 'United States',
    currency: 'JPY',
    lang: 'en' as Lang,
    n: { moved: '100,000', off: '10,000', settled: '110,000', zero: '0' },
  },
];

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const keep = (name: string, bytes: Uint8Array) => {
  const dir = process.env.PACIOLI_RECEIPT_OUT;
  if (dir) fs.writeFileSync(path.join(dir, name), bytes);
};
/** The string drawn after `label`. */
const after = (texts: string[], label: string) => {
  const i = texts.indexOf(label);
  return i < 0 ? null : plain(texts[i + 1]);
};
/** Strings on one line that overlap, or pass the right margin. */
const collisions = (
  runs: { text: string; page: number; x: number; y: number; width: number }[]
) =>
  runs.flatMap((a, i) => [
    ...(a.x + a.width > 595.28 - 40 ? [`past the edge: ${a.text}`] : []),
    ...runs
      .slice(i + 1)
      .filter(
        (b) =>
          a.page === b.page &&
          Math.abs(a.y - b.y) < 2 &&
          a.x < b.x + b.width &&
          b.x < a.x + a.width
      )
      .map((b) => `${a.text} | ${b.text}`),
  ]);

for (const co of COMPANIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const id = `${co.country} ${co.currency}`;
  let seq = 0;
  const read = async (name: string, input: Any) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
  const tool = (name: string, input: Any) =>
    read(name, {
      idempotencyKey: `rcp1-${co.currency}-${name}-${++seq}-abcdefgh`,
      agentId: 'rcp1-agent',
      reason: 'issue 262 test (synthetic)',
      ...input,
    });
  const post = async (schemaName: string, name: string) => {
    const { approval } = await tool('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    await tool('submit_document', { schemaName, name });
  };
  let cash = '';
  const pay = async (
    invoiceType: 'SalesInvoice' | 'PurchaseInvoice',
    date: string,
    writeoff?: string,
    rate = '110000'
  ) => {
    const inv = await tool(
      invoiceType === 'SalesInvoice'
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      {
        party: invoiceType === 'SalesInvoice' ? CUSTOMER : SUPPLIER,
        date,
        items: [{ item: 'Sample Work', quantity: 1, rate, tax: null }],
      }
    );
    await post(invoiceType, inv.name);
    const p = await tool('create_draft_payment', {
      invoiceType,
      invoice: inv.name,
      date,
      amount: rate,
      ...(writeoff ? { writeoff } : {}),
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    return { invoice: inv.name as string, payment: p.payment.name as string };
  };
  const print = async (name: string, language?: Lang) => {
    const model = await read('get_print_data', {
      schemaName: 'Payment',
      name,
      ...(language ? { language } : {}),
    });
    const out = await getPdfEngine().render(model);
    keep(`262-${co.currency}-${name}-${model.language}.pdf`, out.bytes);
    return { model, texts: out.texts.map(plain), runs: out.runs ?? [] };
  };
  const statement = async (
    party: string,
    fromDate: string,
    toDate: string,
    language?: Lang
  ) => {
    const model = (
      await read('print_party_statement', {
        party,
        fromDate,
        toDate,
        ...(language ? { language } : {}),
      })
    ).statement;
    const out = await renderStatement(model);
    keep(
      `262-${co.currency}-statement-${model.side}-${model.language}-${fromDate}.pdf`,
      out.bytes
    );
    return { model, texts: out.texts.map(plain), boxes: out.boxes };
  };

  let inn = { invoice: '', payment: '' };
  let out = { invoice: '', payment: '' };

  test(`${id}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: co.country,
        companyName: 'Sample Papers Company (synthetic)',
        currency: co.currency,
        fiscalYearStart: '2026-01-01',
        bankName: 'Sample Bank',
        ...(co.country === 'Vietnam' ? { chartOfAccounts: VN_CHART } : {}),
      } as Any),
      fyo
    );
    const rows = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'accountType', 'rootType'],
      filters: { isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
    const vn = co.country === 'Vietnam';
    const find = (code: string, f: (r: Any) => boolean) =>
      rows.find((r) => (vn ? String(r.accountNumber).startsWith(code) : f(r)))!
        .name as string;
    cash = find('1111', (r) => r.accountType === 'Cash');
    const income = find('5113', (r) => r.rootType === 'Income');
    const expense = find('642', (r) => r.rootType === 'Expense');
    await (
      await fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({ writeOffAccount: expense } as Any);
    await tool('create_party', { name: CUSTOMER, role: 'Customer' });
    await tool('create_party', { name: SUPPLIER, role: 'Supplier' });
    await tool('create_item', {
      name: 'Sample Work',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
      tax: null,
    });
    t.ok(cash, 'a cash account');
  });

  test(`${id}: the receipt and the slip say the money that moved`, async (t) => {
    inn = await pay('SalesInvoice', '2026-03-02', '10000');
    out = await pay('PurchaseInvoice', '2026-03-03', '10000');
    const { n } = co;
    for (const [p, dir] of [
      [inn, 'received'],
      [out, 'paid'],
    ] as const) {
      const draft = await print(p.payment);
      t.equal(
        after(draft.texts, W[dir][co.lang]),
        `${n.moved} ${co.currency}`,
        `${dir}: a draft says the money that will move`
      );
      await post('Payment', p.payment);
      for (const lang of LANGS) {
        const { model, texts, runs } = await print(p.payment, lang);
        t.deepEqual(
          [W[dir][lang], W.closed[lang], W.settled[lang]].map((x) =>
            after(texts, x)
          ),
          [n.moved, n.off, n.settled].map((x) => `${x} ${co.currency}`),
          `${dir}, ${lang}: the money, the difference, the total`
        );
        t.notOk(
          texts.includes(W.amount[lang]),
          `${dir}, ${lang}: no plain "${W.amount[lang]}"`
        );
        t.ok(
          texts.indexOf(W[dir][lang]) < texts.indexOf(W.closed[lang]) &&
            texts.indexOf(W.closed[lang]) < texts.indexOf(W.settled[lang]),
          `${dir}, ${lang}: in that order`
        );
        t.equal(after(texts, p.invoice), n.settled, 'the invoice, settled');
        // Digits are all one width, so only bold makes one wider.
        const wide = (v: string) =>
          runs.find((r) => plain(r.text) === `${v} ${co.currency}`)!.width;
        t.ok(
          wide(n.moved) > wide(n.settled) + 0.05,
          `${dir}, ${lang}: the money is the bold one`
        );
        t.notOk(HARSH.test(texts.join('\n')), `${dir}, ${lang}: plain words`);
        t.deepEqual(collisions(runs), [], `${dir}, ${lang}: nothing collides`);
        t.deepEqual(
          [model.payment.amount, model.payment.money],
          [
            '110000.00',
            {
              paymentType: dir === 'received' ? 'Receive' : 'Pay',
              moved: '100000.00',
              writtenOff: '10000.00',
              settled: '110000.00',
            },
          ],
          `${dir}, ${lang}: the model`
        );
      }
    }
  });

  test(`${id}: the statement's payment line is the money, and a second line closes the difference`, async (t) => {
    const { n } = co;
    for (const [party, kind, p] of [
      [CUSTOMER, 'kindIn', inn],
      [SUPPLIER, 'kindOut', out],
    ] as const)
      for (const lang of LANGS) {
        const { model, texts, boxes } = await statement(
          party,
          '2026-03-01',
          '2026-03-31',
          lang
        );
        const at = texts.indexOf(p.payment);
        t.deepEqual(
          texts.slice(at, at + 9),
          [
            p.payment,
            W[kind][lang],
            `-${n.moved}`,
            n.off,
            texts[at + 4],
            p.payment,
            W.closed[lang],
            `-${n.off}`,
            n.zero,
          ],
          `${kind}, ${lang}: two lines, the balance through both`
        );
        t.equal(model.closing, '0.00', 'the closing balance');
        t.deepEqual(model.openItems, [], 'nothing open');
        t.notOk(HARSH.test(texts.join('\n')), `${lang}: plain words`);
        t.deepEqual(
          collisions(
            boxes.map((b) => ({ ...b, width: b.right - b.x, page: b.page }))
          ),
          [],
          `${kind}, ${lang}: nothing collides`
        );
      }
    const { csv } = await read('get_party_statement', {
      party: CUSTOMER,
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
      format: 'csv',
    });
    t.deepEqual(
      csv.split('\n').slice(0, 6),
      [
        'date,kind,document,against,amount,balance,currency,documentAmount',
        '2026-03-01,Opening balance,,,,0.00,,',
        `2026-03-02,Invoice,${inn.invoice},,110000.00,110000.00,,`,
        `2026-03-02,Receive,${inn.payment},,-100000.00,10000.00,,`,
        `2026-03-02,Difference closed,${inn.payment},,-10000.00,0.00,,`,
        '2026-03-31,Closing balance,,,,0.00,,',
      ],
      'the CSV'
    );
  });

  /** A payment of 110,000 made through the core, posted. */
  const byCore = async (invoice: string, refund: boolean, writeoff: string) => {
    const doc = (await fyo.doc.getDoc('SalesInvoice', invoice)) as Any;
    const p = fyo.doc.getNewDoc('Payment', {}, false) as Any;
    await p.set('party', CUSTOMER);
    await p.set('paymentType', refund ? 'Pay' : 'Receive');
    await p.set('date', new Date('2026-05-04T05:00:00Z'));
    await p.set('paymentMethod', 'Cash');
    await p.set('account', refund ? cash : doc.account);
    await p.set('paymentAccount', refund ? doc.account : cash);
    await p.set('for', [
      {
        referenceType: 'SalesInvoice',
        referenceName: invoice,
        amount: fyo.pesa(110000),
      },
    ]);
    await p.set('amount', fyo.pesa(110000));
    await p.set('writeoff', fyo.pesa(writeoff));
    await p.sync();
    await post('Payment', p.name);
    return p.name as string;
  };

  test(`${id}: written off in full, and a refund with a write-off`, async (t) => {
    const { n } = co;
    const cur = (v: string) => `${v} ${co.currency}`;
    const sale = await tool('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-05-02',
      items: [{ item: 'Sample Work', quantity: 1, rate: '110000', tax: null }],
    });
    await post('SalesInvoice', sale.name);
    const whole = await byCore(sale.name, false, '110000');
    const w = await print(whole, 'en');
    t.deepEqual(
      ['Amount received', 'Difference closed', 'Total settled'].map((x) =>
        after(w.texts, x)
      ),
      [cur(n.zero), cur(n.settled), cur(n.settled)],
      'in full: nothing received'
    );

    const ret = (await (
      (await fyo.doc.getDoc('SalesInvoice', inn.invoice)) as Any
    ).getReturnDoc()) as Any;
    await ret.set('date', new Date('2026-05-04T05:00:00Z'));
    await ret.set('returnReason', 'Sample reason');
    await ret.sync();
    await post('SalesInvoice', ret.name);
    const refund = await byCore(ret.name, true, '10000');
    const r = await print(refund, 'en');
    t.deepEqual(
      ['Amount paid', 'Difference closed', 'Total settled'].map((x) =>
        after(r.texts, x)
      ),
      [cur(n.moved), cur(n.off), cur(n.settled)],
      'the refund: the money paid back'
    );

    const s = await statement(CUSTOMER, '2026-05-01', '2026-05-31', 'en');
    t.deepEqual(
      s.model.lines
        .filter((l: Any) => l.document === whole)
        .map((l: Any) => [l.kind, l.amount]),
      [['Difference closed', '-110000.00']],
      'in full: only the difference on the statement'
    );
    const lines = s.model.lines.filter((l: Any) => l.document === refund);
    t.deepEqual(
      lines.map((l: Any) => [l.kind, l.amount]),
      [
        ['Pay', '100000.00'],
        ['Difference closed', '10000.00'],
      ],
      'the refund: both lines add to the balance'
    );
    t.equal(
      Number(lines[1].balance) - Number(lines[0].balance),
      10000,
      'the balance runs through both'
    );
    t.equal(s.model.closing, '0.00', 'the closing balance');
  });

  test(`${id}: a payment without a write-off reads as before`, async (t) => {
    const { n } = co;
    const p = await pay('SalesInvoice', '2026-04-02');
    await post('Payment', p.payment);
    const { model, texts } = await print(p.payment);
    // Issue 266: a Vietnamese company's own paper says "Số tiền".
    const label = co.country === 'Vietnam' ? 'Số tiền' : W.amount[co.lang];
    t.equal(after(texts, label), `${n.settled} ${co.currency}`);
    t.deepEqual(
      Object.keys(model.payment),
      [
        'paymentType',
        'paymentMethod',
        'amount',
        'referenceId',
        'clearanceDate',
        'for',
      ],
      'no new key'
    );
    const s = await statement(CUSTOMER, '2026-04-01', '2026-04-30');
    t.deepEqual(
      s.model.lines.map((l: Any) => [l.kind, l.amount, l.balance]),
      [
        ['Invoice', '110000.00', '110000.00'],
        ['Receive', '-110000.00', '0.00'],
      ],
      'one line'
    );
    t.deepEqual(
      Object.keys(s.model.lines[1]),
      ['date', 'kind', 'document', 'against', 'foreign', 'amount', 'balance'],
      'no new key'
    );
  });
  closeTestFyo(fyo, __filename);
}

test('linesByMoney: refunds, a full write-off, and a part of a payment', (t) => {
  const line = (amount: string, balance: string, payment?: Any) => ({
    kind: payment?.paymentType ?? 'Receive',
    amount,
    balance,
    ...(payment ? { payment } : {}),
  });
  const money = (moved: string, writtenOff: string, settled: string) => ({
    paymentType: 'Receive',
    moved,
    writtenOff,
    settled,
  });
  const of = (l: Any) =>
    linesByMoney([l]).map((x: Any) => [x.kind, x.amount, x.balance]);
  t.deepEqual(
    of(line('-30.00', '5.00', money('29.10', '0.90', '30.00'))),
    [
      ['Receive', '-29.10', '5.90'],
      ['Difference closed', '-0.90', '5.00'],
    ],
    'cents'
  );
  t.deepEqual(
    of({
      ...line('30.00', '0.00', money('25.00', '5.00', '30.00')),
      kind: 'Pay',
    }),
    [
      ['Pay', '25.00', '-5.00'],
      ['Difference closed', '5.00', '0.00'],
    ],
    'a refund adds to the balance'
  );
  t.deepEqual(
    of(line('-30.00', '0.00', money('0.00', '30.00', '30.00'))),
    [['Difference closed', '-30.00', '0.00']],
    'written off in full: no money, no payment line'
  );
  const part = line('-10.00', '0.00', money('25.00', '5.00', '30.00'));
  t.deepEqual(linesByMoney([part as Any]), [part], 'a part stays one line');
  const none = line('-10.00', '0.00');
  t.equal(linesByMoney([none as Any])[0], none, 'no write-off: the same line');
  t.end();
});

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
