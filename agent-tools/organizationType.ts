/**
 * #107/#98 (core r95): changing the organization's type, an approver action
 * (POST /api/approvals/settings `organizationType`, the owner's, like the
 * second-approver switch), recorded as `set_organization_type`. No agent
 * tool changes it.
 *
 * Refused, with nothing changed:
 * - a type not of the company's country (VALIDATION_ERROR, reason
 *   UNKNOWN_TYPE), or one without a pack yet (PACK_NOT_YET, naming its
 *   issue), as at setup;
 * - when the type's chart is not the company's, once there are posted
 *   entries (BUSINESS_RULE_VIOLATION, POSTED_ENTRIES): they stay on the
 *   accounts they were posted to;
 * - when the chart would change and anything names an account, posted or
 *   not (ACCOUNTS_IN_USE), naming what.
 *
 * With nothing recorded yet, a change of chart replaces it with the type's,
 * as setup makes it (setup/replaceChart.ts), in the same transaction as the
 * setting and its record.
 *
 * #116 (116-1, tools r142): every change also adds a dated row
 * (OrganizationTypeChange, models/organizationType.ts).
 * - A change into or out of `micro` is the regime choice of Circular
 *   58/2026 Art. 4(3)–(4): kept for a whole fiscal year, changed only at
 *   the next one's start. So it takes effect at the next fiscal year's
 *   start, or at this one's when nothing is posted in it yet (no live
 *   ledger row dated in it); until then the type stays and the settings
 *   show the change waiting (`organizationTypeChange`).
 * - While one waits, only taking it back (the type of today) is accepted;
 *   any other change is refused (CHANGE_PENDING), naming the day.
 * - Any other change takes effect today, as before.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  chartOfType,
  checkOrganizationType,
  companyCountryCode,
  fiscalYearStartOn,
  nextFiscalYearStartOn,
  offeredOrganizationTypes,
  organizationTypeDef,
  OrganizationTypeDef,
  organizationTypeHistory,
  organizationTypeOn,
  OrganizationTypeRefusal,
  ORGANIZATION_TYPE_CHANGE,
  ORGANIZATION_TYPE_FIELD,
  pendingOrganizationType,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
export { FOUNDATION_NOT_COVERED } from 'models/organizationType';
import {
  ensureFoundationAccounts,
  FoundationAccountError,
} from 'models/foundation/accounts';
import {
  ensureOwnerAccounts,
  OwnerAccountError,
  OWNER_WORDS,
  SOLE_PROPRIETOR,
} from 'models/soleProprietor/accounts';
import { companyToday } from 'models/companyTimeZone';
import { yearStartEntryNames } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { accountUsers, replaceChart } from 'setup/replaceChart';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { AgentToolError } from './errors';
import { recordApproverAction } from './selfApproval';
import { setupYearStart } from './tools/shareholders';

const NOTHING = 'Nothing was changed.';
const PARTNERSHIP_TYPE = 'partnership';
/**
 * r115b (Product/UX as-built S4-3): a type's name mid-sentence, lower case
 * unless its first letter is a name of its own ("S corporation").
 */
const inSentence = (label: string) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

/**
 * #101 r152b (Product/UX r152 S2-1, the lead's decision): an S election
 * takes effect from the first day of a tax year, so a change into S
 * corporation is held to a fiscal year's start, this one's or the next,
 * as the owner chooses (`organizationTypeFrom`). IRC §1362(b); Instructions
 * for Form 2553 (12/2020), "When To Make the Election": "No more than 2
 * months and 15 days after the beginning of the tax year the election is
 * to take effect, or … At any time during the tax year preceding"; Item E:
 * "the beginning date of the first tax year". Whether the IRS accepts an
 * election for this year (a late one needs relief for reasonable cause) is
 * the preparer's. A change out of S corporation keeps today.
 */
export const S_CORP_TYPE = 's-corp';
export const S_ELECTION_FROM = ['thisFiscalYear', 'nextFiscalYear'] as const;
export type SElectionFrom = typeof S_ELECTION_FROM[number];
export const S_ELECTION_RULE =
  'An S election takes effect from the first day of a tax year (IRC §1362(b); Instructions for Form 2553, "When To Make the Election" and Item E).';
export const S_ELECTION_LATE =
  'A late election for this year is recorded the same way; whether the IRS accepts it for that year is your preparer’s matter (Form 2553 is due no more than 2 months and 15 days after the year begins; a later one needs relief for reasonable cause).';

/**
 * #105-1 (plan-105.md §1; Product/UX words-105 A2): a private foundation
 * files Form 990-PF for a whole tax year, so a change into or out of it
 * (to the nonprofit chart's own type) is held to a fiscal year's start,
 * this one's or the next, as the owner chooses: the S election's pattern.
 * Whether the IRS treats the organization as a private foundation from
 * that day is the preparer's.
 */
export const FOUNDATION_RULE =
  "A private foundation's return (Form 990-PF) covers a whole tax year, so the change starts on a fiscal year's first day.";
export const FOUNDATION_PREPARER =
  'Whether the IRS treats the organization as a private foundation from that day is a question for your US preparer.';
/** 105-1b (Product/UX on b2e54aab, S3): the way back points the other way. */
export const FOUNDATION_PREPARER_OUT =
  'Whether the IRS stops treating the organization as a private foundation from that day is a question for your US preparer.';
/** 105-1b (Product/UX S4 on b2e54aab, follow-ups S4-3). */
export const FOUNDATION_ACCOUNTS_STAY =
  'The accounts added for the private foundation stay in the chart.';

/**
 * 105-1b (Product/UX Q1 on b2e54aab): a type in a sentence by its sentence
 * name ("private foundation", "nonprofit"); the label with "(files Form
 * 990-PF)" stays for lists. Other types keep their words.
 */
export function typeInSentence(value: string | null, label: string): string {
  if (value === PRIVATE_FOUNDATION) return 'private foundation';
  if (value === 'nonprofit') return 'nonprofit';
  return label;
}

/**
 * A change held to a fiscal year's start by the owner's choice: into S
 * corporation, and into or out of private foundation while the chart
 * stays (out of it to another chart is possible only before anything is
 * posted, so today is the books' start anyway).
 */
function heldToYearStart(
  before: string | null,
  def: OrganizationTypeDef,
  chartStays: boolean
): 's-corp' | 'into-foundation' | 'out-of-foundation' | null {
  if (def.value === S_CORP_TYPE && before !== S_CORP_TYPE) return 's-corp';
  if (def.value === PRIVATE_FOUNDATION && before !== PRIVATE_FOUNDATION)
    return 'into-foundation';
  if (before === PRIVATE_FOUNDATION && def.value !== before && chartStays)
    return 'out-of-foundation';
  return null;
}

/** The two days an S election can be recorded from, as of `today`. */
export async function sElectionDays(fyo: Fyo, today: string) {
  const thisFiscalYear = await fiscalYearStartOn(fyo, today);
  return {
    thisFiscalYear,
    nextFiscalYear: await nextFiscalYearStartOn(fyo, thisFiscalYear),
  };
}

/**
 * The settings' answer: the type today, and the country's list; #116: with
 * `organizationTypeChange` ({value, effectiveFrom}) only while a change
 * waits for its day.
 */
export async function organizationTypeSettings(fyo: Fyo) {
  const today = await companyToday(fyo);
  const organizationTypes = offeredOrganizationTypes(
    await companyCountryCode(fyo)
  );
  return {
    organizationType: await organizationTypeOn(fyo, today),
    organizationTypes,
    // tools r146 (Product/UX S4 on r144b): the one day a change into or
    // out of micro, asked now, would take effect, so the confirmation
    // names it; only where micro is a type (Vietnam). verifier-2 r146
    // S2-1: with the start of the fiscal year that holds today, which the
    // page can't read from the company view (that's the setup year's).
    ...(organizationTypes.some((x) => x.value === 'micro')
      ? {
          microChangeFrom: await regimeChangeDay(fyo, today),
          thisFiscalYearStart: await fiscalYearStartOn(fyo, today),
        }
      : {}),
    // #101 r152b: the two days a change into S corporation can take
    // effect from (the owner chooses), where it is a type (the US).
    ...(organizationTypes.some((x) => x.value === S_CORP_TYPE)
      ? { sElectionFrom: await sElectionDays(fyo, today) }
      : {}),
    // #105-1: the same two days, for a change into or out of private
    // foundation (the US).
    ...(organizationTypes.some((x) => x.value === PRIVATE_FOUNDATION)
      ? { foundationFrom: await sElectionDays(fyo, today) }
      : {}),
    ...(await heldOrganizationTypeChange(fyo)),
  };
}

/**
 * #116: a change into or out of micro (the regime choice) waits for a
 * fiscal year's start: this one's when nothing is posted in it, else the
 * next one's (Circular 58/2026 Art. 4(3)–(4)). tools r146: one helper for
 * setOrganizationType and the settings' `microChangeFrom`.
 */
export async function regimeChangeDay(
  fyo: Fyo,
  today: string
): Promise<string> {
  const yearStart = await fiscalYearStartOn(fyo, today);
  return (await postedSince(fyo, yearStart))
    ? await nextFiscalYearStartOn(fyo, yearStart)
    : yearStart;
}

/**
 * tools r144: `organizationTypeChange` ({value, effectiveFrom}) while a
 * change waits for its day, else nothing (get_company_context).
 */
export async function heldOrganizationTypeChange(fyo: Fyo) {
  const pending = await pendingOrganizationType(fyo, await companyToday(fyo));
  return pending
    ? {
        organizationTypeChange: {
          value: pending.toType,
          effectiveFrom: pending.effectiveFrom,
        },
      }
    : {};
}

/**
 * Whether the year has activity: a live ledger row dated on or after
 * `from` (the fiscal year's start). core-dev's reading S3-1: not an Opening
 * Entry (the year's own opening) nor the year's start (core r100's
 * `yearStartEntryNames`: the posted Closing Entry dated `from`, Vietnam's
 * 4212 → 4211): neither changes with the regime, since TT133's ledger stays
 * underneath (tools r143: r100's own set, verifier-2 r101 S4 1).
 */
async function postedSince(fyo: Fyo, from: string): Promise<boolean> {
  const openings = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Opening Entry', submitted: true, cancelled: false },
  })) as { name: string }[];
  const skip = [
    ...openings.map((e) => e.name),
    ...(await yearStartEntryNames(fyo, { date: from })),
  ];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: {
      date: ['>=', from],
      reverted: false,
      ...(skip.length ? { referenceName: ['not in', skip] } : {}),
    },
    limit: 1,
  })) as unknown[];
  return rows.length > 0;
}

/**
 * The chart the company has now, by the type's chart names: the US
 * nonprofit pack, Vietnam's TT133 (911 and 4212), else the Standard chart
 * for a US company; null when it is none of a type's.
 */
async function currentChart(
  fyo: Fyo,
  type: string | null
): Promise<string | null> {
  const def = type ? organizationTypeDef(type) : undefined;
  if (def?.chart) return chartOfType(def);
  const code = await companyCountryCode(fyo);
  if (code === 'us')
    return (await reportingPack(fyo)) === US_NONPROFIT
      ? chartOfType(organizationTypeDef('nonprofit')!)
      : getCOAList()[0].name;
  return null;
}

export async function setOrganizationType(
  fyo: Fyo,
  input: {
    value: string;
    /** #101 r152b: into S corporation only, the fiscal year it starts with. */
    from?: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  value: string;
  changed: boolean;
  actionId: string | null;
  /** #116: the day it takes effect (null: no change). */
  effectiveFrom: string | null;
  /**
   * tools r144: the change waits for that day (a fiscal year's start), so
   * today's type stays: a new held change, or the same one asked again.
   */
  held: boolean;
  /** tools r144: a held change taken back (the type stays as it is). */
  takenBack: boolean;
  /** tools r144: the type in force today, after the request. */
  now: string | null;
  /** #105-1: the private foundation's accounts this change made. */
  foundationAccounts?: string[];
  /** Issue 170: the sole proprietor's accounts this change made. */
  ownerAccounts?: string[];
  /** 105-1b: asked again for a waiting change, with another day. */
  askedFrom?: string;
  /** 105-1b: the type of the waiting change taken back. */
  takenBackType?: string;
}> {
  const code = await companyCountryCode(fyo);
  const country = String(fyo.singles.AccountingSettings?.country ?? code);
  let def: OrganizationTypeDef;
  try {
    def = checkOrganizationType({ name: country, code }, input.value, NOTHING);
  } catch (e) {
    if (e instanceof OrganizationTypeRefusal)
      throw new AgentToolError('VALIDATION_ERROR', e.message, {
        field: ORGANIZATION_TYPE_FIELD,
        reason: e.reason,
        ...(e.issue ? { issue: e.issue } : {}),
      });
    throw e;
  }
  const today = await companyToday(fyo);
  const before = await organizationTypeOn(fyo, today);
  const pending = await pendingOrganizationType(fyo, today);
  // #100 P1 (the lead's L-3; words: Product/UX words-p1 Q1): a
  // partnership is a separate business for tax, so a company with posted
  // entries never changes into or out of it.
  // r115b (Product/UX as-built S3-3): checked before the S election's day
  // is asked for, so the owner isn't asked a question that leads nowhere.
  if (
    before !== def.value &&
    (before === PARTNERSHIP_TYPE || def.value === PARTNERSHIP_TYPE)
  ) {
    const posted = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      { fields: ['name'], limit: 1 }
    )) as unknown[];
    if (posted.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        def.value === PARTNERSHIP_TYPE
          ? `For tax, a partnership is a separate business: it files its own return (Form 1065), usually under its own EIN, from the day it starts. This company has posted entries, so it can't become one. Set up a new company as a partnership and begin its books on the day the partnership starts; this company's books stay as they are for its own returns. ${NOTHING}`
          : `For tax, a partnership is a separate business: it files its own return (Form 1065), usually under its own EIN. The business that takes its place (${inSentence(
              def.label
            )}) is a new one, and this company has posted entries, so it stays a partnership. Set up a new company for the new business and begin its books on the day it starts; this company's books stay as they are for the partnership's returns. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'NEW_COMPANY_FOR_PARTNERSHIP',
          from: before,
          to: def.value,
        }
      );
  }
  // #101 r152b: the start an S election takes effect from, the owner's
  // choice, asked for in words; refused on any other change. #105-1: and
  // a change into or out of private foundation.
  const held = heldToYearStart(
    before,
    def,
    (await currentChart(fyo, before)) === chartOfType(def)
  );
  // 105-1b (Product/UX S4 on b2e54aab): a day sent with the type it
  // already is says why first, and how to take back a waiting change.
  if (input.from !== undefined && !held && def.value === before)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `organizationTypeFrom: the type is already ${typeInSentence(
        def.value,
        def.label
      )}, so there's no day to choose.${
        pending
          ? ` To take back the change waiting for ${pending.effectiveFrom}, send the type without organizationTypeFrom.`
          : ''
      } ${NOTHING}`,
      { field: 'organizationTypeFrom', reason: 'S_ELECTION_FROM_NOT_HERE' }
    );
  if (input.from !== undefined && !held)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `organizationTypeFrom: a fiscal year's start is chosen for a change into S corporation, or into or out of private foundation, only; leave it out for ${typeInSentence(
        def.value,
        def.label
      )}. ${NOTHING}`,
      { field: 'organizationTypeFrom', reason: 'S_ELECTION_FROM_NOT_HERE' }
    );
  if (
    held &&
    !pending &&
    !(S_ELECTION_FROM as readonly string[]).includes(input.from ?? '')
  ) {
    const days = await sElectionDays(fyo, today);
    if (held === 's-corp')
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `organizationTypeFrom: ${S_ELECTION_RULE} Choose the start of this fiscal year (${days.thisFiscalYear}, organizationTypeFrom "thisFiscalYear") or of the next (${days.nextFiscalYear}, "nextFiscalYear"): the one the IRS accepted the election for. ${NOTHING}`,
        {
          field: 'organizationTypeFrom',
          reason: 'S_ELECTION_FROM_NEEDED',
          choices: days,
        }
      );
    // Product/UX words-105 A2: both ways, by the type's own name.
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `organizationTypeFrom: a change ${
        held === 'into-foundation'
          ? 'to private foundation'
          : `from private foundation to ${inSentence(def.label)}`
      } starts on a fiscal year's first day: choose ${
        days.thisFiscalYear
      } (organizationTypeFrom "thisFiscalYear") or ${
        days.nextFiscalYear
      } ("nextFiscalYear"). ${FOUNDATION_RULE} ${NOTHING}`,
      {
        field: 'organizationTypeFrom',
        reason: 'FOUNDATION_FROM_NEEDED',
        choices: days,
      }
    );
  }
  // An election (or a foundation's change) from this year's start can't
  // go back over a type change already recorded inside the year (the
  // history would read wrong).
  if (held && !pending && input.from === 'thisFiscalYear') {
    const { thisFiscalYear } = await sElectionDays(fyo, today);
    const inYear = (await organizationTypeHistory(fyo)).filter(
      (h) => h.effectiveFrom > thisFiscalYear && h.effectiveFrom <= today
    );
    if (inYear.length) {
      const last = inYear[inYear.length - 1];
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `organizationTypeFrom: this fiscal year already has a change of type, on ${
          last.effectiveFrom
        }, so ${
          held === 's-corp' ? 'an S election' : 'this change'
        } can't go back to ${thisFiscalYear} over it. Record it from the next fiscal year's start ("nextFiscalYear"), or ask your preparer how the year is split. ${NOTHING}`,
        {
          field: 'organizationTypeFrom',
          reason: 'TYPE_CHANGED_THIS_YEAR',
          changedOn: last.effectiveFrom,
        }
      );
    }
  }
  if (pending) {
    if (pending.toType === def.value) {
      // 105-1b (Product/UX S4): the day asked, when it isn't the one waiting.
      const asked =
        held &&
        (S_ELECTION_FROM as readonly string[]).includes(input.from ?? '')
          ? (await sElectionDays(fyo, today))[input.from as SElectionFrom]
          : null;
      return {
        value: def.value,
        changed: false,
        actionId: null,
        effectiveFrom: pending.effectiveFrom,
        held: true,
        takenBack: false,
        now: before,
        ...(asked && asked !== pending.effectiveFrom
          ? { askedFrom: asked }
          : {}),
      };
    }
    if (def.value !== before)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type is already set to change from ${
          before ?? 'none'
        } to ${pending.toType} on ${
          pending.effectiveFrom
        }, the start of the next fiscal year. Set it back to ${
          before ?? 'none'
        } first to take that change back. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'CHANGE_PENDING',
          pending: {
            value: pending.toType,
            effectiveFrom: pending.effectiveFrom,
          },
        }
      );
    // Taken back: from that day the type stays as it is.
    const actionId = await withDbTransaction(fyo, async () => {
      const id = await recordApproverAction(fyo, {
        action: 'set_organization_type',
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason: input.reason,
        detail: {
          from: pending.toType,
          to: def.value,
          effectiveFrom: pending.effectiveFrom,
          takenBack: true,
        },
      });
      await changeRow(fyo, {
        effectiveFrom: pending.effectiveFrom,
        fromType: pending.toType,
        toType: def.value,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      });
      return id;
    });
    return {
      value: def.value,
      changed: true,
      actionId,
      effectiveFrom: pending.effectiveFrom,
      held: false,
      takenBack: true,
      now: before,
      takenBackType: pending.toType,
    };
  }
  if (before === def.value)
    return {
      value: def.value,
      changed: false,
      actionId: null,
      effectiveFrom: null,
      held: false,
      takenBack: false,
      now: before,
    };

  const from = await currentChart(fyo, before);
  const to = chartOfType(def)!;
  const chartChanges = from !== to;

  if (chartChanges) {
    const posted = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['name'],
        limit: 1,
      }
    )) as unknown[];
    const fromWords = from ?? "the company's own chart";
    if (posted.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type can't change from ${before ?? 'none'} to ${
          def.value
        }: the chart would change (${fromWords} → ${to}), and this company has posted entries, which stay on the accounts they were posted to. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'POSTED_ENTRIES',
          chart: { from, to },
        }
      );
    const users = await accountUsers(fyo);
    if (users.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type can't change from ${before ?? 'none'} to ${
          def.value
        }: the chart would change (${fromWords} → ${to}), and its accounts are in use (${users
          .map((u) => `${u.count} ${u.label}`)
          .join(
            ', '
          )}). Pacioli replaces a chart only while nothing uses it. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'ACCOUNTS_IN_USE',
          chart: { from, to },
          inUse: users.map((u) => ({ schemaName: u.schema, count: u.count })),
        }
      );
  }

  // #116: the regime choice (into or out of micro) waits for a fiscal
  // year's start: this one's when nothing is posted in it, else the next.
  let effectiveFrom = today;
  if (before === 'micro' || def.value === 'micro')
    effectiveFrom = await regimeChangeDay(fyo, today);
  // #101 r152b: into S corporation, the fiscal year's start the owner
  // chose (this one's may be before today: no chart changes). #105-1:
  // into or out of private foundation the same way.
  if (held)
    effectiveFrom = (await sElectionDays(fyo, today))[
      input.from as SElectionFrom
    ];
  // r115b (core-verify r78 S3-3, the lead's (a)): into a partnership (only
  // while nothing is posted, L-3) counts from the books' start, so all of
  // the books are the partnership's: never before a change already in
  // force (a later record wins on its days anyway), never after today.
  if (def.value === PARTNERSHIP_TYPE) {
    const books = (await setupYearStart(fyo)) ?? today;
    const inForce = (await organizationTypeHistory(fyo))
      .map((h) => h.effectiveFrom)
      .filter((d) => d <= today);
    effectiveFrom = [books, ...inForce].sort().pop()!;
    if (effectiveFrom > today) effectiveFrom = today;
  }

  let foundationAccounts: string[] = [];
  let ownerAccounts: string[] = [];
  const actionId = await withDbTransaction(fyo, async () => {
    const replaced = chartChanges ? await replaceChart(fyo, to) : null;
    // #105-1: a private foundation's own accounts, made with the change
    // (also when it waits for next year: they are new, and unused).
    if (def.value === PRIVATE_FOUNDATION) {
      try {
        foundationAccounts = (await ensureFoundationAccounts(fyo)).accounts
          .filter((a) => a.created)
          .map((a) => a.name);
      } catch (e) {
        // 105-1b (Product/UX Q2 on b2e54aab): back to the change, and
        // what stays as it was.
        if (e instanceof FoundationAccountError)
          throw new AgentToolError(
            'BUSINESS_RULE_VIOLATION',
            `${
              e.lead
            }, then change the type again. Nothing was changed: the type stays ${typeInSentence(
              before,
              before ?? 'none'
            )} and no account was added.`,
            {
              field: ORGANIZATION_TYPE_FIELD,
              reason: `FOUNDATION_${e.code}`,
              ...(e.account ? { account: e.account } : {}),
              // 105-4: what clashed, for a page's own words.
              ...(e.clash ? { clash: e.clash } : {}),
            }
          );
        throw e;
      }
    }
    // Issue 170: a sole proprietor's Owner's Capital and Owner's Draws,
    // made (or its own adopted) with the change.
    if (def.value === SOLE_PROPRIETOR) {
      try {
        const made = await ensureOwnerAccounts(fyo);
        ownerAccounts = [made.capital, made.draws]
          .filter((a) => a.created)
          .map((a) => a.name);
      } catch (e) {
        if (e instanceof OwnerAccountError)
          throw new AgentToolError(
            'BUSINESS_RULE_VIOLATION',
            `${
              e.lead
            } Then change the type again. Nothing was changed: the type stays ${typeInSentence(
              before,
              (before && organizationTypeDef(before)?.label) || 'none'
            )} and no account was added.`,
            {
              field: ORGANIZATION_TYPE_FIELD,
              reason: `OWNER_${e.code}`,
              ...(e.account ? { account: e.account } : {}),
            }
          );
        throw e;
      }
    }
    if (effectiveFrom <= today)
      await fyo.singles.AccountingSettings!.setAndSync(
        ORGANIZATION_TYPE_FIELD,
        def.value
      );
    const id = await recordApproverAction(fyo, {
      action: 'set_organization_type',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        from: before,
        to: def.value,
        effectiveFrom,
        ...(replaced ? { chart: { from, to }, ...replaced } : {}),
        ...(foundationAccounts.length ? { foundationAccounts } : {}),
        ...(ownerAccounts.length ? { ownerAccounts } : {}),
      },
    });
    await changeRow(fyo, {
      effectiveFrom,
      fromType: before,
      toType: def.value,
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    return id;
  });
  const waits = effectiveFrom > today;
  return {
    value: def.value,
    changed: true,
    actionId,
    effectiveFrom,
    held: waits,
    takenBack: false,
    now: waits ? before : def.value,
    ...(foundationAccounts.length ? { foundationAccounts } : {}),
    ...(ownerAccounts.length ? { ownerAccounts } : {}),
  };
}

/**
 * tools r144 (lead: "Yes, change it" to micro on a company that posted this
 * year said nothing of the wait): what a request for the type did, in
 * fields and words, for the settings reply (`organizationTypeRequest`).
 * - `held`: the change waits for `effectiveFrom` (a fiscal year's start);
 *   the type stays `now` until then. Asked again, `changed` is false and
 *   the words say it is already set for that day.
 * - `takenBack`: a held change taken back; the type stays `now`.
 * - Neither: it took effect today (`changed`), or it was already the type.
 */
export async function organizationTypeRequestWords(
  fyo: Fyo,
  r: Awaited<ReturnType<typeof setOrganizationType>>
) {
  const types = offeredOrganizationTypes(await companyCountryCode(fyo));
  const label = (v: string | null) =>
    v === null ? 'none' : types.find((x) => x.value === v)?.label ?? v;
  let words: string;
  const say = (v: string | null) => typeInSentence(v, label(v));
  if (r.takenBack)
    words = `The change waiting for ${r.effectiveFrom!} is taken back: the type stays ${say(
      r.now
    )}.${
      r.takenBackType === PRIVATE_FOUNDATION
        ? ` ${FOUNDATION_ACCOUNTS_STAY}`
        : ''
    }`;
  else if (r.value === S_CORP_TYPE && r.changed)
    words = `${r.held ? 'Set to change' : 'Changed'} to ${label(
      r.value
    )} from ${r.effectiveFrom!}, the start of ${
      r.held ? 'the next' : 'this'
    } fiscal year. ${S_ELECTION_RULE}${
      // tools r153 (Product/UX r152b S4-1): the late-election words fit
      // this year's choice only.
      r.held ? '' : ` ${S_ELECTION_LATE}`
    }${r.held ? ` Until then the type stays ${label(r.now)}.` : ''}`;
  else if (
    r.changed &&
    (r.value === PRIVATE_FOUNDATION ||
      (await organizationTypeHistory(fyo)).some(
        (h) =>
          h.effectiveFrom === r.effectiveFrom &&
          h.fromType === PRIVATE_FOUNDATION &&
          h.toType === r.value
      ))
  ) {
    // Product/UX words-105 A2 (the S election's confirmations) and A3
    // (the accounts, number first, as the chart names them).
    words = `The company is recorded as ${
      r.value === PRIVATE_FOUNDATION
        ? 'a private foundation'
        : `a${/^[aeiou]/i.test(label(r.value)) ? 'n' : ''} ${inSentence(
            label(r.value)
          )}`
    } from ${r.effectiveFrom!}, the start of ${
      r.held ? 'the next' : 'this'
    } fiscal year.${
      r.held ? ` Until then the type stays ${say(r.now)}.` : ''
    } ${
      r.value === PRIVATE_FOUNDATION
        ? FOUNDATION_PREPARER
        : FOUNDATION_PREPARER_OUT
    }${
      r.foundationAccounts?.length
        ? ` Added for the private foundation: ${r.foundationAccounts.join(
            ', '
          )}.`
        : ''
    }`;
  } else if (r.value === PARTNERSHIP_TYPE && r.changed) {
    // Product/UX r115b S4-1/S4-2: the type in lower case, and the
    // partnership's first day named (partners recorded later meet P2's
    // CLOSING_PARTNERS_LATE); the books' start said only when it is.
    const day = r.effectiveFrom!;
    const books = (await setupYearStart(fyo)) === day;
    words = `Changed to a ${inSentence(label(r.value))} from ${day}${
      books
        ? ", the day this company's books begin: nothing is posted yet, so all of its books are the partnership's."
        : ': nothing is posted yet.'
    } The owner records the partners from ${day}, the partnership's first day.`;
  } else if (r.held && r.changed)
    words = `Set to change to ${label(
      r.value
    )} from ${r.effectiveFrom!}, the start of a fiscal year: a change into or out of micro waits for one (Circular 58/2026 Art. 4(3)–(4)), and this year has posted entries. Until then the type stays ${label(
      r.now
    )}.`;
  else if (r.held)
    words = `Nothing changed: the type is already set to change to ${say(
      r.value
    )} from ${r.effectiveFrom!}. Until then it stays ${say(r.now)}.${
      // 105-1b (Product/UX S4): another day was asked.
      r.askedFrom
        ? ` To make it ${r.askedFrom} instead, take back the waiting change, then choose ${r.askedFrom}.`
        : ''
    }`;
  else if (r.changed)
    words = `Changed to ${label(r.value)} from ${r.effectiveFrom ?? 'today'}.${
      r.ownerAccounts?.length
        ? ` Added for the owner: ${r.ownerAccounts.join(', ')}. ${OWNER_WORDS}`
        : ''
    }`;
  // Sweep 12-12 (verifier-2 r182 S4-1; Product/UX #6): the sentence name.
  else words = `Nothing changed: the type was already ${say(r.value)}.`;
  return {
    value: r.value,
    changed: r.changed,
    held: r.held,
    takenBack: r.takenBack,
    effectiveFrom: r.effectiveFrom,
    now: r.now,
    ...(r.foundationAccounts
      ? { foundationAccounts: r.foundationAccounts }
      : {}),
    ...(r.ownerAccounts ? { ownerAccounts: r.ownerAccounts } : {}),
    words,
  };
}

/** #116: the dated row of a change (OrganizationTypeChange). */
async function changeRow(
  fyo: Fyo,
  row: {
    effectiveFrom: string;
    fromType: string | null;
    toType: string;
    approverId: string;
    reason: string;
    actionId: string | null;
  }
): Promise<void> {
  await fyo.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: row.effectiveFrom,
      fromType: row.fromType,
      toType: row.toType,
      approverId: row.approverId,
      reason: row.reason,
      actionId: row.actionId,
    })
    .sync();
}
