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
import { invokeAgentTool } from '../invoke';
import { setSourcesDir } from '../sources/store';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-rounding-'));
const DAY = '2027-01-01';
let seq = 0;
const VOUCHERS = [
  ['05/01/2027', 'PC-001', '6422', '3388', '1000000.4'],
  ['06/01/2027', 'PC-002', '6422', '3388', '1000000.4'],
  ['07/01/2027', 'PC-003', '6422', '1111', '500'],
];
/** Each line twice, once from each side, as the old software prints it. */
const JOURNAL = VOUCHERS.flatMap(([day, no, debit, credit, amount]) => {
  const head = [day, no, day, '', `Chứng từ ${no}`, 'v', '', ''];
  return [
    [...head, debit, credit, amount, ''].join(','),
    [...head, credit, debit, '', amount].join(','),
  ];
}).join('\n');
/** Costs on 6422 and what is owed on 3388, as the old software prints them. */
const sheet = (cost: string, owed: string, cash = '4500') =>
  [
    `1111,Tiền mặt,5000,,,500,${cash},`,
    `3388,Phải trả khác,,,,${owed},,${owed}`,
    '4111,Vốn góp,,5000,,,,5000',
    `6422,Chi phí QLDN,,,${cost},,${cost},`,
  ].join('\n');

async function company(posted: number) {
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
    content: JOURNAL,
  });
  for (const { name } of [drafts[0], ...documents.slice(0, posted)])
    await ((await fyo.doc.getDoc('JournalEntry', name)) as any).submit();
  const compare = (trialBalance: string, journal: string | null = JOURNAL) =>
    write('compare_old_trial_balance', {
      trialBalance,
      fileName: 'CDSPS 01-2027.csv',
      fromDate: DAY,
      toDate: '2027-01-31',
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
  t.ok(
    partsIn(cut).includes('6422 debit: -0.80, none, 0.80'),
    'cut off, not rounded: not named either'
  );

  const exact = await compare(
    right.replace('4500,', '4500.5,').replace(',5000,,,500,', ',5000.5,,,500,')
  );
  t.ok(
    partsIn(exact).includes('6422 debit: -0.80, none, -0.20'),
    'a file that isn’t in whole amounts doesn’t round'
  );
  await fyo.close();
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
  fs.rmSync(root, { recursive: true, force: true });
});
