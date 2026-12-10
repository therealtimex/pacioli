/**
 * #101 part 3 (agent r203b; team/tools-dev/plan-101-scorp.md §3, the lead's
 * shape after core r109): an S corporation's distribution to a shareholder.
 *
 * `draft_shareholder_distribution { party, amount, date?, bankAccount }`
 * drafts ONE journal entry: Dr Shareholder Distributions (the line names
 * the shareholder) / Cr the bank account. It posts only through approval,
 * like every draft. Distributions are equity, never an expense: an expense
 * account given as the bank is refused in words. The account is made on
 * first use (core's ensureSCorpAccounts), in the draft's transaction.
 *
 * Three checks come back with the draft, listed for the preparer and never
 * refused [I-1120S]:
 * 1. wages: none paid that calendar year (line 7, Caution: payments to a
 *    shareholder who works in the business may be wages); a shareholder
 *    isn't linked to an employee code, so with wages paid it is the
 *    preparer's;
 * 2. proportion: each shareholder's share of the fiscal year's
 *    distributions (posted, and this draft) against their share-days
 *    percentage; a difference over 1 percentage point is listed
 *    (§1361(b)(1)(D), one class of stock);
 * 3. the AAA: not known yet (the Form 1120-S summary computes it).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import { usW2Totals } from 'models/payroll/us/w2';
import {
  ensureSCorpAccounts,
  SCorpAccountError,
  SHAREHOLDER_DISTRIBUTIONS,
} from 'models/sCorp/accounts';
import {
  holdingsOn,
  shareDaysOver,
  shareholdingHistory,
} from 'models/sCorp/shareholding';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { ledgerDateToISO } from '../money';
import { S_CORP } from '../shareholding';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';
import { fiscalYearRange } from './us990';

const input = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description: 'The shareholder (a party holding shares on `date`).',
  }),
  amount: s.money({
    description: 'The distribution, in the company currency (above 0).',
  }),
  date: s.optional(
    s.date('The day it is paid (default: the company’s today).')
  ),
  bankAccount: s.string({
    max: 200,
    description:
      'The Bank or Cash account it is paid from (a leaf, in the company currency).',
  }),
  userRemark: s.optional(s.string({ max: 500 })),
});
type Input = InferShape<typeof input.shape>;

const u = (v: unknown): Units => parseUnits(String(v ?? '0') || '0') ?? ZERO;

export interface DistributionCheck {
  check: 'wages' | 'proportion' | 'aaa';
  /** listed: the preparer looks at it; clear: nothing to list; unknown. */
  status: 'listed' | 'clear' | 'unknown';
  words: string;
  source: string;
  details?: Record<string, unknown>;
}

const I1120S =
  'Instructions for Form 1120-S (2025), https://www.irs.gov/instructions/i1120s';

async function wagesCheck(fyo: Fyo, date: string): Promise<DistributionCheck> {
  const year = Number(date.slice(0, 4));
  const source = `${I1120S}, line 7, Caution`;
  try {
    const w2 = await usW2Totals(fyo, { year });
    if (!w2.runs.length)
      return {
        check: 'wages',
        status: 'listed',
        words: `No wages were paid in ${year}: no payroll run is in the books. If a shareholder works in the business, distributions to them may have to be treated as wages, to the extent they are reasonable pay for the work. The preparer checks.`,
        source,
        details: { year, payrollRuns: 0 },
      };
    return {
      check: 'wages',
      status: 'unknown',
      words: `Wages were paid in ${year} (${w2.runs.length} payroll run${
        w2.runs.length === 1 ? '' : 's'
      }), but a shareholder isn't linked to an employee code, so whether this shareholder was paid wages is the preparer's to check.`,
      source,
      details: { year, payrollRuns: w2.runs.length },
    };
  } catch {
    return {
      check: 'wages',
      status: 'unknown',
      words: `Whether wages were paid in ${year} can't be read from the books (no payroll set up for that year). The preparer checks.`,
      source,
      details: { year },
    };
  }
}

async function fiscalYearOf(
  fyo: Fyo,
  date: string
): Promise<{ fromDate: string; toDate: string }> {
  const y = Number(date.slice(0, 4));
  for (const year of [y, y - 1]) {
    const r = await fiscalYearRange(fyo, year);
    if (r.fromDate <= date && date <= r.toDate) return r;
  }
  return fiscalYearRange(fyo, y);
}

async function proportionCheck(
  fyo: Fyo,
  account: string,
  date: string,
  party: string,
  amount: Units
): Promise<DistributionCheck> {
  const d = companyDecimals(fyo);
  const range = await fiscalYearOf(fyo, date);
  const source =
    'IRC §1361(b)(1)(D) (one class of stock); distributions out of proportion to shares are a risk to the S election.';
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'party', 'debit', 'credit'],
    filters: { account, reverted: false },
  })) as {
    date: unknown;
    party: string | null;
    debit: unknown;
    credit: unknown;
  }[];
  const by = new Map<string, Units>();
  for (const r of rows) {
    const day = ledgerDateToISO(r.date) ?? '';
    if (day < range.fromDate || day > range.toDate || !r.party) continue;
    by.set(r.party, (by.get(r.party) ?? ZERO) + u(r.debit) - u(r.credit));
  }
  by.set(party, (by.get(party) ?? ZERO) + amount);
  const total = [...by.values()].reduce((x, v) => x + v, ZERO);
  const shares = shareDaysOver(
    await shareholdingHistory(fyo),
    range.fromDate,
    range.toDate
  );
  const pctOf = new Map(
    shares.shareholders.map((x) => [x.party, Number(x.percent)])
  );
  const parties = [...new Set([...by.keys(), ...pctOf.keys()])].sort((a, b) =>
    a.localeCompare(b)
  );
  const lines = parties.map((p) => {
    const got = by.get(p) ?? ZERO;
    const pctDist =
      total > ZERO ? Number((got * 1_000_000n) / total) / 10_000 : 0;
    const pctShares = pctOf.get(p) ?? 0;
    return {
      party: p,
      distributed: formatUnits(got, d),
      percentOfDistributions: pctDist.toFixed(4),
      percentOfShareDays: pctShares.toFixed(4),
      difference: (pctDist - pctShares).toFixed(4),
    };
  });
  const off = lines.filter((l) => Math.abs(Number(l.difference)) > 1);
  return {
    check: 'proportion',
    status: off.length ? 'listed' : 'clear',
    words: off.length
      ? `The fiscal year's distributions (${range.fromDate} to ${
          range.toDate
        }, posted and this one) aren't in proportion to the shares held: ${off
          .map(
            (l) =>
              `${l.party} has ${l.percentOfDistributions}% of the distributions and ${l.percentOfShareDays}% of the share-days`
          )
          .join(
            '; '
          )}. A difference over 1 percentage point is listed for the preparer: one class of stock means distributions follow the shares.`
      : `The fiscal year's distributions (${range.fromDate} to ${range.toDate}, posted and this one) follow the shares held, within 1 percentage point.`,
    source,
    details: {
      fromDate: range.fromDate,
      toDate: range.toDate,
      shareholders: lines,
    },
  };
}

const aaaCheck = (): DistributionCheck => ({
  check: 'aaa',
  status: 'unknown',
  words:
    "Whether this goes beyond the accumulated adjustments account (AAA) isn't known yet: the AAA comes with the Form 1120-S summary. Distributions beyond it may be taxed differently. The preparer checks.",
  source: `${I1120S}, Schedule M-2`,
});

export const draftShareholderDistributionTool: WriteTool = {
  name: 'draft_shareholder_distribution',
  kind: 'write',
  description: `United States S corporations (#101 part 3): DRAFT a distribution to a shareholder as ONE journal entry: Dr ${SHAREHOLDER_DISTRIBUTIONS} (the line names the shareholder, \`party\`) / Cr \`bankAccount\` (a Bank or Cash leaf in the company currency), dated \`date\` (default the company's today). The company must be an S corporation on that day (BUSINESS_RULE_VIOLATION, reason NOT_S_CORPORATION) and the party a shareholder that day (reason NOT_A_SHAREHOLDER). Distributions are equity, never an expense: an expense account is refused in words. ${SHAREHOLDER_DISTRIBUTIONS} (Equity) is made on first use. Answers the draft and \`checks\`, listed for the preparer and never refused: \`wages\` (no payroll run in the year: listed; wages paid: unknown, a shareholder isn't linked to an employee code), \`proportion\` (the fiscal year's distributions, posted and this one, per shareholder against their share-days percentage; over 1 percentage point: listed), \`aaa\` (not known yet: the Form 1120-S summary computes it). Posts nothing: request_approval, then submit_document. A preview for a US preparer to check; Pacioli files nothing.`,
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    const issues: FieldIssue[] = [];
    const date = args.date ?? (await companyToday(fyo));
    const amount = u(args.amount);
    if (amount <= ZERO)
      issues.push({ field: 'amount', message: 'must be above 0' });

    const country = await companyCountryCode(fyo);
    const type = await organizationTypeOn(fyo, date);
    if (country !== 'us' || type !== S_CORP)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `A shareholder distribution is an S corporation's, and on ${date} this company ${
          country === 'us'
            ? `isn't one (its type is ${type ?? 'not set'})`
            : "isn't a US company"
        }. A C corporation's dividends are another entry. Nothing was drafted.`,
        {
          field: 'date',
          reason: 'NOT_S_CORPORATION',
          organizationType: type,
          date,
        }
      );

    const party = args.party.trim();
    if (!(await fyo.db.exists(ModelNameEnum.Party, party)))
      issues.push({ field: 'party', message: `no party "${party}"` });
    else if (!holdingsOn(await shareholdingHistory(fyo), date).has(party))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${party} holds no shares on ${date}, so a distribution can't name them. The owner records shareholders in Settings. Nothing was drafted.`,
        { field: 'party', reason: 'NOT_A_SHAREHOLDER', party, date }
      );

    const res = await resolveAccountRef(fyo, args.bankAccount);
    let bank: string | null = null;
    if (!res.ok) issues.push({ field: 'bankAccount', message: res.message });
    else {
      const row = (await fyo.db.get(ModelNameEnum.Account, res.name)) as Record<
        string,
        unknown
      >;
      if (row.rootType === 'Expense')
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is an expense account. A distribution is equity, never an expense: it is paid from a Bank or Cash account and goes to ${SHAREHOLDER_DISTRIBUTIONS}`,
        });
      else if (
        row.isGroup ||
        row.disabled ||
        !['Bank', 'Cash'].includes(String(row.accountType ?? ''))
      )
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is not an enabled Bank or Cash account that takes postings`,
        });
      else if (
        row.currency &&
        isForeignCurrencyDoc(fyo, row.currency as string)
      )
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is in ${String(
            row.currency
          )}; a distribution is drafted in the company currency`,
        });
      else bank = res.name;
    }
    if (issues.length || !bank) throw validationError(issues);

    const d = companyDecimals(fyo);
    const out = await withDbTransaction(fyo, async () => {
      let account: string;
      let made = false;
      try {
        const r = await ensureSCorpAccounts(fyo);
        account = r.distributions.name;
        made = r.distributions.created;
      } catch (e) {
        if (!(e instanceof SCorpAccountError)) throw e;
        throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
          field: 'party',
          reason: e.code,
          ...(e.account ? { account: e.account } : {}),
        });
      }
      const drafted = await createDraftJournalEntryTool.run(
        ctx,
        {
          idempotencyKey: args.idempotencyKey,
          agentId: args.agentId,
          reason: args.reason,
          date,
          entryType: 'Bank Entry',
          userRemark: args.userRemark ?? `Shareholder distribution to ${party}`,
          lines: [
            { account, debit: formatUnits(amount, d), party },
            { account: bank!, credit: formatUnits(amount, d) },
          ],
        },
        call
      );
      return { drafted, account, made };
    });

    const checks = [
      await wagesCheck(fyo, date),
      await proportionCheck(fyo, out.account, date, party, amount),
      aaaCheck(),
    ];
    return {
      ...out.drafted,
      result: {
        ...(out.drafted.result as Record<string, unknown>),
        distribution: {
          party,
          amount: formatUnits(amount, d),
          date,
          account: out.account,
          accountCreated: out.made,
          bankAccount: bank,
        },
        checks,
        note: 'A preview for a US preparer to check: the checks are listed, never refused. Pacioli files nothing.',
      },
    };
  },
};
