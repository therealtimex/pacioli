/**
 * Pacioli (core r109, #101 part 3's prerequisite; the lead's option B,
 * mirroring #91): an S corporation's Shareholder Distributions line may
 * name a shareholder recorded on the entry's day, so one entry ("Dr
 * Shareholder Distributions (party = the shareholder) / Cr Bank") posts.
 *
 * - Allowed: the company is an S corporation on the entry's day (the dated
 *   type), the account is part 1's Shareholder Distributions (an Equity
 *   leaf), the party holds shares that day (the seller holds on the day of
 *   a sale).
 * - Refused, in words: before the S election, a C corporation, a party
 *   holding no shares that day, another Equity account.
 * - An entry posted while allowed stays valid (#91 v3): it still cancels
 *   after a later sale, or after its shares row is withdrawn.
 * Synthetic companies and parties only (rule 9). Run at HCM and LA.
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
import { ORGANIZATION_TYPE_CHANGE } from 'models/organizationType';
import { toAgentToolError } from '../errors';
import { listAgentToolsManifest } from '../registry';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const A = 'Shareholder A (synthetic)';
const C = 'Shareholder C (synthetic)';
const X = 'Not a shareholder (synthetic)';
const opened: Fyo[] = [];

async function company(
  organizationType: string,
  withAccount = true
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Distribution Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, C, X])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  if (withAccount) await ensureSCorpAccounts(fyo);
  opened.push(fyo);
  return fyo;
}

/** A shareholding row, as the approver's write stores it. */
const holding = (
  fyo: Fyo,
  party: string,
  shares: number,
  effectiveFrom: string,
  kind = 'issued',
  changeDate = effectiveFrom
) =>
  fyo.doc
    .getNewDoc(SHAREHOLDING, {
      party,
      shares,
      effectiveFrom: parseCalendarDate(effectiveFrom),
      kind,
      changeDate: parseCalendarDate(changeDate),
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    } as DocValueMap)
    .sync();

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

async function distribution(
  fyo: Fyo,
  day: string,
  party: string,
  account = SHAREHOLDER_DISTRIBUTIONS
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: [
      { account, debit: fyo.pesa(1000), party },
      { account: await bankOf(fyo), credit: fyo.pesa(1000) },
    ],
  } as DocValueMap);
  await je.sync();
  return je;
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const tool = toAgentToolError(e);
    return {
      code: (e as Any).code,
      reason: (tool.details as Any)?.reason ?? null,
      message: String((e as Error).message),
    };
  }
}

let s: Fyo;

test('setup: a C corporation from setup, S from 2026-04-01; A holds 100 from January, sells to C on 2026-09-15', async (t) => {
  s = await company('c-corp');
  await s.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: parseCalendarDate('2026-04-01'),
      fromType: 'c-corp',
      toType: 's-corp',
      approverId: 'Owner (synthetic)',
      reason: 'S election (synthetic)',
    } as DocValueMap)
    .sync();
  await holding(s, A, 100, '2026-01-01');
  t.pass('set up');
  t.end();
});

test('allowed: an S corporation’s Shareholder Distributions line names a shareholder of that day; it posts with the party', async (t) => {
  const je = await distribution(s, '2026-05-15', A);
  await je.submit();
  const rows = (await s.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit'],
    filters: { referenceName: je.name!, account: SHAREHOLDER_DISTRIBUTIONS },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.account, r.party, s.pesa(r.debit).round(2)]),
    [[SHAREHOLDER_DISTRIBUTIONS, A, '1000.00']],
    'posted: the ledger row keeps the shareholder'
  );
  t.end();
});

test('refused, in words: before the S election, a party holding no shares, another Equity account', async (t) => {
  const before = await refusal(distribution(s, '2026-03-15', A));
  t.deepEqual(
    [before?.code, before?.reason],
    ['JOURNAL_PARTY_NOT_ALLOWED', 'NOT_S_CORPORATION'],
    'before the election (C on 2026-03-15): refused'
  );
  // core r109b (Product/UX r109 S4-1): the type in words, and the day
  // it became an S corporation.
  t.ok(
    (before?.message ?? '').endsWith(
      "a party on this equity account is allowed only for an S corporation's shareholder, and the company was a C corporation on 2026-03-15. Date the entry on or after 2026-04-01, when it became an S corporation, or leave the party off."
    ),
    `the words name the type, the day and the election's day (${before?.message})`
  );

  const stranger = await refusal(distribution(s, '2026-05-15', X));
  t.deepEqual(
    [stranger?.code, stranger?.reason],
    ['JOURNAL_PARTY_NOT_ALLOWED', 'NOT_A_SHAREHOLDER'],
    'a party holding no shares that day: refused'
  );
  // core r109b (Product/UX r109 S4-2): only the owner records shares.
  t.ok(
    (stranger?.message ?? '').endsWith(
      `a distribution names a shareholder, and ${X} holds no shares on 2026-05-15 as recorded. Have the owner record their shares on the Shareholders page, under Lists, first, or name the shareholder of that day.`
    ),
    `the words name the party and the day, and who records shares (${stranger?.message})`
  );

  const capital = await refusal(
    distribution(s, '2026-05-15', A, 'Capital Stock')
  );
  t.deepEqual(
    [capital?.code, capital?.reason],
    ['JOURNAL_PARTY_NOT_ALLOWED', null],
    'another Equity account (Capital Stock): refused as before'
  );
  t.ok(
    /a party is allowed only on a Receivable or Payable account/.test(
      capital?.message ?? ''
    ),
    `as today's words (${capital?.message})`
  );
  t.end();
});

test('a sale: the seller holds on its day, the buyer from the next; a posted entry stays valid after the sale and after its row is withdrawn (#91 v3)', async (t) => {
  const june = await distribution(s, '2026-06-01', A);
  await june.submit();
  // A sells 100 to C on 2026-09-15 (held by C from 09-16, as recorded).
  await holding(s, A, 0, '2026-09-16', 'transferred', '2026-09-15');
  await holding(s, C, 100, '2026-09-16', 'transferred', '2026-09-15');

  const onSale = await refusal(
    distribution(s, '2026-09-15', A).then((je) => je.submit())
  );
  t.equal(onSale, null, 'A on the day of the sale: allowed (holds that day)');
  const after = await refusal(distribution(s, '2026-10-05', A));
  t.equal(after?.reason, 'NOT_A_SHAREHOLDER', 'A after the sale: refused');
  const buyerEarly = await refusal(distribution(s, '2026-09-15', C));
  t.equal(
    buyerEarly?.reason,
    'NOT_A_SHAREHOLDER',
    'C on the day of the sale: refused (holds from the next day)'
  );
  t.equal(
    await refusal(distribution(s, '2026-10-05', C)),
    null,
    'C after the sale: allowed'
  );

  // A's January row withdrawn: A held nothing on 06-01 as the rows now
  // read, but the entry was checked when posted, and it still cancels.
  const [first] = (await s.db.getAllRaw(SHAREHOLDING, {
    fields: ['name'],
    filters: { party: A, kind: 'issued' },
  })) as { name: string }[];
  await s.db.update(SHAREHOLDING, { name: first.name, withdrawn: true });
  t.equal(
    (await refusal(distribution(s, '2026-06-02', A)))?.reason,
    'NOT_A_SHAREHOLDER',
    'withdrawn: a new entry for A on 06-02 is refused'
  );
  const cancelled = await refusal(june.cancel());
  t.equal(cancelled, null, 'the posted 06-01 entry still cancels');
  t.end();
});

test('a C corporation throughout: refused, saying it is not an S corporation', async (t) => {
  const cc = await company('c-corp');
  await holding(cc, A, 100, '2026-01-01');
  const r = await refusal(distribution(cc, '2026-05-15', A));
  t.deepEqual(
    [r?.code, r?.reason],
    ['JOURNAL_PARTY_NOT_ALLOWED', 'NOT_S_CORPORATION'],
    'refused'
  );
  // No S election to date after: that clause is left out.
  t.ok(
    (r?.message ?? '').endsWith(
      "allowed only for an S corporation's shareholder, and the company was a C corporation on 2026-05-15. Leave the party off: no S election is recorded after that day."
    ),
    `no election: no day to date after (${r?.message})`
  );
  t.end();
});

test('core r110 (core-verify r71 S3-1, r109b): S from 2026-02-01, a partnership from 2026-07-01: allowed while S, refused after, naming the type and no election day', async (t) => {
  const p = await company('c-corp');
  for (const [effectiveFrom, fromType, toType] of [
    ['2026-02-01', 'c-corp', 's-corp'],
    ['2026-07-01', 's-corp', 'partnership'],
  ])
    await p.doc
      .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
        effectiveFrom: parseCalendarDate(effectiveFrom),
        fromType,
        toType,
        approverId: 'Owner (synthetic)',
        reason: 'type change (synthetic)',
      } as DocValueMap)
      .sync();
  await holding(p, A, 100, '2026-01-01');
  t.equal(
    await refusal(distribution(p, '2026-05-15', A)),
    null,
    'S on 2026-05-15: allowed'
  );
  const r = await refusal(distribution(p, '2026-08-15', A));
  t.deepEqual(
    [r?.code, r?.reason],
    ['JOURNAL_PARTY_NOT_ALLOWED', 'NOT_S_CORPORATION'],
    'a partnership on 2026-08-15: refused (not only a C corporation)'
  );
  t.ok(
    (r?.message ?? '').endsWith(
      'the company was a partnership or multi-member LLC on 2026-08-15. Leave the party off: no S election is recorded after that day.'
    ),
    `the S election before that day isn't offered (${r?.message})`
  );
  t.end();
});

test('core r111 (core-verify r72 S4-1): S, then C, then S again: a refusal in the C stretch names the earliest S election after its day', async (t) => {
  const p = await company('c-corp');
  // S from 02-01, C from 05-01, a partnership from 07-01, S again from
  // 09-01, C from 10-01, S from 11-01. An entry on 06-15 is offered 09-01:
  // not 02-01 (before its day), not 07-01 (a change, but not to S), not
  // 11-01 (a later election).
  for (const [effectiveFrom, fromType, toType] of [
    ['2026-02-01', 'c-corp', 's-corp'],
    ['2026-05-01', 's-corp', 'c-corp'],
    ['2026-07-01', 'c-corp', 'partnership'],
    ['2026-09-01', 'partnership', 's-corp'],
    ['2026-10-01', 's-corp', 'c-corp'],
    ['2026-11-01', 'c-corp', 's-corp'],
  ])
    await p.doc
      .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
        effectiveFrom: parseCalendarDate(effectiveFrom),
        fromType,
        toType,
        approverId: 'Owner (synthetic)',
        reason: 'type change (synthetic)',
      } as DocValueMap)
      .sync();
  await holding(p, A, 100, '2026-01-01');
  for (const day of ['2026-03-15', '2026-09-15', '2026-11-15'])
    t.equal(
      await refusal(distribution(p, day, A)),
      null,
      `S on ${day}: allowed`
    );
  for (const [day, was, election] of [
    ['2026-06-15', 'a C corporation', '2026-09-01'],
    ['2026-08-15', 'a partnership or multi-member LLC', '2026-09-01'],
    ['2026-10-15', 'a C corporation', '2026-11-01'],
  ]) {
    const r = await refusal(distribution(p, day, A));
    t.deepEqual(
      [r?.code, r?.reason],
      ['JOURNAL_PARTY_NOT_ALLOWED', 'NOT_S_CORPORATION'],
      `${was} on ${day}: refused`
    );
    t.ok(
      (r?.message ?? '').endsWith(
        `the company was ${was} on ${day}. Date the entry on or after ${election}, when it became an S corporation, or leave the party off.`
      ),
      `${day}: the next S election, ${election} (${r?.message})`
    );
  }
  t.end();
});

test('an account named Shareholder Distributions that is not Equity: refused as before, not a distribution', async (t) => {
  const other = await company('c-corp', false);
  await other.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: parseCalendarDate('2026-01-01'),
      fromType: 'c-corp',
      toType: 's-corp',
      approverId: 'Owner (synthetic)',
      reason: 'S election (synthetic)',
    } as DocValueMap)
    .sync();
  await holding(other, A, 100, '2026-01-01');
  const [group] = (await other.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true },
  })) as { name: string }[];
  await other.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: SHAREHOLDER_DISTRIBUTIONS,
      parentAccount: group.name,
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  const r = await refusal(distribution(other, '2026-05-15', A));
  t.deepEqual(
    [
      r?.code,
      r?.reason,
      /this one is an untyped Expense account/.test(r?.message ?? ''),
    ],
    ['JOURNAL_PARTY_NOT_ALLOWED', null, true],
    `an Expense account by that name: today's refusal (${r?.message})`
  );
  t.end();
});

test('core r110 (core-verify r71 S3-2): create_draft_journal_entry tells the agent about the distribution line', (t) => {
  const tool = listAgentToolsManifest().tools.find(
    (x) => x.name === 'create_draft_journal_entry'
  );
  const party = String(
    (tool?.inputSchema as Any)?.properties?.lines?.items?.properties?.party
      ?.description ?? ''
  );
  t.ok(
    /Shareholder Distributions/.test(party) &&
      /S corporation on the entry's date/.test(party) &&
      /NOT_S_CORPORATION/.test(party) &&
      /NOT_A_SHAREHOLDER/.test(party) &&
      /other equity/.test(party),
    `the party input names the exception (${party.slice(0, 80)}…)`
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
