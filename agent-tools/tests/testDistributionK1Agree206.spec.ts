/**
 * agent r206 (Product/UX r156b S2): draft_shareholder_distribution's
 * proportion check reads the year's distributions per shareholder exactly
 * as get_form_1120s_summary's K-1s do (usForm1120S's yearDistributions).
 *
 * Product/UX's case: an S corporation from 2025, Alex 60 and Riley 40.
 * Its 2025 distributions were booked before core r109, when the
 * distributions line took no party: Alex's 30,000 and Riley's 10,000 +
 * 1,000 through Distributions Payable rows naming them, and 7,000 naming
 * nobody. Riley's 5,000 drafted at the year's end must read Alex 30,000
 * and Riley 11,000 before it (the K-1s' box 16 D), not "Alex 0.00, 0%",
 * and say the 7,000 in words.
 * All names and figures are made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  ensureSCorpAccounts,
  SHAREHOLDER_DISTRIBUTIONS,
} from 'models/sCorp/accounts';
import { SHAREHOLDING } from 'models/sCorp/shareholding';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const ALEX = 'Alex Park (synthetic)';
const RILEY = 'Riley Chen (synthetic)';
const PAYABLE = 'Distributions Payable';
const DIST = SHAREHOLDER_DISTRIBUTIONS;
let f: Fyo;
let bank = '';
let seq = 0;

async function post(date: string, rows: [string, number, number, string?][]) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  await je.submit();
}

const holding = (party: string, shares: number) =>
  f.doc
    .getNewDoc(SHAREHOLDING, {
      party,
      shares,
      effectiveFrom: parseCalendarDate('2025-01-01'),
      kind: 'issued',
      changeDate: parseCalendarDate('2025-01-01'),
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    } as DocValueMap)
    .sync();

const draft = async (party: string, amount: string, date: string) =>
  (
    await invokeAgentTool(f, 'draft_shareholder_distribution', {
      idempotencyKey: `k1-agree-206-${++seq}`,
      agentId: 'dist-agent',
      reason: 'agent r206 test',
      party,
      amount,
      date,
      bankAccount: bank,
    })
  ).result as Any;
const proportion = (out: Any) =>
  (out.checks as Any[]).find((c) => c.check === 'proportion');
const k1 = async () =>
  (
    (await invokeAgentTool(f, 'get_form_1120s_summary', { taxYear: '2025' }))
      .result as Any
  ).k1.map((x: Any) => [x.shareholder, x.distributions]);
const before = (p: Any) =>
  // The check counts this one in; take it out to compare with the K-1s.
  p.details.shareholders.map((x: Any) => [x.party, x.distributions]);

test('setup: Alex 60, Riley 40; 2025 distributions booked before core r109', async (t) => {
  // Ungated: the history posts directly, as books from before r109 did.
  f = getTestFyo();
  const options = await resolveSetupWizardOptions(f, {
    companyName: 'Harbor Distributions (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 's-corp',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, f);
  await ensureSCorpAccounts(f);
  for (const name of [ALEX, RILEY])
    await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await holding(ALEX, 60);
  await holding(RILEY, 40);
  const parent = await f.doc.getDoc('Account', 'Current Liabilities');
  await f.doc
    .getNewDoc('Account', {
      name: PAYABLE,
      parentAccount: 'Current Liabilities',
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
  [{ name: bank }] = (await f.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  await post('2025-03-01', [
    ['Cash', 100000, 0],
    ['Sales', 0, 100000],
  ]);
  // Declared to the payable (its row names the shareholder), then paid.
  for (const [date, party, amount] of [
    ['2025-06-30', ALEX, 30000],
    ['2025-06-30', RILEY, 10000],
  ] as const) {
    await post(date, [
      [DIST, amount, 0],
      [PAYABLE, 0, amount, party],
    ]);
    await post(date, [
      [PAYABLE, amount, 0, party],
      ['Cash', 0, amount],
    ]);
  }
  // Declared on its own entry (only the payable row names Riley), paid later.
  await post('2025-09-30', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, RILEY],
  ]);
  await post('2025-10-01', [
    [PAYABLE, 1000, 0, RILEY],
    ['Cash', 0, 1000],
  ]);
  // Naming nobody.
  await post('2025-10-15', [
    [DIST, 7000, 0],
    ['Cash', 0, 7000],
  ]);
  t.deepEqual(
    await k1(),
    [
      [ALEX, '30000.00'],
      [RILEY, '11000.00'],
    ],
    "the 1120-S's K-1s: box 16 D Alex 30,000, Riley 11,000"
  );
  t.end();
});

test("Product/UX r156b S2: Riley's 5,000 reads the K-1s' figures, and the 7,000 naming nobody in words", async (t) => {
  const out = await draft(RILEY, '5000.00', '2025-12-20');
  const p = proportion(out);
  t.deepEqual(
    before(p),
    [
      [ALEX, '30000.00'],
      [RILEY, '16000.00'],
    ],
    'Alex 30,000 (not 0.00); Riley 11,000 + this 5,000'
  );
  t.deepEqual(
    p.details.shareholders.map((x: Any) => [
      x.party,
      x.distributionPercent,
      x.sharePercent,
      x.difference,
    ]),
    [
      [ALEX, '65.2174', '60.0000', '5.2174'],
      [RILEY, '34.7826', '40.0000', '-5.2174'],
    ],
    '30,000 / 46,000 and 16,000 / 46,000 against 60/40'
  );
  t.equal(p.status, 'listed', 'over 1 point: listed');
  t.equal(p.details.unattributed, '7000.00', 'details: 7,000 unattributed');
  t.ok(
    p.words.includes(
      "7000.00 of this year's distributions name no shareholder and aren't counted here."
    ),
    `in words: ${p.words}`
  );
  // The check and the K-1s agree, shareholder by shareholder, before this one.
  const k = new Map<string, string>(await k1());
  t.deepEqual(
    before(p).map(([party, amount]: [string, string]) => [
      party,
      (Number(amount) - (party === RILEY ? 5000 : 0)).toFixed(2),
    ]),
    [...k],
    'the check, less this draft, equals each K-1 box 16 D'
  );
  t.end();
});

test('nothing unattributed: no such words, details 0.00', async (t) => {
  // Name the 7,000: give it back and book it again through Alex's payable.
  await post('2025-10-16', [
    ['Cash', 7000, 0],
    [DIST, 0, 7000],
  ]);
  await post('2025-10-16', [
    [DIST, 7000, 0],
    [PAYABLE, 0, 7000, ALEX],
  ]);
  await post('2025-10-17', [
    [PAYABLE, 7000, 0, ALEX],
    ['Cash', 0, 7000],
  ]);
  const p = proportion(await draft(RILEY, '5000.00', '2025-12-21'));
  t.deepEqual(
    [p.details.unattributed, /name no shareholder/.test(p.words)],
    ['0.00', false],
    'no unattributed line'
  );
  t.deepEqual(
    before(p),
    [
      [ALEX, '37000.00'],
      [RILEY, '16000.00'],
    ],
    "Alex's 7,000 counted for Alex"
  );
  t.end();
});

test('close', async (t) => {
  await f.close();
  t.end();
});
