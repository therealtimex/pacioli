/**
 * Task vn10 (#198): loans made, Circular 133 Điều 81: under other
 * receivables once they have an account of their own, 12883, whose name says
 * so.
 *
 * A synthetic TT133 company, in millions, worked by hand. One account,
 * 12883, is a third deposit first (under 128, beside 12881 and 12882) and is
 * then named as loans:
 * - 2025: 1281 50, 1288 100, 12881 10, 12882 20, 12883 30, 1388 5.
 * - 2026: lent from the bank 60, paid back 25, and 40 moved from 1288 by a
 *   journal entry: 12883 ends at 105 and 1288 at 60.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { STATUTORY_FORMS } from 'regional/forms';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { loansMadeAccounts } from '../forms/validate';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const own = new Map<string, string>();
async function je(date: string, lines: [string, number][]) {
  const rest = -lines.reduce((sum, [, v]) => sum + v, 0);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    accounts: [...lines, ...(rest ? [['4111', rest] as const] : [])].map(
      ([code, v]) => ({
        account: own.get(code) ?? accountName(code),
        debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
        credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
      })
    ),
  });
  await doc.sync();
  await doc.submit();
}
const read = async (tool: string, id: string, args: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, { form: id, ...args })).result as Any;
const END = { asOf: '2026-12-31' };
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const num = (f: Any, code: string, column = 'current') =>
  Number(f.lines.find((l: Any) => l.code === code).amounts[column]) / 1000000;
/** [investments, other receivables] on each form, this year and last. */
const placed = async () => {
  const a = await read('get_statutory_form', 'VN-B01a-DNN', END);
  const b = await read('get_statutory_form', 'VN-B01b-DNN', END);
  const v2 = await read('get_statutory_form', 'VN-B09-DNN-V02', END);
  const v3 = await read('get_statutory_form', 'VN-B09-DNN-V03', END);
  const of = (c: string) => ({
    b01a: [num(a, '122', c), num(a, '134', c)],
    b01b: [num(b, '123', c), num(b, '133', c)],
    notes: [num(v2, '2b', c), num(v3, '3c', c)],
  });
  return {
    current: of('current'),
    opening: of('opening'),
    all: [a, b, v2, v3],
  };
};
const same = (x: number, y: number) => ({
  b01a: [x, y],
  b01b: [x, y],
  notes: [x, y],
});
const name12883 = async (label: string) => {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Account, own.get('12883')!);
  await doc.setAndSync('label', label);
};

test('setup, and a company without 12883: nothing said, nothing moved', async (t) => {
  await je('2025-06-30', [
    ['1281', 50],
    ['1288', 100],
    ['1388', 5],
  ]);
  const p = await placed();
  t.deepEqual(p.current, same(150, 5), 'all of 128 is held to maturity');
  t.ok(
    p.all.every((f) => f.loansMade === undefined),
    'no word on an account it does not have'
  );
  t.end();
});

test('a third deposit numbered 12883 stays where it is, and the form says why', async (t) => {
  for (const [code, name] of [
    ['12881', 'Tiền gửi ngân hàng A (thử nghiệm)'],
    ['12882', 'Tiền gửi ngân hàng B (thử nghiệm)'],
    ['12883', 'Tiền gửi ngân hàng C (thử nghiệm)'],
  ])
    own.set(
      code,
      (await createSubAccount(fyo, { parent: '128', code, name })).name
    );
  await je('2025-12-31', [
    ['12881', 10],
    ['12882', 20],
    ['12883', 30],
  ]);
  await je('2026-03-01', [['1121-02', 200]]);
  await je('2026-04-01', [
    ['12883', 60],
    ['1121-02', -60],
  ]);
  await je('2026-09-01', [
    ['12883', -25],
    ['1121-02', 25],
  ]);
  await je('2026-10-01', [
    ['12883', 40],
    ['1288', -40],
  ]);
  for (const label of [
    '',
    'Tiền gửi chờ vay',
    'Tài khoản 12883',
    'Loaned-out vault',
  ]) {
    if (label) await name12883(label);
    const p = await placed();
    t.deepEqual(
      [p.current, p.opening],
      [same(245, 5), same(210, 5)],
      `${label || 'as opened'}: 50 + 60 + 10 + 20 + 105, all in investments`
    );
    t.ok(
      p.all.every(
        (f) =>
          f.loansMade.length === 1 &&
          f.loansMade[0].counted === false &&
          f.loansMade[0].account.includes('12883') &&
          f.checks.every((c: Any) => c.ties) &&
          f.leftOut.length === 0
      ),
      `${label || 'as opened'}: each form names it, and still ties`
    );
  }
  t.end();
});

test('named as loans, it is under other receivables on every form', async (t) => {
  for (const label of [
    'Cho vay công ty D',
    'CHO VAY NGAN HAN',
    'Loan to D',
    'Short-term loans',
  ]) {
    await name12883(label);
    const p = await placed();
    t.deepEqual(
      [p.current, p.opening],
      [same(140, 110), same(180, 35)],
      `${label}: 105 (30 last year) moved, nothing lost`
    );
    for (const f of p.all) {
      t.ok(
        f.loansMade.length === 1 && f.loansMade[0].counted,
        `${f.form.id}: says so`
      );
      t.ok(f.loansMade[0].account.includes(label), `${f.form.id}: by name`);
      t.ok(
        f.checks.every((c: Any) => c.ties),
        `${f.form.id}: ties`
      );
      t.deepEqual(f.leftOut, [], `${f.form.id}: nothing left out`);
      t.deepEqual(f.coverage.unmapped, [], `${f.form.id}: every account read`);
      const parts = f.lines
        .flatMap((l: Any) => l.trace)
        .flatMap((x: Any) => x.terms ?? [])
        .flatMap((x: Any) => x.accounts ?? [])
        .filter((x: Any) => x.accountNumber === '12883');
      t.ok(
        (parts.length > 0 || f.form.id === 'VN-B09-DNN-V02') &&
          parts.every((x: Any) => !('mappedAs' in x)),
        `${f.form.id}: its source has the account's own number`
      );
    }
  }
  t.end();
});

test('another account of its own under 128 is no loan', async (t) => {
  const b = await read('get_statutory_form', 'VN-B01b-DNN', END);
  const child = (
    await createSubAccount(fyo, {
      parent: '128',
      code: '12889',
      name: 'Trái phiếu (thử nghiệm)',
    })
  ).name;
  own.set('12889', child);
  await je('2026-11-01', [['12889', 7]]);
  const after = await read('get_statutory_form', 'VN-B01b-DNN', END);
  t.equal(num(after, '123') - num(b, '123'), 7, '12889 is not 12883');
  t.equal(num(after, '133'), num(b, '133'), 'and moves no loan');
  t.end();
});

test('cash flow: lent on 23, paid back on 24; the move from 1288 is on neither', async (t) => {
  for (const label of ['Cho vay công ty D', 'Tiền gửi ngân hàng C']) {
    await name12883(label);
    const f = await read('get_statutory_form', 'VN-B03-DNN', YEAR);
    t.deepEqual(
      [Math.abs(num(f, '23')), Math.abs(num(f, '24'))],
      [60, 25],
      `${label}: 60 lent, 25 back, 40 moved is no cash`
    );
  }
  t.end();
});

test('on paper and in the CSV the account is named, and a deposit’s way out', async (t) => {
  for (const [label, words] of [
    ['Cho vay công ty D', /counted as loans made/],
    ['Tiền gửi ngân hàng C', /its name doesn't say it is loans/],
  ] as const) {
    await name12883(label);
    for (const id of [
      'VN-B01a-DNN',
      'VN-B01b-DNN',
      'VN-B09-DNN-V02',
      'VN-B09-DNN-V03',
    ]) {
      const paper = await read('print_statutory_form', id, END);
      const csv = await read('get_statutory_form', id, {
        ...END,
        format: 'csv',
      });
      for (const [where, text] of [
        ['PDF', paper.model.checks.join('\n')],
        ['CSV', String(csv.csv)],
      ]) {
        const said = text.split('\n').filter((l: string) => words.test(l));
        t.ok(
          said.length === 1 &&
            said[0].includes(label) &&
            said[0].includes('12883') &&
            !said[0].includes('))'),
          `${id} ${where}: ${label}`
        );
      }
    }
  }
  t.end();
});

test('what the forms say: how to open it until it is there, and no advice to rename', async (t) => {
  /** Form, where loans belong, and where the account is until it counts. */
  const IDS: [string, string, string][] = [
    ['VN-B01a-DNN', '134', '122'],
    ['VN-B01b-DNN', '133', '123'],
    ['VN-B09-DNN-V02', 'V.3 c', 'V.2 b'],
    ['VN-B09-DNN-V03', 'V.3 c', 'V.2 b'],
  ];
  // 12883 has entries by now, so its name can't be changed: the words don't ask.
  const refused = await invokeAgentTool(fyo, 'rename_account', {
    account: '12883',
    newName: 'Cho vay',
  }).then(
    () => null,
    (e: Any) => e.code
  );
  t.ok(refused, `renaming a used account is refused: ${refused}`);
  for (const [label, counted] of [
    ['Tiền gửi ngân hàng C', false],
    ['Cho vay công ty D', true],
  ] as const) {
    await name12883(label);
    for (const [id, right, now] of IDS) {
      const f = await read('get_statutory_form', id, END);
      const note = String(f.form.statusNote);
      t.equal(
        /open account 12883/.test(note),
        !counted,
        `${id}: how to open it`
      );
      t.match(
        note,
        /Loans made (\(|that are )kept in 1288/,
        `${id}: of 1288 only`
      );
      t.equal(f.loansMade[0].receivables, right, `${id}: where loans belong`);
      t.equal(
        f.loansMade[0].line,
        counted ? right : now,
        `${id}: the line it is on`
      );
      const paper = await read('print_statutory_form', id, END);
      const said = paper.model.checks.find((c: string) => c.includes(label));
      t.notOk(/in its name|vào tên/.test(said), `${id}: no advice to rename`);
      if (!counted)
        t.ok(
          said.includes(
            `your accountant moves it to other receivables (${right})`
          ),
          `${id}: who moves it, and where`
        );
    }
  }
  t.end();
});

test('which accounts are read as loans: 12883 by name, and every account under it', (t) => {
  const def = STATUTORY_FORMS.find((f) => f.id === 'VN-B01a-DNN')!;
  const acc = (
    name: string,
    accountNumber: string | null,
    parentAccount: string
  ) => ({ name, accountNumber, parentAccount });
  const chart = [
    acc('Kỳ hạn 3 tháng', null, 'Ngân hàng E'),
    acc('Ngân hàng E', null, '12883 - Cho vay'),
    acc('12883 - Cho vay', '12883', '128'),
    acc('12883-01 - Công ty F', '12883-01', '12883 - Cho vay'),
    acc('12884 - Cho vay', '12884', '128'),
    acc('1288 - Cho vay', '1288', '128'),
  ];
  t.deepEqual(
    [...loansMadeAccounts(def, chart).read].sort(),
    [
      '12883 - Cho vay',
      '12883-01 - Công ty F',
      'Kỳ hạn 3 tháng',
      'Ngân hàng E',
    ].sort(),
    'at any depth, in any order; no other number'
  );
  const other = STATUTORY_FORMS.find((f) => f.id === 'VN-B09-DNN-V01')!;
  t.deepEqual(
    loansMadeAccounts(other, chart),
    { own: [], read: new Set() },
    'a form without the rule: none'
  );
  t.end();
});

// A second company: one numbered account per borrower under 12883.
const fyo2 = getTestFyo();
setupVnTestFyo(fyo2, `${__filename}-2`, { fiscalYear: 2026 });
test('one numbered account per borrower under 12883: all of them are loans', async (t) => {
  const add = async (parent: string, code: string, name: string) =>
    (await createSubAccount(fyo2, { parent, code, name })).name;
  await add('128', '12883', 'Cho vay');
  const a = await add('12883', '12883-01', 'Công ty F (thử nghiệm)');
  const b = await add('12883', '12883-02', 'Công ty G (thử nghiệm)');
  const doc = fyo2.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-01',
    accounts: [
      [a, 50],
      [b, 34],
      [accountName('4111'), -84],
    ].map(([account, v]) => ({
      account,
      debit: fyo2.pesa(Number(v) > 0 ? Number(v) * 1000000 : 0),
      credit: fyo2.pesa(Number(v) < 0 ? -Number(v) * 1000000 : 0),
    })),
  });
  await doc.sync();
  await doc.submit();
  for (const [id, investments, receivables] of [
    ['VN-B01a-DNN', '122', '134'],
    ['VN-B01b-DNN', '123', '133'],
    ['VN-B09-DNN-V02', '2b', null],
    ['VN-B09-DNN-V03', null, '3c'],
  ] as const) {
    const f = (
      await invokeAgentTool(fyo2, 'get_statutory_form', { form: id, ...END })
    ).result as Any;
    if (investments) t.equal(num(f, investments), 0, `${id}: not investments`);
    if (receivables) t.equal(num(f, receivables), 84, `${id}: 50 + 34`);
    t.deepEqual(
      [f.leftOut, f.checks.filter((c: Any) => !c.ties)],
      [[], []],
      `${id}: nothing left out, every check ties`
    );
    t.ok(f.loansMade.length === 1 && f.loansMade[0].counted, `${id}: says so`);
  }
  t.end();
});

closeTestFyo(fyo, __filename);
closeTestFyo(fyo2, `${__filename}-2`);
