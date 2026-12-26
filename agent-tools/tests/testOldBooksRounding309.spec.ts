/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 309: an old trial balance in whole đồng of books that aren't. The old
 * software's rounding is named only where the old journal shows it: the
 * account's exact total, rounded, is the trial balance's figure.
 * Made-up vouchers and companies (shared rule 9).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { formatUnits, parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { comparePeriod } from '../oldBooks/comparePeriod';
import { readOldFile } from '../oldBooks/file';
import { canBeOfEarlierDays, withOldRounding } from '../oldBooks/oldRounding';
import { setSourcesDir } from '../sources/store';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-rounding-'));
const DAY = '2027-01-01';
let seq = 0;
const vouchersOf = (amount: string) => [
  ['05/01/2027', 'PC-001', '6422', '3388', amount],
  ['06/01/2027', 'PC-002', '6422', '3388', amount],
  ['07/01/2027', 'PC-003', '6422', '1111', '500'],
];
/** Each line twice, once from each side, as the old software prints it. */
const journalOf = (each: string) =>
  vouchersOf(each)
    .flatMap(([day, no, debit, credit, amount]) => {
      const head = [day, no, day, '', `Chứng từ ${no}`, 'v', '', ''];
      return [
        [...head, debit, credit, amount, ''].join(','),
        [...head, credit, debit, '', amount].join(','),
      ];
    })
    .join('\n');
const JOURNAL = journalOf('1000000.4');
/** Costs on 6422 and what is owed on 3388, as the old software prints them. */
const sheet = (cost: string, owed: string, cash = '4500') =>
  [
    `1111,Tiền mặt,5000,,,500,${cash},`,
    `3388,Phải trả khác,,,,${owed},,${owed}`,
    '4111,Vốn góp,,5000,,,,5000',
    `6422,Chi phí QLDN,,,${cost},,${cost},`,
  ].join('\n');

async function company(posted: number, each = '1000000.4') {
  const fyo: Fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Làm Tròn Mẫu (synthetic)',
    country: 'Vietnam',
    organizationType: 'tt133',
    fiscalYearStart: DAY,
    fiscalYearEnd: '2027-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  setSourcesDir(path.join(root, `c${++seq}`));
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `old-rounding-${++seq}`,
        agentId: 'old-rounding',
        reason: 'test',
        ...input,
      })
    ).result as any;
  const { drafts } = await write('import_opening_balances', {
    content: '1111,Tiền mặt,,,,,5000,\n4111,Vốn góp,,,,,,5000',
    date: DAY,
  });
  const { documents } = await write('import_journal', {
    layout: 'nkc',
    content: journalOf(each),
  });
  for (const { name } of [drafts[0], ...documents.slice(0, posted)])
    await ((await fyo.doc.getDoc('JournalEntry', name)) as any).submit();
  const compare = (
    trialBalance: string,
    journal: string | null = JOURNAL,
    days = { fromDate: DAY, toDate: '2027-01-31' }
  ) =>
    write('compare_old_trial_balance', {
      trialBalance,
      fileName: 'CDSPS 01-2027.csv',
      ...days,
      ...(journal ? { journal, journalFileName: 'NKC 2027.csv' } : {}),
    });
  return { fyo, compare };
}
/** "6422 debit: import, old software, rest", of each figure that differs. */
const partsIn = (c: any) =>
  [...c.differences, ...c.rounded]
    .flatMap((l: any) =>
      Object.entries(l.figures)
        .filter(([, f]) => f)
        .map(
          ([m, f]: [string, any]) =>
            `${l.code as string} ${m}: ${f.ofItRounding as string}, ${
              (f.ofOldRounding as string) ?? 'none'
            }, ${f.unexplained as string}`
        )
    )
    .sort();

test('309 rounding: the journal’s totals, rounded, are the old figures', async (t) => {
  const { fyo, compare } = await company(3);
  const right = sheet('2000501', '2000001');
  const c = await compare(right);
  t.equal(c.outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.deepEqual(partsIn(c), [
    '3388 closing: 0.80, 0.20, 0.00',
    '3388 credit: -0.80, -0.20, 0.00',
    '6422 closing: -0.80, -0.20, 0.00',
    '6422 debit: -0.80, -0.20, 0.00',
  ]);
  t.deepEqual(
    c.causes.accounts.map((a: any) => [a.code, a.rest, a.ofOldRounding]),
    [
      [
        '3388',
        { debit: '0.00', credit: '-0.20' },
        { debit: '0.00', credit: '-0.20' },
      ],
      [
        '6422',
        { debit: '-0.20', credit: '0.00' },
        { debit: '-0.20', credit: '0.00' },
      ],
    ]
  );
  t.equal(c.causes.skippedNumbers, null, 'no voucher is looked for');

  const plain = await compare(right, null);
  t.equal(plain.outcome, 'DOES_NOT_MATCH', 'without the journal: not shown');
  t.ok(partsIn(plain).includes('6422 debit: -0.80, none, -0.20'));

  const more = await compare(sheet('2000502', '2000002'));
  t.equal(more.outcome, 'DOES_NOT_MATCH', 'a đồng more: not that rounding');
  t.ok(partsIn(more).includes('6422 debit: -0.80, none, -1.20'));

  const cut = await compare(sheet('2000500', '2000000'));
  t.equal(cut.outcome, 'MATCHES', 'cut off to the amount that is here too');

  const exact = await compare(
    right.replace('4500,', '4500.5,').replace(',5000,,,500,', ',5000.5,,,500,')
  );
  t.ok(
    partsIn(exact).includes('6422 debit: -0.80, none, -0.20'),
    'a file that isn’t in whole amounts doesn’t round'
  );
  await fyo.close();
});

const u = (n: string) => parseUnits(n)!;
/** `rests`: the journal less the file, on the credit side. */
function rounded(
  file: string,
  here: [code: string, opening: string, credit: string][],
  rests: [code: string, credit: string][],
  moves: { from: string; to: string; amount: null }[] = []
) {
  const old = readOldFile(file, new Map());
  const period = comparePeriod({
    file: old,
    pacioli: here.map(([code, opening, credit]) => ({
      code,
      name: code,
      parent: null,
      opening: u(opening),
      debit: u('0'),
      credit: u(credit),
    })),
    moves,
    rounding: new Map(),
    isStart: false,
    decimals: 2,
  });
  const none = { debit: u('0'), credit: u('0') };
  const { period: now, byAccount } = withOldRounding(
    period,
    {
      accounts: rests.map(([code, credit]) => ({
        code,
        explained: none,
        rest: { debit: u('0'), credit: u(credit) },
      })),
    },
    old
  );
  return {
    outcome: now.outcome,
    parts: [...now.differences, ...now.rounded].flatMap((l) =>
      (['credit', 'closing'] as const).map((m) => {
        const f = l.figures[m];
        return `${l.code} ${m} ${f?.oldRounding ? 'old' : 'none'} ${
          f ? formatUnits(f.rest, 2) : 'agrees'
        }`;
      })
    ),
    accounts: [...byAccount.keys()],
  };
}

test('309 rounding: an opening balance counts for the closing one', (t) => {
  const file = '1111,Tiền mặt,5000,,,1,4999,\n4111,Vốn góp,,5000,,,,5000';
  t.deepEqual(
    rounded(
      file,
      [
        ['1111', '5000', '0.6'],
        ['4111', '-5000', '0'],
      ],
      [['1111', '-0.4']]
    ),
    {
      outcome: 'MATCHES_APART_FROM_ROUNDING',
      parts: ['1111 credit old 0.00', '1111 closing old 0.00'],
      accounts: ['1111'],
    }
  );
  t.end();
});

test('309 rounding: a total that was cut off isn’t named', (t) => {
  // 1.6 in the journal, twice 0.8: here 2, cut off 1, and rounded it is 2.
  const r = rounded(
    '1111,Tiền mặt,5000,,,1,4999,\n4111,Vốn góp,,5000,,,,5000',
    [
      ['1111', '5000', '2'],
      ['4111', '-5000', '0'],
    ],
    [['1111', '0.6']]
  );
  t.equal(r.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(r.parts, ['1111 credit none 1.00', '1111 closing none -1.00']);
  t.end();
});

test('309 rounding: two old accounts behind one figure aren’t named', (t) => {
  const file = '4118,Quỹ,,,,1,,1\n441,Nguồn vốn,,,,1,,1';
  const r = rounded(
    file,
    [['4118', '0', '1.6']],
    [['4118', '-0.4']],
    [{ from: '441', to: '4118', amount: null }]
  );
  t.equal(r.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(r.accounts, [], JSON.stringify(r.parts));
  t.end();
});

test('309 rounding: the month after, and the way on', async (t) => {
  const { fyo, compare } = await company(3);
  const FEB = { fromDate: '2027-02-01', toDate: '2027-02-28' };
  /** February without a movement, as the old software prints it. */
  const feb = (cost: string, owed: string) =>
    [
      '1111,Tiền mặt,4500,,,,4500,',
      `3388,Phải trả khác,,${owed},,,,${owed}`,
      '4111,Vốn góp,,5000,,,,5000',
      `6422,Chi phí QLDN,${cost},,,,${cost},`,
    ].join('\n');
  const c = await compare(feb('2000501', '2000001'), null, FEB);
  t.equal(c.outcome, 'DOES_NOT_MATCH', 'these days don’t show it');
  t.ok(partsIn(c).includes('6422 opening: -0.80, none, -0.20'));
  t.deepEqual(c.roundedBefore, { compareFrom: DAY });

  const off = await compare(feb('2000503', '2000003'), null, FEB);
  t.equal(off.roundedBefore, null, 'more than rounding can do');

  const next = await compare(feb('2000501', '2000001'), null, {
    fromDate: '2028-01-01',
    toDate: '2028-01-31',
  });
  t.equal(next.outcome, 'DOES_NOT_MATCH');
  t.equal(next.roundedBefore, null, 'not from the day it starts on already');

  const both = await compare(sheet('2000501', '2000001'), JOURNAL, {
    ...FEB,
    fromDate: DAY,
  });
  t.equal(both.outcome, 'MATCHES_APART_FROM_ROUNDING', 'from that day it is');
  t.equal(both.roundedBefore, null);
  const start = await compare(sheet('2000501', '2000001'), null);
  t.equal(start.roundedBefore, null, 'nothing is before the first day');
  await fyo.close();
});

test('309 rounding: the same amount in both is no difference', async (t) => {
  // Rounded by the import to 2,000,500, and by the old software too.
  const { fyo, compare } = await company(3, '1000000.2');
  for (const journal of [null, journalOf('1000000.2')]) {
    const c = await compare(sheet('2000500', '2000000'), journal);
    t.equal(c.outcome, 'MATCHES', journal ? 'with the journal' : 'without it');
    t.deepEqual(partsIn(c), []);
  }
  const off = await compare(sheet('2000501', '2000000'), null);
  t.equal(off.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(
    partsIn(off).map((p) => p.split(':')[0]),
    ['6422 closing', '6422 debit'],
    'only the account that differs'
  );
  await fyo.close();
});

test('309 rounding: what can come from earlier days', (t) => {
  const can = (rests: Record<string, string>, isWhole = true) =>
    canBeOfEarlierDays(
      {
        outcome: 'DOES_NOT_MATCH',
        differences: [
          {
            figures: Object.fromEntries(
              Object.entries(rests).map(([m, rest]) => [m, { rest: u(rest) }])
            ),
          },
        ] as any,
      },
      { isWhole }
    );
  t.ok(can({ opening: '-0.2', closing: '-0.2' }));
  // Old balance 0.4, printed 0; with 0.2 more it is printed 1.
  t.ok(can({ closing: '-0.8' }), 'only the closing one was rounded up');
  t.notOk(can({ opening: '-1', closing: '-1' }), 'a whole đồng');
  t.notOk(can({ opening: '-1' }), 'in one of them too');
  t.notOk(can({ opening: '0.2', closing: '-1' }));
  t.notOk(can({ debit: '0.2', closing: '0.2' }), 'a movement differs');
  t.notOk(can({ credit: '0.2', closing: '-0.2' }));
  t.notOk(can({ opening: '0.2', closing: '0.2' }, false), 'not in whole đồng');
  t.end();
});

test('309 rounding: beside another cause, only its own part', async (t) => {
  const { fyo, compare } = await company(2);
  const c = await compare(sheet('2000501', '2000001'));
  t.equal(c.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(partsIn(c), [
    '1111 closing: 0.00, none, 500.00',
    '1111 credit: 0.00, none, -500.00',
    '3388 closing: 0.80, 0.20, 0.00',
    '3388 credit: -0.80, -0.20, 0.00',
    '6422 closing: -0.80, -0.20, -500.00',
    '6422 debit: -0.80, -0.20, -500.00',
  ]);
  t.deepEqual(
    c.causes.found.map((x: any) => [x.kind, x.voucher.no]),
    [['notPosted', 'PC-003']]
  );
  await fyo.close();
  setSourcesDir(null);
  fs.rmSync(root, { recursive: true, force: true });
});
