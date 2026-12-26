/**
 * Pacioli (#37): fixed assets through the agent tools. The register and the
 * schedule are the core's (models/fixedAssets/fixedAssets.ts). Making an
 * asset is master data and posts nothing; depreciation and disposal are
 * drafted as journal entries and post only through an approval.
 */
import { Fyo } from 'fyo';
import {
  FirstMonthRule,
  FixedAssetError,
  assetLiveAt,
  assertOpeningInLedger,
  defaultFirstMonthRule,
  draftDisposal,
  draftMonthlyDepreciation,
  AmountSources,
  assetMatchBook,
  fixedAssetRegister,
  registeredAssets,
  fixedAssets,
  isMonthEnd,
} from 'models/fixedAssets/fixedAssets';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import {
  AccountReconciliation,
  LapsedEntry,
  MatchedEntry,
  UnnamedEntry,
  unlinkedDepreciationWords,
  unnamedAfterStart,
} from 'models/fixedAssets/reconciliation';
import type { UnregisteredAccount } from 'models/fixedAssets/unregistered';
import type { EntryContent, MatchBook } from 'models/fixedAssets/matches';
import { matchRows } from 'models/fixedAssets/matches';
import { matchCandidates } from 'models/fixedAssets/matchCandidates';
import { laterFacts } from '../fixedAssetDraftWarnings';
import { matchRowOut } from '../fixedAssetMatches';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import { FUNDING_SOURCES, INDIVISIBLE } from 'models/cooperative/indivisible';
import { organizationTypeOn } from 'models/organizationType';
import { indivisibleBook } from 'models/cooperative/indivisibleBook';
import { AgentToolError, fieldError } from '../errors';
import { loadDoc, loadRaw, serializeJournalEntry } from '../helpers';
import { accountRows, resolveAccount } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const FIXED_ASSET = ModelNameEnum.FixedAsset;
const JOURNAL_ENTRY = ModelNameEnum.JournalEntry;

function toolError(e: unknown): never {
  if (e instanceof FixedAssetError) {
    const code =
      e.code === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : e.code === 'VALIDATION_ERROR'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION';
    throw new AgentToolError(code, e.message, {
      assetCode: e.code,
      // Task fa5 (#250): the month refused, every asset it is refused for.
      ...(e.disposedLater
        ? {
            field: 'month',
            assets: e.disposedLater.map((a) => ({
              asset: a.asset,
              name: a.assetName,
              missing: moneyToString(a.missing),
              disposal: a.disposal,
            })),
            words: e.words,
          }
        : {}),
    });
  }
  throw e;
}

const accountOf = async (
  fyo: Fyo,
  field: string,
  value: string,
  rootTypes: string[]
) => {
  const account = await resolveAccount(fyo, value, await accountRows(fyo));
  if (account.isGroup) {
    throw fieldError(
      field,
      `"${account.name}" is a group; give a leaf account`
    );
  }
  if (!rootTypes.includes(account.rootType)) {
    throw fieldError(
      field,
      `"${account.name}" is ${account.rootType}; it must be ${rootTypes.join(
        ' or '
      )}`
    );
  }
  return account.name;
};

/* ------------------------------------------------------------------ */

const createInput = s.object({
  ...writeFields,
  code: s.string({
    max: 140,
    description: 'Asset code, unique (e.g. "TSCD-001").',
  }),
  name: s.string({ max: 200, description: 'What the asset is.' }),
  inServiceDate: s.date(
    'Date the asset was put in use, YYYY-MM-DD (depreciation starts from it).'
  ),
  cost: s.money({ positive: true, description: 'Cost in company currency.' }),
  residualValue: s.optional(
    s.money({
      description:
        'Residual value at the end of its life (default 0), less than cost.',
    })
  ),
  usefulLifeMonths: s.int({
    min: 1,
    max: 1200,
    description: 'Useful life in months.',
  }),
  assetAccount: s.string({
    max: 200,
    description:
      'The fixed asset account its cost is on (TT133 211x; Standard: e.g. "Office Equipments").',
  }),
  accumulatedDepreciationAccount: s.string({
    max: 200,
    description:
      'Its accumulated depreciation account (TT133 214x; Standard: "Accumulated Depreciation").',
  }),
  depreciationExpenseAccount: s.string({
    max: 200,
    description:
      'Its depreciation expense account (TT133 e.g. 6422; Standard: "Depreciation").',
  }),
  indivisible: s.optional(
    s.boolean(
      "#113 (Vietnam, a cooperative): the asset is indivisible, never divided among members while the cooperative operates (Law on Cooperatives 2023, Art. 87). Refused for a company that isn't a cooperative on the in-service date."
    )
  ),
  fundingSource: s.optional(
    s.enum(
      FUNDING_SOURCES,
      'With indivisible: where it came from (Art. 88): state-land (State land allocated without a levy), indivisible-fund, state-support, gift, community-works (handed over), charter.'
    )
  ),
  firstMonthRule: s.optional(
    s.enum(
      ['Daily', 'Next Month'] as const,
      'The first month: "Daily" (by the days in use from the in-service date; Vietnam\'s default) or "Next Month" (whole months from the month after, or from that month when it is the 1st; the default elsewhere).'
    )
  ),
  openingDate: s.optional(
    s.date(
      'An asset brought in part-way, its depreciation so far already in the ledger: the month end its opening is as at, YYYY-MM-DD. Give it with openingAccumulatedDepreciation and remainingLifeMonths. Nothing is posted for it.'
    )
  ),
  openingAccumulatedDepreciation: s.optional(
    s.money({
      description:
        'Accumulated depreciation as at openingDate (already in the ledger), at most cost − residual value.',
    })
  ),
  remainingLifeMonths: s.optional(
    s.int({
      min: 0,
      max: 1200,
      description:
        'Months of useful life left after openingDate; the rest (cost − residual − opening) is spread over them. 0 only when fully depreciated.',
    })
  ),
});

/**
 * An asset as the register has it today; one brought in at a later opening, as
 * at that day, since the register doesn't have it before.
 */
async function assetOut(fyo: Fyo, name: string) {
  const asset = (await fixedAssets(fyo)).find((a) => a.name === name);
  const today = await companyToday(fyo);
  const opening = asset?.openingDate ?? '';
  const asOf = opening > today ? opening : today;
  const register = await registeredAssets(fyo, asOf);
  const line = register.lines.find((l) => l.asset === name);
  return line ? { asOf, ...registerLine(line) } : null;
}

export const createFixedAssetTool: WriteTool = {
  name: 'create_fixed_asset',
  kind: 'write',
  description:
    'Add an asset to the fixed asset register (#37): code, name, in-service date, cost, residual value, useful life in months, straight-line, and its asset, accumulated depreciation and depreciation expense accounts. Master data: posts nothing (its purchase is posted as usual, e.g. a purchase invoice whose line is on the asset account). Depreciation is drafted by create_draft_depreciation, disposal by create_draft_asset_disposal. The first month follows the region unless firstMonthRule is given. An asset whose depreciation so far is already in the ledger (booked before it was registered, e.g. by hand) is brought in part-way: openingDate (a month end), openingAccumulatedDepreciation and remainingLifeMonths; nothing is posted, the register ties from that date, and the next create_draft_depreciation continues from it. Refused (BUSINESS_RULE_VIOLATION, assetCode OPENING_NOT_IN_LEDGER) when the asset or accumulated depreciation account in the ledger does not already hold it as at openingDate. An existing code: CONFLICT. The answer is the asset in the register as at `asOf`, today (a later openingDate: that day); scheduledToDate is its depreciation by the schedule up to then, not over its whole life.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === FIXED_ASSET &&
      (await loadRaw(fyo, FIXED_ASSET, call.reference.name))
    ) {
      return {
        result: await assetOut(fyo, call.reference.name),
        reference: call.reference,
      };
    }
    const code = input.code.trim();
    if (await fyo.db.exists(FIXED_ASSET, code)) {
      throw new AgentToolError('CONFLICT', `Fixed asset "${code}" exists`, {
        field: 'code',
      });
    }
    if (input.fundingSource && !input.indivisible) {
      throw fieldError(
        'fundingSource',
        'is for an indivisible asset: send indivisible: true with it'
      );
    }
    if (input.indivisible) {
      if (!fyo.getField(FIXED_ASSET, INDIVISIBLE)) {
        throw fieldError(
          'indivisible',
          "is for a Vietnamese cooperative's asset; this company keeps no indivisible assets"
        );
      }
      if (
        (await organizationTypeOn(fyo, input.inServiceDate)) !== COOPERATIVE
      ) {
        throw fieldError(
          'indivisible',
          `is for a cooperative's asset; the company isn't a cooperative on ${input.inServiceDate}`
        );
      }
    }
    const residual = fyo.pesa(input.residualValue ?? '0');
    const cost = fyo.pesa(input.cost);
    if (residual.isNegative() || residual.gte(cost)) {
      throw fieldError(
        'residualValue',
        'must be at least 0 and less than cost'
      );
    }
    const assetAccount = await accountOf(
      fyo,
      'assetAccount',
      input.assetAccount,
      ['Asset']
    );
    const accumulated = await accountOf(
      fyo,
      'accumulatedDepreciationAccount',
      input.accumulatedDepreciationAccount,
      ['Asset']
    );
    const expense = await accountOf(
      fyo,
      'depreciationExpenseAccount',
      input.depreciationExpenseAccount,
      ['Expense']
    );
    if (assetAccount === accumulated) {
      throw fieldError(
        'accumulatedDepreciationAccount',
        'must differ from the asset account'
      );
    }
    const openingGiven = [
      input.openingDate,
      input.openingAccumulatedDepreciation,
      input.remainingLifeMonths,
    ].filter((v) => v !== undefined).length;
    if (openingGiven && openingGiven < 3) {
      throw fieldError(
        'openingDate',
        'an opening takes openingDate, openingAccumulatedDepreciation and remainingLifeMonths together'
      );
    }
    let opening = fyo.pesa(0);
    if (openingGiven) {
      const openingDate = input.openingDate!;
      opening = fyo.pesa(input.openingAccumulatedDepreciation!);
      const depreciable = cost.sub(residual);
      if (!isMonthEnd(openingDate)) {
        throw fieldError(
          'openingDate',
          "must be a month's last day (the depreciation booked to it is in the ledger)"
        );
      }
      if (openingDate < input.inServiceDate) {
        throw fieldError('openingDate', 'is before the in-service date');
      }
      if (opening.isNegative() || opening.gt(depreciable)) {
        throw fieldError(
          'openingAccumulatedDepreciation',
          `must be between 0 and cost − residual value (${moneyToString(
            depreciable
          )})`
        );
      }
      if (input.remainingLifeMonths === 0 && !opening.eq(depreciable)) {
        throw fieldError(
          'remainingLifeMonths',
          'is 0 only when the asset is fully depreciated at the opening'
        );
      }
      try {
        await assertOpeningInLedger(fyo, {
          code,
          openingDate,
          cost,
          openingAccumulated: opening,
          assetAccount,
          accumulatedDepreciationAccount: accumulated,
        });
      } catch (e) {
        toolError(e);
      }
    }
    await fyo.doc
      .getNewDoc(FIXED_ASSET, {
        name: code,
        assetName: input.name,
        inServiceDate: input.inServiceDate,
        cost,
        residualValue: residual,
        usefulLifeMonths: input.usefulLifeMonths,
        method: 'Straight Line',
        firstMonthRule: input.firstMonthRule ?? defaultFirstMonthRule(fyo),
        assetAccount,
        accumulatedDepreciationAccount: accumulated,
        depreciationExpenseAccount: expense,
        ...(input.indivisible
          ? {
              indivisible: true,
              fundingSource: input.fundingSource ?? null,
            }
          : {}),
        ...(openingGiven
          ? {
              openingDate: input.openingDate,
              openingAccumulatedDepreciation: opening,
              remainingLifeMonths: input.remainingLifeMonths,
            }
          : {}),
      })
      .sync();
    await call.attach(FIXED_ASSET, code);
    return {
      result: await assetOut(fyo, code),
      reference: { schemaName: FIXED_ASSET, name: code },
    };
  },
};

/* ------------------------------------------------------------------ */

const entryOut = (e: UnnamedEntry) => ({
  schemaName: e.schemaName,
  name: e.name,
  date: e.date,
  amount: moneyToString(e.amount),
});

/** Task fa1 (#246): an account's state, as the tools give it. */
export function reconciliationOut(r: AccountReconciliation) {
  return {
    state: r.state,
    difference: moneyToString(r.difference),
    unlinked: r.unlinked.map(entryOut),
    unlinkedTotal: moneyToString(r.unlinkedTotal),
    mixed: r.mixed
      ? {
          from: r.mixed.from,
          to: r.mixed.to,
          entries: r.mixed.entries.map(entryOut),
          total: moneyToString(r.mixed.total),
        }
      : null,
    words: r.words,
    // Task fa2 (#246 round 2): a person's matches on the account.
    matched: r.matched.map(matchedOut),
    matchedTotal: moneyToString(r.matchedTotal),
    lapsed: r.lapsed.map(lapsedOut),
  };
}

/** Task fa4: what an unregistered account's row adds to the others'. */
export function unregisteredOut(x: UnregisteredAccount) {
  return {
    kind: x.reconciliation.kind,
    reason: x.reason,
    registeredFrom: x.registeredFrom,
    registeredAssets: x.registeredAssets,
    // Task fa6: pl too, for the page (the other accounts have en and vi).
    words: x.reconciliation.words,
  };
}

/** Task fa2: a valid match as the tools give it. */
export const matchedOut = (m: MatchedEntry) => ({
  id: m.id,
  entry: m.entry,
  date: m.date,
  amount: moneyToString(m.amount),
  allocations: m.allocations.map((a) => ({
    asset: a.asset,
    amount: moneyToString(a.amount),
  })),
  decidedBy: m.decidedBy,
  decidedAt: m.decidedAt,
  inClosedPeriod: m.inClosedPeriod,
});

/** Task fa2: a lapsed match as the tools give it. */
export const lapsedOut = (m: LapsedEntry) => ({
  id: m.id,
  entry: m.entry,
  account: m.account,
  date: m.date,
  reason: m.reason,
  reasonAsset: m.reasonAsset,
  assets: m.assets,
  words: m.words,
});

export const sourcesOut = (s: AmountSources) => ({
  opening: moneyToString(s.opening),
  linked: moneyToString(s.linked),
  matched: moneyToString(s.matched),
});

/**
 * Task fa1 (#246): UNLINKED_DEPRECIATION, when the asset's accumulated
 * account has posted entries after its start, to `date`, that name no
 * asset: a depreciation booked for it now may book them a second time.
 * A warning, never a refusal (lead's L-2); null when there are none.
 */
export async function unlinkedDepreciationWarning(
  fyo: Fyo,
  asset: {
    name: string;
    inServiceDate: string;
    openingDate: string | null;
    firstMonthRule: FirstMonthRule;
    accumulatedDepreciationAccount: string;
  },
  date: string,
  book?: MatchBook
) {
  // Task fa2: what a person matched no longer warns.
  const entries = await unnamedAfterStart(
    fyo,
    { ...asset, liveAt: assetLiveAt(asset) },
    date,
    book ?? (await assetMatchBook(fyo))
  );
  if (!entries.length) return null;
  return {
    code: 'UNLINKED_DEPRECIATION' as const,
    asset: asset.name,
    account: asset.accumulatedDepreciationAccount,
    entries: entries.map(entryOut),
    amount: moneyToString(
      entries.reduce((s, e) => s.add(e.amount), fyo.pesa(0))
    ),
    words: unlinkedDepreciationWords(
      fyo,
      asset,
      asset.accumulatedDepreciationAccount,
      entries
    ),
  };
}

function registerLine(
  l: Awaited<ReturnType<typeof fixedAssetRegister>>['lines'][number]
) {
  return {
    asset: l.asset,
    name: l.assetName,
    status: l.status,
    inServiceDate: l.inServiceDate,
    cost: moneyToString(l.cost),
    residualValue: moneyToString(l.residualValue),
    usefulLifeMonths: l.usefulLifeMonths,
    firstMonthRule: l.firstMonthRule,
    accumulatedDepreciation: moneyToString(l.accumulated),
    netBookValue: moneyToString(l.netBookValue),
    scheduledToDate: moneyToString(l.scheduledToDate),
    disposal: l.disposal,
    opening: l.opening
      ? {
          date: l.opening.date,
          accumulatedDepreciation: moneyToString(l.opening.accumulated),
          remainingLifeMonths: l.opening.remainingLifeMonths,
        }
      : null,
    accounts: l.accounts,
    ...(l.indivisible
      ? { indivisible: true, fundingSource: l.indivisible.fundingSource }
      : {}),
    // Task fa1 (#246): its accumulated depreciation account's state.
    state: l.state,
    words: l.words,
    // Task fa2 (#246 round 2): opening / lines naming it / a person's
    // matches, and those matches.
    accumulatedBy: sourcesOut(l.accumulatedBy),
    matches: l.matches.map((m) => ({
      id: m.id,
      entry: m.entry,
      date: m.date,
      account: m.account,
      amount: moneyToString(m.amount),
      decidedBy: m.decidedBy,
      decidedAt: m.decidedAt,
      inClosedPeriod: m.inClosedPeriod,
    })),
    lapsedMatches: l.lapsedMatches.map(lapsedOut),
  };
}

const registerInput = s.object({
  asOf: s.date('The date the register is as at, YYYY-MM-DD.'),
});

export async function registerView(fyo: Fyo, asOf: string) {
  const r = await fixedAssetRegister(fyo, asOf);
  const row = (x: {
    account: string;
    balance: import('pesa').Money;
    register: import('pesa').Money;
    reconciliation: AccountReconciliation;
  }) => ({
    account: x.account,
    ledger: moneyToString(x.balance),
    register: moneyToString(x.register),
    // Task fa1 (#246): why it ties or not.
    ...reconciliationOut(x.reconciliation),
  });
  return {
    asOf,
    assets: r.lines.map(registerLine),
    totals: {
      cost: moneyToString(r.totals.cost),
      accumulatedDepreciation: moneyToString(r.totals.accumulated),
      netBookValue: moneyToString(r.totals.netBookValue),
    },
    ledger: {
      assetAccounts: r.ledger.assetAccounts.map(row),
      accumulatedDepreciationAccounts: r.ledger.accumulatedAccounts.map(row),
      // Task fa4 (#246 round 4): accounts with a balance that no asset in
      // the register uses. Apart from the two lists above, whose accounts
      // an asset does use.
      unregisteredAccounts: r.ledger.unregisteredAccounts.map((x) => ({
        ...row(x),
        ...unregisteredOut(x),
      })),
      ties: r.ledger.ties,
    },
  };
}

export const getFixedAssetRegisterTool: ReadTool = {
  name: 'get_fixed_asset_register',
  kind: 'read',
  description:
    "The fixed asset register as at a date (#37): each asset with its status (Not in service, In service, Fully depreciated, Disposed), cost, residual value, life, first-month rule, accumulated depreciation and net book value from the posted ledger, scheduledToDate (what the schedule reaches by the date: compare with accumulated to see depreciation not yet posted), its disposal and accounts; totals of the assets not disposed; and `ledger`: for each asset and accumulated depreciation account the register uses, the ledger balance next to the register's; `unregisteredAccounts` (#246), the other fixed asset and accumulated depreciation accounts with a balance, which no asset in the register uses, each with `words` to repeat and a `reason` to go by: NO_REGISTERED_ASSET, register its assets; OPENING_LATER, its assets (`registeredAssets`) are registered already and come in at a later opening, never register them again; CREDIT_BALANCE and WRONG_SIDE, check its entries first. Before registering anything, compare with `assets` read as at today (an earlier date leaves out assets with a later opening): one already there on another account is never registered again (its account looks wrong: an accountant corrects it); and `ties` when all agree and there is no unregistered account.",
  input: registerInput,
  async run(ctx, args: InferShape<typeof registerInput.shape>) {
    return registerView(ctx.fyo, args.asOf);
  },
};

/* ------------------------------------------------------------------ */
/* Task fa2 (#246 round 2): entries naming no asset, and a person's      */
/* matches                                                              */
/* ------------------------------------------------------------------ */

const candidatesInput = s.object({
  asOf: s.date('The date the register is as at, YYYY-MM-DD.'),
  account: s.optional(
    s.string({
      max: 200,
      description: 'Only this accumulated depreciation account.',
    })
  ),
  asset: s.optional(
    s.string({
      max: 140,
      description: "Only entries this asset could take (its account's).",
    })
  ),
});

/**
 * Task fa2b (issue 246 round 2b, lead's amendment 9): every line field the
 * fingerprint covers is served, so a person sees what they confirm; the
 * two fund dimensions are null when the line has none.
 */
export const contentOut = (c: EntryContent) => ({
  date: c.date,
  entryType: c.entryType,
  userRemark: c.userRemark,
  remarkEn: c.remarkEn,
  referenceNumber: c.referenceNumber,
  referenceDate: c.referenceDate,
  lines: c.lines.map((l) => ({
    account: l.account,
    debit: moneyToString(l.debit),
    credit: moneyToString(l.credit),
    party: l.party || null,
    costCenter: l.costCenter || null,
    project: l.project || null,
    donorRestriction: l.donorRestriction || null,
    allocationSchedule: l.allocationSchedule || null,
    fixedAsset: l.fixedAsset || null,
  })),
  fingerprint: c.fingerprint,
});

export async function matchCandidatesView(
  fyo: Fyo,
  input: InferShape<typeof candidatesInput.shape>
) {
  const accounts = await matchCandidates(fyo, input);
  const rows = await matchRows(fyo);
  return {
    asOf: input.asOf,
    accounts: accounts.map((a) => ({
      account: a.account,
      inRegister: a.inRegister,
      state: a.state,
      entries: a.candidates.map((c) => ({
        schemaName: c.schemaName,
        entry: c.entry,
        date: c.date,
        remaining: moneyToString(c.remaining),
        kind: c.kind,
        mixed: c.mixed,
        matchable: c.matchable,
        notMatchable: c.notMatchable,
        content: c.content ? contentOut(c.content) : null,
        fit: c.fit,
        proposal: c.proposal
          ? c.proposal.map((p) => ({
              asset: p.asset,
              amount: moneyToString(p.amount),
            }))
          : null,
        fitting: c.fitting,
        eligible: c.eligible.map((e) => ({
          asset: e.asset,
          name: e.assetName,
          scheduleMonth: moneyToString(e.scheduleMonth),
          booked: moneyToString(e.booked),
          bookedBy: sourcesOut(e.bookedBy),
          accumulatedDepreciation: moneyToString(e.accumulated),
          netBookValue: moneyToString(e.netBookValue),
          room: moneyToString(e.room),
          duplicate: e.duplicate
            ? {
                amount: moneyToString(e.duplicate.amount),
                entries: e.duplicate.entries.map((d) => ({
                  entry: d.entry,
                  amount: moneyToString(d.amount),
                  matched: d.matched,
                })),
              }
            : null,
        })),
        ineligible: c.ineligible,
      })),
      matched: a.matched.map(matchedOut),
      lapsed: a.lapsed.map(lapsedOut),
      history: rows.filter((r) => r.account === a.account).map(matchRowOut),
    })),
  };
}

export const getFixedAssetMatchCandidatesTool: ReadTool = {
  name: 'get_fixed_asset_match_candidates',
  kind: 'read',
  description:
    "Task fa2 (#246): the posted entries on each accumulated depreciation account that name no asset, as at a date, for a person to match to registered assets; and the matches already decided. An account no asset in the register at that date uses gives no entries: see its `reason` in get_fixed_asset_register's `unregisteredAccounts`. For NO_REGISTERED_ASSET, register its assets first, unless they are already in the register on another account. For OPENING_LATER, its assets are registered already (`registeredAssets`): never register them again; what was posted up to their opening is in that opening. Per entry: what it holds naming no asset (`remaining`, credit − debit on the account, net: the match is per entry and account, not per line), its posted lines and `fingerprint` (a match must send them back as read), whether it can be matched (`notMatchable`: NOT_JOURNAL_ENTRY, OPENING_ENTRY, HAND_BOOKED_DISPOSAL, MATCH_EXISTS, MATCH_LAPSED), the eligible assets with their schedule for the entry's month, what is booked for them, room under the cap and any `duplicate` (depreciation already booked that month), the ineligible ones with a reason (BEFORE_OPENING, BEFORE_IN_SERVICE, ASSET_DISPOSED, DEPRECIATION_DRAFT_PENDING), and Pacioli's `fit`: exact, split (one entry for several assets' month), reversal, ambiguous (several assets fit: Pacioli can't tell which, nothing proposed) or none. A proposal is a suggestion only: nothing counts until the owner or a named approver confirms a match (POST /api/approvals/fixed-asset-match); never present it as decided. `matched` lists the valid matches, `lapsed` those that no longer count (the entry was cancelled or changed, or an asset's opening, account or disposal moved) with words to repeat, and `history` every decision. Each lapsed match names its `account` (where it was made and is taken back). `inRegister: false` marks an account the register as at the date doesn't list (no asset in that register view uses it) that is served only for its lapsed matches: `state` is null there (no tie state: never read it as reconciled or as a tie), with no entries; such accounts come after the register's, by account name.",
  input: candidatesInput,
  async run(ctx, args: InferShape<typeof candidatesInput.shape>) {
    return matchCandidatesView(ctx.fyo, args);
  },
};

export const getIndivisibleBookTool: ReadTool = {
  name: 'get_indivisible_book',
  kind: 'read',
  description:
    "#113 (Vietnam, a cooperative; a preview): the book of indivisible assets and the indivisible fund as at a date (Law on Cooperatives 2023, Art. 87): the indivisible assets not disposed, grouped by where they came from (fundingSource; those not filled in last), each group's assets, cost and book value; the total; each indivisible fund's balance; and `words`, to repeat to the owner as they are.",
  input: registerInput,
  async run(ctx, args: InferShape<typeof registerInput.shape>) {
    const b = await indivisibleBook(ctx.fyo, args.asOf);
    return {
      asOf: b.asOf,
      groups: b.groups.map((g) => ({
        fundingSource: g.source,
        assets: g.assets,
        cost: moneyToString(g.cost),
        bookValue: moneyToString(g.bookValue),
      })),
      total: {
        count: b.total.count,
        cost: moneyToString(b.total.cost),
        bookValue: moneyToString(b.total.bookValue),
      },
      funds: b.funds.map((f) => ({
        fund: f.fund,
        account: f.account,
        balance: moneyToString(f.balance),
      })),
      words: b.words,
    };
  },
};

/* ------------------------------------------------------------------ */

const depreciationInput = s.object({
  ...writeFields,
  month: s.string({
    min: 7,
    max: 7,
    pattern: /^\d{4}-\d{2}$/,
    patternHint: 'YYYY-MM',
    description: 'The month, YYYY-MM; the entry is dated its last day.',
  }),
});

export const createDraftDepreciationTool: WriteTool = {
  name: 'create_draft_depreciation',
  kind: 'write',
  description:
    "Draft the month's depreciation for every asset in service and not disposed (#37): one journal entry of type Depreciation Entry dated the month's last day, two lines per asset (depreciation expense debited, accumulated depreciation credited, each naming the asset). Each asset's amount is what its straight-line schedule reaches by the month's end less what is booked for it to that date, posted or in a draft, so running it twice drafts nothing (journalEntry null). Months can be drafted again in any order (#250): when depreciation for the asset is dated later, only what those entries leave room for is drafted; a line drafted in part says so (dueToDate, laterDrafts, laterPosted, words). Assets left out are named, with words to tell the owner: coveredLater (later entries already hold the month, or more than the schedule: aboveSchedule) and disposalDrafts (its disposal is drafted by the month's end). Refused for the whole month (BUSINESS_RULE_VIOLATION, assetCode DEPRECIATION_BEFORE_DISPOSAL, every asset in details.assets) when an asset still misses depreciation before a posted disposal. Posts nothing: request_approval (or a batch), then submit_document.",
  input: depreciationInput,
  async run(ctx, args: InferShape<typeof depreciationInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: {
          month: args.month,
          journalEntry: await serializeJournalEntry(fyo, doc),
          drafts: doc.submitted
            ? []
            : [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
        },
        reference: call.reference,
      };
    }
    let out;
    try {
      out = await draftMonthlyDepreciation(fyo, args.month);
    } catch (e) {
      toolError(e);
    }
    const lines = out.lines.map((l) => ({
      asset: l.asset,
      name: l.assetName,
      amount: moneyToString(l.amount),
      scheduledToDate: moneyToString(l.toDate),
      bookedBefore: moneyToString(l.booked),
      // Task fa5 (#250): entries dated later hold the rest of what is due.
      ...(l.partly
        ? {
            dueToDate: moneyToString(l.partly.due),
            ...laterFacts(l.partly.later),
            words: l.partly.words,
          }
        : {}),
    }));
    // Task fa5: an asset left out is named, never dropped silently.
    const leftOut = {
      ...(out.coveredLater.length
        ? {
            coveredLater: out.coveredLater.map((a) => ({
              asset: a.asset,
              name: a.assetName,
              dueToDate: moneyToString(a.due),
              aboveSchedule: moneyToString(a.over),
              ...laterFacts(a.later),
              words: a.words,
            })),
          }
        : {}),
      ...(out.disposalDrafts.length
        ? {
            disposalDrafts: out.disposalDrafts.map((a) => ({
              asset: a.asset,
              name: a.assetName,
              disposal: a.disposal,
              words: a.words,
            })),
          }
        : {}),
    };
    // Task fa1 (#246, lead's L-2): the amounts stay; a warning per asset
    // whose accumulated account holds entries naming no asset.
    const registered = new Map(
      (await fixedAssets(fyo)).map((a) => [a.name, a])
    );
    const fixedAssetWarnings = [];
    for (const l of out.lines) {
      const w = await unlinkedDepreciationWarning(
        fyo,
        registered.get(l.asset)!,
        out.date
      );
      if (w) fixedAssetWarnings.push(w);
    }
    const warned = fixedAssetWarnings.length ? { fixedAssetWarnings } : {};
    if (!out.journalEntry) {
      return {
        result: {
          month: args.month,
          date: out.date,
          journalEntry: null,
          lines,
          ...leftOut,
          drafts: [],
        },
        reference: null,
      };
    }
    await call.attach(JOURNAL_ENTRY, out.journalEntry);
    const doc = await loadDoc(
      fyo,
      JOURNAL_ENTRY,
      out.journalEntry,
      'idempotencyKey'
    );
    return {
      result: {
        month: args.month,
        date: out.date,
        journalEntry: await serializeJournalEntry(fyo, doc),
        lines,
        ...leftOut,
        ...warned,
        drafts: [{ schemaName: JOURNAL_ENTRY, name: out.journalEntry }],
      },
      reference: { schemaName: JOURNAL_ENTRY, name: out.journalEntry },
    };
  },
};

/* ------------------------------------------------------------------ */

const disposalInput = s.object({
  ...writeFields,
  asset: s.string({ max: 140, description: 'Asset code.' }),
  date: s.date('Disposal date, YYYY-MM-DD.'),
  proceeds: s.optional(
    s.money({
      description: 'Sale proceeds, company currency (default 0: a write-off).',
    })
  ),
  proceedsAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Cash or bank account the proceeds came into (required with proceeds).',
    })
  ),
  gainAccount: s.string({
    max: 200,
    description:
      'Income account for a gain (TT133 711; Standard: an income account).',
  }),
  lossAccount: s.string({
    max: 200,
    description:
      'Expense account for a loss (TT133 811; Standard: an expense account).',
  }),
});

export const createDraftAssetDisposalTool: WriteTool = {
  name: 'create_draft_asset_disposal',
  kind: 'write',
  description:
    "Draft the disposal of a fixed asset (#37): one journal entry dated the disposal date with the depreciation still due to that date (by its schedule), then the asset's removal: its accumulated depreciation debited, its cost credited, the proceeds debited to proceedsAccount, and the gain credited to gainAccount or the loss debited to lossAccount (gain = proceeds − net book value). Refused (BUSINESS_RULE_VIOLATION, details.assetCode) while depreciation for it is in a draft not posted (DEPRECIATION_DRAFT_PENDING), when depreciation dated after the disposal is posted (DEPRECIATION_AFTER_DISPOSAL), or when it is disposed already (ASSET_DISPOSED). Posts nothing: approve it, then submit_document. #113: an indivisible asset of a cooperative lists checks (the General Meeting's approval, and the proceeds to the indivisible fund) to show with the draft.",
  input: disposalInput,
  async run(ctx, args: InferShape<typeof disposalInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: {
          journalEntry: await serializeJournalEntry(fyo, doc),
          drafts: doc.submitted
            ? []
            : [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
        },
        reference: call.reference,
      };
    }
    if (!(await fixedAssets(fyo)).some((a) => a.name === args.asset)) {
      throw fieldError(
        'asset',
        `Fixed asset "${args.asset}" does not exist`,
        'NOT_FOUND'
      );
    }
    const proceeds = fyo.pesa(args.proceeds ?? '0');
    const proceedsAccount = args.proceedsAccount
      ? await accountOf(fyo, 'proceedsAccount', args.proceedsAccount, ['Asset'])
      : undefined;
    const gainAccount = await accountOf(fyo, 'gainAccount', args.gainAccount, [
      'Income',
    ]);
    const lossAccount = await accountOf(fyo, 'lossAccount', args.lossAccount, [
      'Expense',
    ]);
    let out;
    try {
      out = await draftDisposal(fyo, {
        asset: args.asset,
        date: args.date,
        proceeds,
        proceedsAccount,
        gainAccount,
        lossAccount,
      });
    } catch (e) {
      toolError(e);
    }
    await call.attach(JOURNAL_ENTRY, out.journalEntry);
    const doc = await loadDoc(
      fyo,
      JOURNAL_ENTRY,
      out.journalEntry,
      'idempotencyKey'
    );
    return {
      result: {
        journalEntry: await serializeJournalEntry(fyo, doc),
        cost: moneyToString(out.cost),
        depreciationToDate: moneyToString(out.depreciationToDate),
        accumulatedDepreciation: moneyToString(out.accumulated),
        netBookValue: moneyToString(out.netBookValue),
        proceeds: moneyToString(out.proceeds),
        gain: moneyToString(out.gain),
        ...(out.checks.length ? { checks: out.checks } : {}),
        drafts: [{ schemaName: JOURNAL_ENTRY, name: out.journalEntry }],
      },
      reference: { schemaName: JOURNAL_ENTRY, name: out.journalEntry },
    };
  },
};
