/**
 * Issue 266 (task py1): the paper of a Vietnamese company's payment. Only
 * cash is a phiếu thu or phiếu chi; the title goes by the type of the
 * account the money moved on, whatever the payment method is called. The
 * money that moved is said in words, and each regime has its signatures.
 *
 * The PDFs are kept in PACIOLI_RECEIPT_OUT when it is set. Companies, names
 * and figures are made up (shared rule 9).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { getPdfEngine } from '../print/pdfEngine';
import { amountInVietnamese, numberInVietnamese } from '../print/vnWords';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

test('the amount in words: the finance architect’s examples', (t) => {
  for (const [amount, currency, words] of [
    ['10000.00', 'VND', 'Mười nghìn đồng'],
    ['21000', 'VND', 'Hai mươi mốt nghìn đồng'],
    ['111000', 'VND', 'Một trăm mười một nghìn đồng'],
    ['15015000', 'VND', 'Mười lăm triệu không trăm mười lăm nghìn đồng'],
    ['24514000', 'VND', 'Hai mươi tư triệu năm trăm mười bốn nghìn đồng'],
    ['1005000', 'VND', 'Một triệu không trăm lẻ năm nghìn đồng'],
    ['1000001', 'VND', 'Một triệu không trăm lẻ một đồng'],
    ['110550000', 'VND', 'Một trăm mười triệu năm trăm năm mươi nghìn đồng'],
    ['1200000050', 'VND', 'Một tỷ hai trăm triệu không trăm năm mươi đồng'],
    ['3000000000000', 'VND', 'Ba nghìn tỷ đồng'],
    ['1005000000', 'VND', 'Một tỷ không trăm lẻ năm triệu đồng'],
    ['0.00', 'VND', 'Không đồng'],
    ['10000.00', 'USD', 'Mười nghìn đô la Mỹ'],
    [
      '1234.56',
      'USD',
      'Một nghìn hai trăm ba mươi tư đô la Mỹ và năm mươi sáu xu',
    ],
    ['21.05', 'EUR', 'Hai mươi mốt euro và năm xu'],
    ['21.50', 'EUR', 'Hai mươi mốt euro và năm mươi xu'],
    ['105.50', 'CHF', 'Một trăm lẻ năm CHF và 50/100'],
    ['7.125', 'KWD', 'Bảy KWD và 125/1000'],
  ])
    t.equal(amountInVietnamese(amount, currency), words, `${amount}`);
  t.equal(amountInVietnamese('-5', 'VND'), null, 'a negative one: not said');
  t.equal(amountInVietnamese('', 'VND'), null, 'no amount: not said');
  t.end();
});

/** Reads the words back, by meaning alone: the other way round. */
function readBack(words: string): bigint {
  const digit: Record<string, number> = {
    không: 0,
    một: 1,
    mốt: 1,
    hai: 2,
    ba: 3,
    bốn: 4,
    tư: 4,
    năm: 5,
    lăm: 5,
    sáu: 6,
    bảy: 7,
    tám: 8,
    chín: 9,
  };
  let all = 0n;
  let billionless = 0;
  let group = 0;
  let last = 0;
  const closeGroup = (size: number) => {
    billionless += (group + last) * size;
    group = last = 0;
  };
  for (const w of words.split(' ')) {
    if (w in digit) last = digit[w];
    else if (w === 'trăm') [group, last] = [group + last * 100, 0];
    else if (w === 'mươi') [group, last] = [group + last * 10, 0];
    else if (w === 'mười') group += 10;
    else if (w === 'nghìn') closeGroup(1000);
    else if (w === 'triệu') closeGroup(1_000_000);
    else if (w === 'tỷ') {
      closeGroup(1);
      all = (all + BigInt(billionless)) * 1_000_000_000n;
      billionless = 0;
    } else if (w !== 'lẻ') throw new Error(`not a number word: ${w}`);
  }
  closeGroup(1);
  return all + BigInt(billionless);
}

test('the amount in words reads back as the same number', (t) => {
  let seed = 266;
  const next = (n: number) =>
    Math.floor(
      ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) /
        2147483648) *
        n
    );
  const wrong: string[] = [];
  const groups = [
    0, 0, 1, 4, 5, 10, 11, 14, 15, 21, 24, 25, 100, 101, 104, 555,
  ];
  for (let i = 0; i < 20000; i++) {
    let n = 0n;
    for (let g = next(6); g >= 0; g--)
      n = n * 1000n + BigInt(i % 2 ? next(1000) : groups[next(groups.length)]);
    const words = numberInVietnamese(n);
    if (readBack(words) !== n || /  |^ | $/.test(words))
      wrong.push(`${n}: ${words}`);
  }
  t.deepEqual(wrong.slice(0, 5), [], 'twenty thousand numbers');
  t.end();
});

const LONG =
  'Công ty Cổ phần Thương mại Dịch vụ và Sản xuất Mẫu Thử Nghiệm Phương Nam (synthetic)';
const FIVE_IN =
  'Giám đốc|Kế toán trưởng|Người nộp tiền|Người lập phiếu|Thủ quỹ';
const FIVE_OUT =
  'Giám đốc|Kế toán trưởng|Thủ quỹ|Người lập phiếu|Người nhận tiền';
/** Regime, its signatures in and out, whether the accounts show, its name. */
const REGIMES: [string, string, string, boolean, string][] = [
  ['tt133', FIVE_IN, FIVE_OUT, true, 'Đơn vị'],
  ['tt99', FIVE_IN, FIVE_OUT, true, 'Đơn vị'],
  ['cooperative', FIVE_IN, FIVE_OUT, true, 'Đơn vị'],
  [
    'micro',
    'Giám đốc|Kế toán trưởng|Người nộp tiền|Thủ quỹ',
    'Giám đốc|Kế toán trưởng|Thủ quỹ|Người nhận tiền',
    false,
    'Đơn vị',
  ],
  [
    'household',
    'Người đại diện|Người lập phiếu|Người nộp tiền',
    'Người đại diện|Người lập phiếu|Người nhận tiền',
    false,
    'Hộ, cá nhân kinh doanh',
  ],
];

const RECEIVED = 'Đã nhận đủ số tiền (viết bằng chữ):';
const BANK_PAPER = 'Chứng từ để ghi sổ là giấy báo hoặc sao kê của ngân hàng.';

interface Co {
  fyo: Fyo;
  account: (code: string) => Promise<string>;
  invoice: (kind: 'S' | 'P', amount: number) => Promise<string>;
  pay: (p: {
    kind: 'S' | 'P';
    invoices?: string[];
    on: string;
    amount: number;
    writeoff?: number;
    method?: string;
    draft?: boolean;
  }) => Promise<string>;
  print: (
    name: string,
    language?: string
  ) => Promise<{ model: Any; texts: string[]; runs: Any[]; pages: number }>;
}

/** Closed in the last test, whatever fails before it (else tape hangs). */
const opened: Fyo[] = [];

async function company(options: Record<string, unknown>): Promise<Co> {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Mẫu Thử (synthetic)',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      ...options,
    } as Any),
    fyo
  );
  const vn = options.country === 'Vietnam';
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType'],
    filters: { isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  /** By number in Vietnam, by type elsewhere. */
  const account = async (code: string) => {
    const types: Record<string, string> = {
      '1111': 'Cash',
      '131': 'Receivable',
      '331': 'Payable',
    };
    const hit = rows.find((r) =>
      vn
        ? String(r.accountNumber ?? '').startsWith(code)
        : r.accountType === types[code]
    );
    if (!hit) throw new Error(`no account ${code}`);
    return hit.name as string;
  };
  const income = rows.find((r) =>
    vn ? String(r.accountNumber).startsWith('511') : r.rootType === 'Income'
  ).name;
  const expense = rows.find((r) =>
    vn ? String(r.accountNumber).startsWith('642') : r.rootType === 'Expense'
  ).name;
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ writeOffAccount: expense } as Any);
  for (const role of ['Customer', 'Supplier'])
    await fyo.doc.getNewDoc('Party', { name: `${role} ${LONG}`, role }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ mẫu',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
    })
    .sync();
  const partyOf = (kind: 'S' | 'P') =>
    `${kind === 'S' ? 'Customer' : 'Supplier'} ${LONG}`;
  const typeOf = (kind: 'S' | 'P') =>
    kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice';
  return {
    fyo,
    account,
    async invoice(kind, amount) {
      const doc = fyo.doc.getNewDoc(typeOf(kind), {}, false) as Any;
      await doc.set('party', partyOf(kind));
      await doc.set('account', await account(kind === 'S' ? '131' : '331'));
      await doc.set('date', new Date(2026, 2, 2, 12));
      await doc.append('items', { item: 'Dịch vụ mẫu', quantity: 1 });
      await doc.items[0].set('rate', fyo.pesa(amount));
      await doc.sync();
      await doc.submit();
      return doc.name;
    },
    async pay({ kind, invoices = [], on, amount, writeoff, method, draft }) {
      const party = await account(kind === 'S' ? '131' : '331');
      const doc = fyo.doc.getNewDoc('Payment', {}, false) as Any;
      await doc.set('party', partyOf(kind));
      await doc.set('date', new Date(2026, 2, 2, 12));
      await doc.set('account', kind === 'S' ? party : on);
      await doc.set('paymentAccount', kind === 'S' ? on : party);
      for (const referenceName of invoices)
        await doc.append('for', {
          referenceType: typeOf(kind),
          referenceName,
          amount: fyo.pesa(amount / invoices.length),
        });
      await doc.set('paymentMethod', method ?? 'Cash');
      await doc.set('account', kind === 'S' ? party : on);
      await doc.set('paymentAccount', kind === 'S' ? on : party);
      if ((method ?? 'Cash') !== 'Cash') {
        await doc.set('referenceId', 'REF-1');
        await doc.set('clearanceDate', new Date(2026, 2, 2, 12));
      }
      await doc.set('amount', fyo.pesa(amount));
      if (writeoff) await doc.set('writeoff', fyo.pesa(writeoff));
      await doc.sync();
      if (!draft) await doc.submit();
      return doc.name;
    },
    async print(name, language) {
      const model = (
        await invokeAgentTool(fyo, 'get_print_data', {
          schemaName: 'Payment',
          name,
          ...(language ? { language } : {}),
        })
      ).result as Any;
      const out = await getPdfEngine().render(model);
      const dir = process.env.PACIOLI_RECEIPT_OUT;
      if (dir)
        fs.writeFileSync(
          path.join(
            dir,
            `266-${String(options.organizationType ?? options.country)}-${
              model.currency
            }-${name}-${model.language}-${model.status}.pdf`
          ),
          out.bytes
        );
      return {
        model,
        texts: out.texts.map((s) => s.replace(/[\u00a0\u202f]/g, ' ')),
        runs: out.runs ?? [],
        pages: out.pages,
      };
    },
  };
}

/** Strings on one line that overlap, or pass a margin. */
const collisions = (runs: Any[]) =>
  runs.flatMap((a, i) => [
    ...(a.x + a.width > 595.28 - 41 || a.x < 41 ? [`edge: ${a.text}`] : []),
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
const after = (texts: string[], label: string) =>
  texts[texts.indexOf(label) + 1];
const DOTTED = /^\.{20,}$/;

for (const [regime, signIn, signOut, accounts, unit] of REGIMES) {
  test(`${regime}: cash is a phiếu, a bank payment is not`, async (t) => {
    const co = await company({ country: 'Vietnam', organizationType: regime });
    const cash = await co.account('1111');
    const bank = await co.account('1121');
    for (const [kind, on, title, signs, debit, credit] of [
      ['S', cash, 'PHIẾU THU', signIn, '1111', '131'],
      ['P', cash, 'PHIẾU CHI', signOut, '331', '1111'],
      ['S', bank, 'XÁC NHẬN THU TIỀN QUA NGÂN HÀNG', '', '1121', '131'],
      ['P', bank, 'XÁC NHẬN THANH TOÁN QUA NGÂN HÀNG', '', '331', '1121'],
    ] as const) {
      const invoice = await co.invoice(kind, 1005000);
      const onBank = on === bank;
      const name = await co.pay({
        kind,
        invoices: [invoice],
        on,
        amount: 1005000,
        // The method's name says the opposite: it must not matter.
        method: onBank ? 'Cash' : 'Bank',
      });
      const { model, texts, runs, pages } = await co.print(name);
      const paper = model.vnPaymentPaper;
      t.ok(texts.includes(title), `${title}`);
      t.equal(
        paper.signatures.map((s: Any) => s.role).join('|'),
        signs,
        'who signs, in order'
      );
      t.deepEqual(
        paper.signatures.filter((s: Any) => !texts.includes(s.role)),
        [],
        'and each is drawn'
      );
      t.equal(
        texts.filter((s) => s === '(Ký, họ tên, đóng dấu)').length,
        /Giám đốc/.test(signs) ? 1 : 0,
        'the seal under the director only'
      );
      t.equal(texts.includes(RECEIVED), !onBank, 'received in full: cash');
      if (!onBank)
        t.ok(DOTTED.test(after(texts, RECEIVED)), 'left for the hand');
      t.equal(texts.includes(BANK_PAPER), onBank, 'the bank’s own paper');
      t.equal(
        after(texts, '(Viết bằng chữ)'),
        'Một triệu không trăm lẻ năm nghìn đồng',
        'in words'
      );
      t.equal(after(texts, 'Số tiền'), '1.005.000 VND', 'in figures');
      t.ok(texts.includes('Ngày 02 tháng 03 năm 2026'), 'the day');
      t.equal(
        after(texts, kind === 'S' ? 'Lý do nộp' : 'Lý do chi'),
        kind === 'S' ? `Thu tiền theo ${invoice}` : `Thanh toán ${invoice}`,
        'what it is for'
      );
      t.ok(DOTTED.test(after(texts, 'Địa chỉ')), 'no address: a line');
      t.ok(
        texts.some((s) => /^Địa chỉ: \.{20,}$/.test(s)),
        'nor the company’s: a line too, the law asks for it'
      );
      t.equal(
        after(texts, 'Hình thức'),
        onBank ? 'Tiền mặt' : 'Ngân hàng',
        'the method in Vietnamese'
      );
      t.ok(
        texts.some((s) => s.startsWith(`${unit}: `)),
        `the company is "${unit}"`
      );
      t.deepEqual(
        paper.accounts,
        accounts
          ? {
              debit: [await numberOf(co, debit)],
              credit: [await numberOf(co, credit)],
            }
          : null,
        'the accounts it posts to'
      );
      t.equal(
        texts.some((s) => s.startsWith('Nợ: ')),
        accounts,
        'shown where the form has them'
      );
      t.notOk(
        /Mẫu số|Thông tư|Quyển số|Giấy báo Có|Giấy báo Nợ|Ủy nhiệm chi/.test(
          texts.join('\n')
        ),
        'no form number, and not the bank’s own papers’ names'
      );
      t.deepEqual(collisions(runs), [], 'nothing collides');
      t.equal(pages, 1, 'one page');
    }
  });
}

/** The number of the account a code stands for. */
async function numberOf(co: Co, code: string) {
  return String(
    await co.fyo.getValue('Account', await co.account(code), 'accountNumber')
  );
}

test('a write-off, a draft, an older payment and other languages', async (t) => {
  const co = await company({ country: 'Vietnam', organizationType: 'tt133' });
  const { fyo } = co;
  const cash = await co.account('1111');
  const off = await numberOf(co, '642');
  const sale = await co.invoice('S', 110000);
  const draft = await co.pay({
    kind: 'S',
    invoices: [sale],
    on: cash,
    amount: 110000,
    writeoff: 10000,
    draft: true,
  });
  const accounts = {
    debit: [await numberOf(co, '1111'), off],
    credit: [await numberOf(co, '131')],
  };
  const d = await co.print(draft);
  t.deepEqual(
    [...d.model.vnPaymentPaper.accounts.debit].sort(),
    [...accounts.debit].sort(),
    'a draft: the accounts it will post to'
  );
  t.ok(d.texts.includes('BẢN NHÁP'), 'a draft says so');
  await ((await fyo.doc.getDoc('Payment', draft)) as Any).submit();
  const p = await co.print(draft);
  t.equal(after(p.texts, 'Số tiền đã thu'), '100.000 VND', 'the money');
  t.equal(
    after(p.texts, '(Viết bằng chữ)'),
    'Một trăm nghìn đồng',
    'the words are for the money that moved'
  );
  t.equal(after(p.texts, 'Chênh lệch ghi giảm'), '10.000 VND');
  t.equal(after(p.texts, 'Tổng công nợ được ghi giảm'), '110.000 VND');
  t.deepEqual(
    [
      [...p.model.vnPaymentPaper.accounts.debit].sort(),
      p.model.vnPaymentPaper.accounts.credit,
    ],
    [[...accounts.debit].sort(), accounts.credit],
    'the accounts, with the write-off’s'
  );

  for (const language of ['en', 'pl']) {
    const other = await co.print(draft, language);
    t.notOk('vnPaymentPaper' in other.model, `${language}: no new key`);
    t.ok(
      other.texts.includes(language === 'en' ? 'Receipt' : 'Wpłata'),
      `${language}: the title as before`
    );
  }

  // Written off in full: no cash was handed over, so nobody signs for it.
  const whole = await co.pay({
    kind: 'S',
    invoices: [await co.invoice('S', 50000)],
    on: cash,
    amount: 50000,
    writeoff: 50000,
  });
  const w = await co.print(whole);
  t.deepEqual(
    [w.model.vnPaymentPaper.title, w.model.vnPaymentPaper.signatures],
    ['Ghi giảm công nợ', []],
    'no money moved: it confirms no receipt'
  );
  t.ok(
    after(w.texts, 'Đối tượng').startsWith('Customer'),
    'nobody is named as who paid'
  );
  t.match(after(w.texts, 'Lý do'), /^Ghi giảm công nợ SINV-/, 'and why');
  t.notOk(
    w.texts.some((s) => /Viết bằng chữ|nộp|Không đồng/.test(s)),
    'and nothing is said to be received'
  );
  t.equal(after(w.texts, 'Số tiền đã thu'), '0 VND', 'the figures stay');

  // Posted before issue 271 with the party's role as its type.
  const older = await co.pay({ kind: 'P', on: cash, amount: 21000 });
  await fyo.db.update('Payment', { name: older, paymentType: 'Receive' });
  fyo.doc.removeFromCache('Payment', older);
  const o = await co.print(older);
  t.ok(o.texts.includes('PHIẾU CHI'), 'money paid out is a phiếu chi');
  t.ok(DOTTED.test(after(o.texts, 'Lý do chi')), 'no invoice: a line');

  await ((await fyo.doc.getDoc('Payment', older)) as Any).cancel();
  const c = await co.print(older);
  t.ok(c.texts.includes('ĐÃ HỦY'), 'cancelled says so');
  t.deepEqual(
    c.model.vnPaymentPaper.accounts,
    o.model.vnPaymentPaper.accounts,
    'and keeps the accounts it had posted to'
  );

  // Its list of invoices longer and longer, so that the page ends before,
  // in and after the signatures.
  const [line] = p.model.payment.for;
  const pagesSeen = new Set<number>();
  for (let n = 18; n < 44; n++) {
    const out = await getPdfEngine().render({
      ...p.model,
      payment: { ...p.model.payment, for: Array(n).fill(line) },
    });
    const runs = out.runs ?? [];
    pagesSeen.add(out.pages);
    const signed = runs.filter((r) =>
      /^\(Ký|^Đã nhận đủ|^Ngày \.|^Thủ quỹ/.test(r.text)
    );
    if (
      new Set(signed.map((r) => r.page)).size !== 1 ||
      runs.some((r) => r.y < 41) ||
      collisions(runs).length
    )
      t.fail(`${n} invoices: the signatures apart, or past the page`);
  }
  t.deepEqual([...pagesSeen], [1, 2], 'one page, then two');
});

test('a refund says so, and a payment names the day and method', async (t) => {
  const co = await company({ country: 'Vietnam', organizationType: 'tt133' });
  const { fyo } = co;
  const cash = await co.account('1111');
  const refund = async (kind: 'S' | 'P') => {
    const schema = kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice';
    // Paid first: a refund gives money back.
    const name = await co.invoice(kind, 1000);
    await co.pay({ kind, invoices: [name], on: cash, amount: 1000 });
    fyo.doc.removeFromCache(schema, name);
    const sale = (await fyo.doc.getDoc(schema, name)) as Any;
    const note = await sale.getReturnDoc();
    withReturnReason(note);
    await note.sync();
    await note.submit();
    const party = await co.account(kind === 'S' ? '131' : '331');
    const doc = fyo.doc.getNewDoc('Payment', {}, false) as Any;
    await doc.set('party', note.party);
    await doc.set('date', new Date(2026, 2, 2, 12));
    await doc.append('for', {
      referenceType: schema,
      referenceName: note.name,
      amount: note.outstandingAmount.abs(),
    });
    await doc.set('paymentMethod', 'Transfer');
    await doc.set('account', kind === 'S' ? cash : party);
    await doc.set('paymentAccount', kind === 'S' ? party : cash);
    await doc.set('referenceId', 'REF-1');
    await doc.set('clearanceDate', new Date(2026, 2, 3, 12));
    await doc.set('amount', note.outstandingAmount.abs());
    await doc.sync();
    await doc.submit();
    return { note: note.name as string, ...(await co.print(doc.name)) };
  };
  const out = await refund('S');
  t.ok(out.texts.includes('PHIẾU CHI'), 'a customer’s refund is paid out');
  t.equal(after(out.texts, 'Lý do chi'), `Hoàn tiền theo ${out.note}`);
  const back = await refund('P');
  t.ok(back.texts.includes('PHIẾU THU'), 'a supplier’s comes in');
  t.equal(after(back.texts, 'Lý do nộp'), `Thu tiền hoàn theo ${back.note}`);
  t.equal(after(out.texts, 'Hình thức'), 'Chuyển khoản', 'the method');
  t.equal(after(out.texts, 'Ngày đối chiếu'), '03/03/2026', 'the day');

  const named = await getPdfEngine().render({
    ...out.model,
    company: {
      ...out.model.company,
      address: { lines: ['1 Đường Mẫu', 'Hà Nội'] },
    },
    vnPaymentPaper: { ...out.model.vnPaymentPaper, method: 'Ví mẫu' },
  });
  t.ok(named.texts.includes('Địa chỉ: 1 Đường Mẫu, Hà Nội'), 'its address');
  t.ok(named.texts.includes('Ví mẫu'), 'another method keeps its name');
});

test('books in another currency, and a company elsewhere', async (t) => {
  const usd = await company({
    country: 'Vietnam',
    currency: 'USD',
    organizationType: 'tt133',
  });
  const cash = await usd.account('1111');
  const name = await usd.pay({ kind: 'S', on: cash, amount: 1234.56 });
  const p = await usd.print(name);
  t.equal(
    after(p.texts, '(Viết bằng chữ)'),
    'Một nghìn hai trăm ba mươi tư đô la Mỹ và năm mươi sáu xu'
  );

  const us = await company({ country: 'United States', currency: 'USD' });
  const there = await us.pay({
    kind: 'S',
    on: await us.account('1111'),
    amount: 100,
  });
  const vi = await us.print(there, 'vi');
  t.notOk('vnPaymentPaper' in vi.model, 'a US company in Vietnamese: no key');
  t.ok(vi.texts.includes('Phiếu thu'), 'and its paper is as before');
});

test('close', async () => {
  for (const fyo of opened) await closeTestFyo(fyo, __filename);
});
