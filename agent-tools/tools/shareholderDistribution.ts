/**
 * #101 part 3 (agent r203b, r203b2; team/tools-dev/plan-101-scorp.md §3,
 * the lead's shape after core r109): an S corporation's distribution to a
 * shareholder.
 *
 * `draft_shareholder_distribution { party, amount, date?, bankAccount }`
 * drafts ONE journal entry: Dr Shareholder Distributions (the line names
 * the shareholder) / Cr the bank account. It posts only through approval,
 * like every draft. Distributions are equity, never an expense: an expense
 * account given as the bank is refused in words. The account is made on
 * first use (core's ensureSCorpAccounts), in the draft's transaction.
 *
 * Three checks come back with the draft, listed for the preparer and never
 * refused [I-1120S]; `distributionChecks` gives the same for a request for
 * approval (r203b2 S3-2: stored with the approval, outside its hash):
 * 1. wages (line 7, Caution): the shareholder's stated payroll code and its
 *    W-2 wages that calendar year, as the Form 1120-S summary reads them
 *    (tools r153); no payroll run in the year is listed;
 * 2. proportion: each shareholder's share of the fiscal year's
 *    distributions (posted, and this one) against their share-days
 *    percentage; a difference over 1 percentage point is listed
 *    (§1361(b)(1)(D), one class of stock);
 * 3. the AAA: the Form 1120-S summary's Schedule M-2 column (a) for the
 *    fiscal year so far, and whether this one goes beyond it.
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
import {
  FORM_1120S_YEARS,
  fromCents,
  toCents,
} from 'regional/forms/usForm1120S';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { storedCalendarDate } from 'utils/dates';
import { shareholderPayrollCodes } from '../sCorpFigures';
import { S_CORP, sCorpFromOnOrAfter, typeWords } from '../shareholding';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { formatOwnerAmount } from 'regional/forms/us990';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';
import { fiscalYearRange } from './us990';
import { aaaFor, yearDistributions } from './usForm1120S';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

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
/** Units to cents (the 1120-S figures are in cents). */
const centsOf = (v: Units): bigint => toCents(formatUnits(v, 2));
/**
 * agent r207 (Product/UX r206 S4; core2 r142 S4-2): an amount inside the
 * checks' words as owners read it, the shared formatOwnerAmount: "2,000.00",
 * "\u22121,500.00". `details` keep the plain decimal ("2000.00").
 */
export const inWords = (amount: string): string => formatOwnerAmount(amount);

export interface DistributionCheck {
  check: 'wages' | 'proportion' | 'aaa';
  /**
   * listed: the preparer looks at it; clear: nothing to list; unknown:
   * the books can't tell (`words` says why).
   */
  status: 'listed' | 'clear' | 'unknown';
  words: string;
  source: string;
  details: Record<string, unknown>;
}

const I1120S =
  'Instructions for Form 1120-S (2025), https://www.irs.gov/instructions/i1120s';

/**
 * r203b2 S4-1 (Product/UX): a percentage `n / d × 100`, rounded half up to
 * 4 places (not truncated), as a string.
 */
export function percentOf(n: bigint, d: bigint): string {
  if (d <= 0n) return '0.0000';
  const neg = n < 0n;
  const a = neg ? -n : n;
  const q = (a * 2_000_000n + d) / (2n * d);
  const str = q.toString().padStart(5, '0');
  return `${neg && q > 0n ? '-' : ''}${str.slice(0, -4)}.${str.slice(-4)}`;
}
/** A 4-place percentage string as an integer of ten-thousandths. */
const ofTenThousandths = (p: string) => BigInt(p.replace('.', ''));
const tenThousandths = (v: bigint) => {
  const str = (v < 0n ? -v : v).toString().padStart(5, '0');
  return `${v < 0n ? '-' : ''}${str.slice(0, -4)}.${str.slice(-4)}`;
};
/**
 * agent r207 (Product/UX words-r207 S4): a 4-place percentage in the words
 * as the page shows it, rounded half up to 2 places: "68.63%", "60.00%".
 * `details` keep the 4 places.
 */
const shown = (p: string) => {
  const n = ofTenThousandths(p);
  const h = ((n < 0n ? -n : n) + 50n) / 100n;
  return `${n < 0n && h ? '-' : ''}${h / 100n}.${String(h % 100n).padStart(
    2,
    '0'
  )}%`;
};

async function wagesCheck(
  fyo: Fyo,
  date: string,
  party: string
): Promise<DistributionCheck> {
  const year = Number(date.slice(0, 4));
  const source = `${I1120S}, line 7, Caution`;
  const caution =
    'Distributions and other payments to a corporate officer must be treated as wages to the extent they are reasonable compensation.';
  const code = (await shareholderPayrollCodes(fyo)).get(party) ?? null;
  const row = (wages: string | null) => ({
    party,
    payrollCode: code,
    wages,
  });
  let w2: Awaited<ReturnType<typeof usW2Totals>> | null = null;
  let why = '';
  try {
    w2 = await usW2Totals(fyo, { year });
  } catch (e) {
    why = e instanceof Error ? e.message : String(e);
  }
  if (w2 && !w2.runs.length)
    return {
      check: 'wages',
      status: 'listed',
      words: `No wages were paid in ${year}: no payroll run is in the books. If ${party} works in the business, part of this may have to be wages. ${caution} The preparer checks.`,
      source,
      details: { year, noPayroll: true, shareholders: [row(null)] },
    };
  if (!code)
    return {
      check: 'wages',
      status: 'unknown',
      words: `No payroll code is stated for ${party}, so Pacioli can't tell whether they were paid wages in ${year}. If they work in the business, the owner states their payroll code on the Shareholders page, under Lists; otherwise the preparer checks. ${caution}`,
      source,
      details: {
        year,
        noPayroll: false,
        shareholders: [row(null)],
        toState: { setting: 'shareholderPayrollCode', party },
      },
    };
  if (!w2 || w2.employees === null)
    return {
      check: 'wages',
      status: 'unknown',
      words: `${party} (payroll code ${code}): ${
        !w2
          ? `their wages in ${year} can't be read: ${why}`
          : 'the payroll runs keep no totals per employee (a choice on the payroll mapping), so their W-2 wages can’t be read'
      }. The preparer checks. ${caution}`,
      source,
      details: { year, noPayroll: false, shareholders: [row(null)] },
    };
  const emp = w2.employees.find((e) => e.code === code);
  const wages = emp ? toCents(emp.boxes['1']) : 0n;
  return wages === 0n
    ? {
        check: 'wages',
        status: 'listed',
        words: `${party} (payroll code ${code}) was paid no wages in ${year} (W-2 box 1). ${caution} The preparer checks.`,
        source,
        details: { year, noPayroll: false, shareholders: [row('0.00')] },
      }
    : {
        check: 'wages',
        status: 'clear',
        words: `${party} (payroll code ${code}) was paid ${inWords(
          fromCents(wages)
        )} in wages in ${year} (W-2 box 1). Whether that is reasonable pay for the work is the preparer's.`,
        source,
        details: {
          year,
          noPayroll: false,
          shareholders: [row(fromCents(wages))],
        },
      };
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

/**
 * The fiscal year's posted distributions per shareholder, read exactly as
 * get_form_1120s_summary's Schedule K 16d and K-1 box 16 D read them (agent
 * r206, Product/UX r156b S2): its yearDistributions, so a distribution that
 * names its shareholder on a payable row or by the entry (before core r109
 * the distributions line took no party) counts for them, and the check and
 * the K-1s agree. `unattributed`: the year's distributions naming no
 * shareholder (the summary's distributions-not-named), not counted.
 */
async function postedDistributions(
  fyo: Fyo,
  range: { fromDate: string; toDate: string }
): Promise<{ by: Map<string, Units>; unattributed: Units }> {
  const { distributions } = await yearDistributions(fyo, null, range);
  const by = new Map<string, Units>();
  let unattributed = ZERO;
  for (const x of distributions) {
    const amount = u(fromCents(x.amount));
    if (x.party) by.set(x.party, (by.get(x.party) ?? ZERO) + amount);
    else unattributed += amount;
  }
  return { by, unattributed };
}

async function proportionCheck(
  fyo: Fyo,
  range: { fromDate: string; toDate: string },
  posted: { by: Map<string, Units>; unattributed: Units },
  party: string,
  amount: Units
): Promise<DistributionCheck> {
  const { by, unattributed } = posted;
  const d = companyDecimals(fyo);
  const source =
    'IRC §1361(b)(1)(D) (one class of stock); distributions out of proportion to shares are a risk to the S election.';
  const after = new Map(by);
  after.set(party, (after.get(party) ?? ZERO) + amount);
  const total = [...after.values()].reduce((x, v) => x + v, ZERO);
  const shares = shareDaysOver(
    await shareholdingHistory(fyo),
    range.fromDate,
    range.toDate
  );
  const shareOf = new Map(
    shares.shareholders.map((x) => [
      x.party,
      percentOf(BigInt(x.fraction.numerator), BigInt(x.fraction.denominator)),
    ])
  );
  const parties = [...new Set([...after.keys(), ...shareOf.keys()])].sort(
    (a, b) => a.localeCompare(b)
  );
  const lines = parties.map((p) => {
    const got = after.get(p) ?? ZERO;
    const distributionPercent = percentOf(got, total);
    const sharePercent = shareOf.get(p) ?? '0.0000';
    return {
      party: p,
      distributions: formatUnits(got, d),
      distributionPercent,
      sharePercent,
      difference: tenThousandths(
        ofTenThousandths(distributionPercent) - ofTenThousandths(sharePercent)
      ),
    };
  });
  const off = lines.filter((l) => Math.abs(Number(l.difference)) > 1);
  const span = `${range.fromDate} to ${range.toDate}`;
  // r206: what the year's books name no shareholder for, said, not guessed.
  const notNamed =
    unattributed !== ZERO
      ? ` ${inWords(
          formatUnits(unattributed, d)
        )} of this year's distributions name no shareholder and aren't counted here.`
      : '';
  return {
    check: 'proportion',
    status: off.length ? 'listed' : 'clear',
    words: off.length
      ? `After this one, the fiscal year's distributions (${span}) are ${lines
          .map((l) => `${shown(l.distributionPercent)} to ${l.party}`)
          .join(', ')}; their shares are ${lines
          .map((l) => shown(l.sharePercent))
          .join(
            ', '
          )} of the share-days. An S corporation has one class of stock, so distributions follow the shares; a difference over 1 percentage point is listed for the preparer.${notNamed}`
      : `After this one, the fiscal year's distributions (${span}) follow the shares held, within 1 percentage point.${notNamed}`,
    source,
    details: {
      year: range.fromDate,
      fromDate: range.fromDate,
      toDate: range.toDate,
      shareholders: lines,
      unattributed: formatUnits(unattributed, d),
    },
  };
}

async function aaaCheck(
  fyo: Fyo,
  range: { fromDate: string },
  amount: Units
): Promise<DistributionCheck> {
  const year = Number(range.fromDate.slice(0, 4));
  const source = `${I1120S}, Schedule M-2, column (a)`;
  const unknown = (why: string, extra: Record<string, unknown> = {}) =>
    ({
      check: 'aaa',
      status: 'unknown',
      words: `Whether this goes beyond the accumulated adjustments account (AAA) can't be told: ${why} The preparer checks.`,
      source,
      details: { year: range.fromDate, aaa: null, after: null, why, ...extra },
    } as DistributionCheck);
  if (!FORM_1120S_YEARS.some((t) => t.year === year))
    return unknown(
      `the Form 1120-S summary has no figures for the fiscal year starting ${
        range.fromDate
      } yet (its years: ${FORM_1120S_YEARS.map((t) => t.year).join(
        ', '
      )}; a year comes with the IRS's final form).`
    );
  let aaa: Awaited<ReturnType<typeof aaaFor>>;
  try {
    aaa = await aaaFor(fyo, year);
  } catch (e) {
    return unknown(`${e instanceof Error ? e.message : String(e)}`);
  }
  const line6 = aaa.lines['6'];
  if (aaa.opening.amount === null || line6 === null)
    return unknown(aaa.opening.note, {
      ...(aaa.opening.toState ? { toState: aaa.opening.toState } : {}),
    });
  // Distributions reduce the AAA, but not below zero (line 7).
  const cents = centsOf(amount);
  const room = line6 > 0n ? line6 : 0n;
  const before = line6 - aaa.distributions;
  const beforeShown = before > 0n ? before : line6 > 0n ? 0n : line6;
  const afterAll = line6 - aaa.distributions - cents;
  const afterShown = afterAll > 0n ? afterAll : line6 > 0n ? 0n : line6;
  const beyond = aaa.distributions + cents - room;
  const thisBeyond = beyond > cents ? cents : beyond;
  return {
    check: 'aaa',
    status: thisBeyond > 0n ? 'listed' : 'clear',
    words:
      thisBeyond > 0n
        ? `The AAA for the fiscal year starting ${range.fromDate} is ${inWords(
            fromCents(beforeShown)
          )} before this one (the year so far); this one goes ${inWords(
            fromCents(thisBeyond)
          )} beyond it. The rest comes from accumulated earnings and profits, if any (a dividend), or reduces stock basis: the preparer's.`
        : `The AAA for the fiscal year starting ${range.fromDate} is ${inWords(
            fromCents(beforeShown)
          )} before this one (the year so far) and ${inWords(
            fromCents(afterShown)
          )} after it: not beyond it.`,
    source,
    details: {
      year: range.fromDate,
      aaa: fromCents(beforeShown),
      after: fromCents(afterShown),
      beyond: fromCents(thisBeyond > 0n ? thisBeyond : 0n),
      opening: { amount: fromCents(aaa.opening.amount), by: aaa.opening.by },
    },
  };
}

/**
 * The three checks for a distribution of `amount` to `party` on `date`, the
 * fiscal year's posted ones counted with it. Read only.
 */
export async function distributionChecks(
  fyo: Fyo,
  q: { party: string; amount: Units; date: string }
): Promise<DistributionCheck[]> {
  const range = await fiscalYearOf(fyo, q.date);
  const by = await postedDistributions(fyo, range);
  return [
    await wagesCheck(fyo, q.date, q.party),
    await proportionCheck(fyo, range, by, q.party, q.amount),
    await aaaCheck(fyo, range, q.amount),
  ];
}

/**
 * r203b2 S3-2: a journal entry's distribution checks, for the request for
 * approval: its one Shareholder Distributions debit naming a party, in an S
 * corporation on its date. Null for any other entry (and never throws: a
 * check that can't be read leaves the card without it).
 */
export async function distributionChecksOfEntry(
  fyo: Fyo,
  entry: object
): Promise<DistributionCheck[] | null> {
  const doc = entry as { date?: unknown; accounts?: unknown };
  try {
    const lines = ((doc.accounts ?? []) as Record<string, unknown>[]).filter(
      (l) =>
        l.account === SHAREHOLDER_DISTRIBUTIONS &&
        typeof l.party === 'string' &&
        l.party
    );
    if (lines.length !== 1) return null;
    // task w1212 (k113 follow-up 6): the entry's calendar day as stored or
    // held (fyo: local midnight), never via toISOString.
    const date = storedCalendarDate(doc.date as Date | string | null) ?? '';
    if (!date || (await organizationTypeOn(fyo, date)) !== S_CORP) return null;
    const l = lines[0];
    const debit = u((l.debit as { float?: number } | null)?.float ?? l.debit);
    const credit = u(
      (l.credit as { float?: number } | null)?.float ?? l.credit
    );
    const amount = debit - credit;
    if (amount <= ZERO) return null;
    return await distributionChecks(fyo, {
      party: l.party as string,
      amount,
      date,
    });
  } catch {
    return null;
  }
}

/**
 * The first Bank account to suggest. agent r209 (verifier r159 S4, R159d):
 * one in the company currency, so a foreign account refused isn't offered
 * back as the one to use.
 */
async function firstBank(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'currency'],
    filters: { accountType: 'Bank', isGroup: false, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency?: string | null }[];
  return (
    rows.find((r) => !r.currency || !isForeignCurrencyDoc(fyo, r.currency))
      ?.name ?? null
  );
}

export const draftShareholderDistributionTool: WriteTool = {
  name: 'draft_shareholder_distribution',
  kind: 'write',
  description: `United States S corporations (#101 part 3): DRAFT a distribution to a shareholder as ONE journal entry: Dr ${SHAREHOLDER_DISTRIBUTIONS} (the line names the shareholder, \`party\`) / Cr \`bankAccount\` (a Bank or Cash leaf in the company currency), dated \`date\` (default the company's today). The company must be an S corporation on that day (BUSINESS_RULE_VIOLATION, reason NOT_S_CORPORATION; the words give its type that day and, when it becomes one later, the day: details.sCorporationFrom) and the party a shareholder that day (reason NOT_A_SHAREHOLDER). Distributions are equity, never an expense: an expense account is refused in words. ${SHAREHOLDER_DISTRIBUTIONS} (Equity) is made on first use. Answers the draft and \`checks\` (check, status listed | clear | unknown, words, source, details), listed for the preparer and never refused: \`wages\` (the shareholder's stated payroll code and its W-2 box 1 wages in the calendar year, as get_form_1120s_summary reads them: no payroll run in the year or no wages: listed; no code stated or no employee totals: unknown; details.shareholders [{party, payrollCode, wages}], noPayroll), \`proportion\` (the fiscal year's distributions, posted and this one, per shareholder against their share-days: the posted ones read as get_form_1120s_summary's K-1 box 16 D reads them, by the shareholder the distribution line names, else the one party the entry's other lines name, such as a payable row; over 1 percentage point: listed; details.shareholders [{party, distributions, distributionPercent, sharePercent, difference}], details.unattributed the year's distributions naming no shareholder, not counted and said in words, percentages rounded half up to 4 places), \`aaa\` (Schedule M-2 column (a) for the fiscal year so far, as get_form_1120s_summary computes it: details.aaa before this one, after, beyond; this one beyond it: listed; unknown with details.why when the opening AAA isn't stated or the year isn't in the summary's table). request_approval stores the same checks with the approval (\`distributionChecks\`), outside what is signed. Posts nothing: request_approval, then submit_document. A preview for a US preparer to check; Pacioli files nothing.`,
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
    if (country !== 'us' || type !== S_CORP) {
      // r203b2 S3-1 (Product/UX): the type in words, and the day it becomes
      // an S corporation, as core r110's journal refusal says it.
      const from =
        country === 'us' ? await sCorpFromOnOrAfter(fyo, date) : null;
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        country !== 'us'
          ? `A shareholder distribution is a US S corporation's, and this company isn't a US company. Nothing was drafted.`
          : `On ${date} this company was ${typeWords(type)}. ${
              from
                ? `It is an S corporation from ${from}: date the distribution on or after then.`
                : `Only an S corporation's distributions are drafted here${
                    type === 'c-corp'
                      ? "; a C corporation's dividends are another entry"
                      : ''
                  }.`
            } Nothing was drafted.`,
        {
          field: 'date',
          reason: 'NOT_S_CORPORATION',
          organizationType: type,
          date,
          sCorporationFrom: from,
        }
      );
    }

    const party = args.party.trim();
    if (!(await fyo.db.exists(ModelNameEnum.Party, party)))
      issues.push({ field: 'party', message: `no party "${party}".` });
    else if (!holdingsOn(await shareholdingHistory(fyo), date).has(party))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${party} holds no shares on ${date}, so a distribution can't name them. The owner records shareholders on the Shareholders page, under Lists. Nothing was drafted.`,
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
      const example = await firstBank(fyo);
      const use = `Use a Bank or Cash account${
        example ? `, such as ${example}` : ''
      }.`;
      if (row.rootType === 'Expense')
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is an expense account. A distribution is equity, never an expense: it is paid from a Bank or Cash account and goes to ${SHAREHOLDER_DISTRIBUTIONS}. ${use}`,
        });
      else if (
        row.isGroup ||
        row.disabled ||
        !['Bank', 'Cash'].includes(String(row.accountType ?? ''))
      )
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is not an enabled Bank or Cash account that takes postings. ${use}`,
        });
      else if (
        row.currency &&
        isForeignCurrencyDoc(fyo, row.currency as string)
      )
        issues.push({
          field: 'bankAccount',
          message: `"${res.name}" is in ${String(
            row.currency
          )}; a distribution is drafted in the company currency. ${use}`,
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
          // Task lr1: the remark in the company's language; en1: and its
          // English copy. The agent's own remark is passed through.
          ...(args.userRemark != null
            ? { userRemark: args.userRemark }
            : remarkPair(fyo, (language) =>
                language === 'en'
                  ? `Shareholder distribution to ${party}`
                  : REMARK_WORDS.shareholderDistribution[language](party)
              )),
          lines: [
            { account, debit: formatUnits(amount, d), party },
            { account: bank!, credit: formatUnits(amount, d) },
          ],
        },
        call
      );
      return { drafted, account, made };
    });

    const checks = await distributionChecks(fyo, {
      party,
      amount,
      date,
    });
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
