/**
 * #90 (lead core2-task r113–r115, team/core-dev-2/plan-90.md): donor
 * restrictions for a company on the US nonprofit pack: the record, what's
 * left of each, and a release.
 *
 * The rules are the core's (models/baseModels/DonorRestriction/
 * restrictions.ts): a restriction rides on journal lines as
 * `donorRestriction`; what's left is the sum of its live ledger rows; a
 * release is a journal entry Dr 4800 naming it / Cr 4800 naming none,
 * drafted here and approved and posted like any other (no gate change);
 * taking more than is left, at the entry's date or later, is refused at
 * the draft's save and again at submit.
 *
 * A restriction is master data: creating or changing one posts nothing, so
 * no approval; each change leaves an AuditRecord (DonorRestrictionAdded /
 * DonorRestrictionChanged) in the transaction that writes it.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  allRestrictions,
  isReleaseAccount,
  leftOf,
  releaseAccount,
  RestrictionRecord,
  restrictionRecord,
  RestrictionRow,
  restrictionRows,
} from 'models/baseModels/DonorRestriction/restrictions';
import {
  centsToString,
  toCents,
} from 'models/regionalModels/us/donorAcknowledgment';
import { calendarDateString } from 'models/posting/postingContent';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError, toAgentToolError } from '../errors';
import {
  companyCurrency,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { parseUnits } from '../decimal';
import { createDraftJournalEntry } from './imports';
import { RemarkLanguage, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const RESTRICTION = ModelNameEnum.DonorRestriction;
const JOURNAL_ENTRY = ModelNameEnum.JournalEntry;
type Raw = Record<string, unknown>;

/** Refused on a company without the US nonprofit pack. */
async function assertPack(fyo: Fyo) {
  if ((await reportingPack(fyo)) !== US_NONPROFIT)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'Donor restrictions are for a company on the US nonprofit chart (chartOfAccounts "us-nonprofit").',
      { reason: 'PACK_REQUIRED' }
    );
}

/** A name taken by another restriction, letter case ignored. */
async function taken(fyo: Fyo, name: string): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(RESTRICTION, {
    fields: ['name'],
  })) as { name: string }[];
  return (
    rows.find((r) => r.name.toLowerCase() === name.toLowerCase())?.name ?? null
  );
}

/** The core's refusal of a save, on `field` (its words kept). */
function saveError(err: unknown, field: string): AgentToolError {
  const e = toAgentToolError(err);
  if (e.code === 'VALIDATION_ERROR' || e.code === 'BUSINESS_RULE_VIOLATION')
    return new AgentToolError(e.code, e.message, {
      ...(e.details ?? {}),
      field,
    });
  return e;
}

const kindInput = s.optional(
  s.enum(
    ['Purpose', 'Time'] as const,
    '"Purpose" (default): released when the purpose is met. "Time": released from availableFrom.'
  )
);

/* ------------------------------------------------------------------ */
/* create_donor_restriction / update_donor_restriction                  */
/* ------------------------------------------------------------------ */

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'The restriction, e.g. "Children\'s stage program 2026".',
  }),
  purpose: s.string({
    max: 1000,
    description: 'What the donor asked, in their words.',
  }),
  kind: kindInput,
  availableFrom: s.optional(
    s.date(
      'Time: the day it can be released from (required). Purpose: optional.'
    )
  ),
  donor: s.optional(
    s.string({ max: 200, description: 'The donor (a party), when one.' })
  ),
  longLivedAssets: s.optional(
    s.boolean(
      'The donor restricted it to buying, building or improving long-lived assets (a capital campaign, a building fund): the cash received for it is financing on the cash flow statement, not operating (ASC 958-230-45). Default false.'
    )
  ),
});

async function donorName(fyo: Fyo, donor?: string): Promise<string | null> {
  const d = donor?.trim();
  if (!d) return null;
  if (!(await fyo.db.exists(ModelNameEnum.Party, d)))
    throw fieldError('donor', `party "${d}" doesn't exist`, 'NOT_FOUND');
  return d;
}

export const createDonorRestrictionTool: WriteTool = {
  name: 'create_donor_restriction',
  kind: 'write',
  description:
    '#90, a US nonprofit pack company only: add a donor restriction (what a donor asked a gift be used for, or when). A recorded configuration change: posts nothing, no approval; leaves an AuditRecord (DonorRestrictionAdded). Then a restricted gift is a journal line naming it (create_draft_journal_entry, lines[].donorRestriction, on an Income account) and a release is create_draft_restriction_release. Refused: a company without the pack (VALIDATION_ERROR, details.reason PACK_REQUIRED); a name taken, letter case ignored (CONFLICT on name); kind "Time" without availableFrom (VALIDATION_ERROR on availableFrom); a donor that doesn\'t exist (NOT_FOUND on donor). longLivedAssets true marks a restriction to buying or building long-lived assets: the cash its gifts bring in is financing on the cash flow statement (get_cash_flow_statement line restrictedLongLivedReceipts), not operating.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === RESTRICTION &&
      (await fyo.db.exists(RESTRICTION, call.reference.name))
    ) {
      const id = configAuditName(call.key, call.reference.name);
      return {
        result: {
          restriction: await restrictionRecord(fyo, call.reference.name),
          changed: true,
          auditRecord: (await fyo.db.exists(ModelNameEnum.AuditRecord, id))
            ? id
            : null,
        },
        reference: call.reference,
      };
    }
    await assertPack(fyo);
    const name = input.name.trim();
    const existing = await taken(fyo, name);
    if (existing)
      throw new AgentToolError(
        'CONFLICT',
        `name: donor restriction "${existing}" already exists${
          existing === name
            ? ''
            : ' (names are compared without regard to letter case)'
        }; change it with update_donor_restriction, or choose another name`,
        { field: 'name' }
      );
    const kind = input.kind ?? 'Purpose';
    if (kind === 'Time' && !input.availableFrom)
      throw fieldError(
        'availableFrom',
        'a time restriction needs the day it can be released from'
      );
    const donor = await donorName(fyo, input.donor);
    try {
      const auditRecord = await withDbTransaction(fyo, async () => {
        await fyo.doc
          .getNewDoc(RESTRICTION, {
            name,
            purpose: input.purpose.trim(),
            kind,
            availableFrom: input.availableFrom ?? null,
            donor,
            longLivedAssets: input.longLivedAssets ?? false,
          })
          .sync();
        const record = await recordConfigAudit(fyo, {
          tool: 'create_donor_restriction',
          kind: 'DonorRestrictionAdded',
          key: call.key,
          agentId: input.agentId,
          reason: input.reason,
          targetType: RESTRICTION,
          targetName: name,
          before: null,
          after: await restrictionRecord(fyo, name),
        });
        await call.attach(RESTRICTION, name);
        return record;
      });
      return {
        result: {
          restriction: await restrictionRecord(fyo, name),
          changed: true,
          auditRecord,
        },
        reference: { schemaName: RESTRICTION, name },
      };
    } catch (err) {
      throw saveError(err, 'name');
    }
  },
};

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'The restriction to change.' }),
  purpose: s.optional(s.string({ max: 1000, description: 'New words.' })),
  availableFrom: s.optional(s.date('Time: the new release day.')),
  donor: s.optional(
    s.string({ max: 200, description: 'The donor (a party); "" for none.' })
  ),
  disabled: s.optional(
    s.boolean(
      'Retire it (true): no new line names it (refused at save); posted entries keep it. Back with false.'
    )
  ),
  longLivedAssets: s.optional(
    s.boolean(
      'The donor restricted it to buying, building or improving long-lived assets (a capital campaign, a building fund): the cash received for it is financing on the cash flow statement, not operating (ASC 958-230-45). Default false.'
    )
  ),
});

export const updateDonorRestrictionTool: WriteTool = {
  name: 'update_donor_restriction',
  kind: 'write',
  description:
    "#90: change a donor restriction's purpose, release day or donor, mark it for long-lived assets (longLivedAssets: its gifts' cash is financing on the cash flow, for every period, posted gifts included), or retire it (disabled: no new gift can name it; what's left can still be released or returned, core2 r169d). A recorded configuration change: posts nothing, no approval; leaves an AuditRecord (DonorRestrictionChanged) with before and after. Its kind and name stay. Refused: one that doesn't exist (NOT_FOUND on name); a time restriction left without availableFrom.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    await assertPack(fyo);
    const before = await restrictionRecord(fyo, input.name);
    if (!before)
      throw fieldError(
        'name',
        `donor restriction "${input.name}" doesn't exist`,
        'NOT_FOUND'
      );
    const changes: Record<string, unknown> = {};
    if (input.purpose !== undefined) changes.purpose = input.purpose.trim();
    if (input.availableFrom !== undefined)
      changes.availableFrom = input.availableFrom;
    if (input.donor !== undefined)
      changes.donor = await donorName(fyo, input.donor);
    if (input.disabled !== undefined) changes.disabled = input.disabled;
    if (input.longLivedAssets !== undefined)
      changes.longLivedAssets = input.longLivedAssets;
    const same = Object.entries(changes).every(
      ([k, v]) =>
        (before as unknown as Record<string, unknown>)[k] === (v ?? null)
    );
    if (same)
      return {
        result: { restriction: before, changed: false, auditRecord: null },
      };
    try {
      const auditRecord = await withDbTransaction(fyo, async () => {
        const doc = await fyo.doc.getDoc(RESTRICTION, input.name);
        await doc.setAndSync(changes as DocValueMap);
        const record = await recordConfigAudit(fyo, {
          tool: 'update_donor_restriction',
          kind: 'DonorRestrictionChanged',
          key: call.key,
          agentId: input.agentId,
          reason: input.reason,
          targetType: RESTRICTION,
          targetName: input.name,
          before,
          after: await restrictionRecord(fyo, input.name),
        });
        await call.attach(RESTRICTION, input.name);
        return record;
      });
      return {
        result: {
          restriction: await restrictionRecord(fyo, input.name),
          changed: true,
          auditRecord,
        },
        reference: { schemaName: RESTRICTION, name: input.name },
      };
    } catch (err) {
      throw saveError(err, Object.keys(changes)[0] ?? 'name');
    }
  },
};

/* ------------------------------------------------------------------ */
/* list_donor_restrictions                                              */
/* ------------------------------------------------------------------ */

const listInput = s.object({
  asOf: s.optional(s.date("Default the company's today.")),
  status: s.optional(
    s.enum(
      ['open', 'released', 'all'] as const,
      '"open" (default): not fully released, so something left, or nothing received yet and not retired (a retired one is open only while something is left). "released": something received and nothing left (a new one never is). "all".'
    )
  ),
});

export interface DonorRestrictionEntry {
  entry: string;
  date: string;
  kind: 'contribution' | 'release' | 'opening' | 'other';
  amount: string;
}

export interface DonorRestrictionView extends RestrictionRecord {
  contributed: string;
  released: string;
  other: string;
  left: string;
  due: boolean;
  pendingReleases: { count: number; amount: string };
  entries: DonorRestrictionEntry[];
}

export interface DonorRestrictionsAnswer {
  asOf: string;
  status: 'open' | 'released' | 'all';
  currency: string;
  restrictions: DonorRestrictionView[];
  totals: {
    contributed: string;
    released: string;
    other: string;
    left: string;
  };
}

/** Open release drafts naming each restriction: count and Σ debit on 4800. */
async function pendingReleases(
  fyo: Fyo
): Promise<Map<string, { count: number; amount: bigint }>> {
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'debit', 'donorRestriction'],
    filters: { donorRestriction: ['!=', ''] },
  })) as Raw[];
  const out = new Map<string, { count: number; amount: bigint }>();
  if (!lines.length) return out;
  const parents = [...new Set(lines.map((l) => String(l.parent)))];
  const drafts = new Set(
    (
      (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
        fields: ['name'],
        filters: { name: ['in', parents], submitted: false, cancelled: false },
      })) as Raw[]
    ).map((r) => String(r.name))
  );
  const cache = new Map();
  const seen = new Set<string>();
  for (const l of lines) {
    const parent = String(l.parent);
    if (!drafts.has(parent)) continue;
    const debit = toCents(l.debit);
    if (debit <= 0n) continue;
    if (!(await isReleaseAccount(fyo, String(l.account), cache))) continue;
    const name = String(l.donorRestriction);
    const p = out.get(name) ?? { count: 0, amount: 0n };
    p.amount += debit;
    const key = `${name}\u0000${parent}`;
    if (!seen.has(key)) {
      seen.add(key);
      p.count += 1;
    }
    out.set(name, p);
  }
  return out;
}

export async function listDonorRestrictions(
  fyo: Fyo,
  input: { asOf?: string; status?: 'open' | 'released' | 'all' }
): Promise<DonorRestrictionsAnswer> {
  await assertPack(fyo);
  const asOf = input.asOf ?? (await companyToday(fyo));
  const status = input.status ?? 'open';
  // verifier-2 r117 note 1: the company's currency is SystemSettings'.
  const currency = companyCurrency(fyo);
  const records = await allRestrictions(fyo);
  const rows = await restrictionRows(fyo);
  const pending = await pendingReleases(fyo);
  // The entries' types, for openings.
  const refs = [
    ...new Set(
      [...rows.values()]
        .flat()
        .filter((r) => r.referenceType === JOURNAL_ENTRY)
        .map((r) => r.referenceName)
    ),
  ];
  const entryType = new Map(
    (refs.length
      ? ((await fyo.db.getAllRaw(JOURNAL_ENTRY, {
          fields: ['name', 'entryType'],
          filters: { name: ['in', refs] },
        })) as Raw[])
      : []
    ).map((r) => [String(r.name), String(r.entryType ?? '')])
  );
  const cache = new Map();
  const totals = { contributed: 0n, released: 0n, other: 0n, left: 0n };
  const out: DonorRestrictionView[] = [];
  for (const record of records) {
    const mine = (rows.get(record.name) ?? []).filter((r) => r.date <= asOf);
    let contributed = 0n;
    let released = 0n;
    let other = 0n;
    const byEntry = new Map<string, { rows: RestrictionRow[] }>();
    for (const r of mine) {
      const income =
        String(
          (await fyo.getValue(ModelNameEnum.Account, r.account, 'rootType')) ??
            ''
        ) === 'Income';
      const release = await isReleaseAccount(fyo, r.account, cache);
      // A year-end close moves a restriction's income into 3200 naming it:
      // its rows net to nothing for the restriction, a reversal of no gift
      // or release, so they count as other.
      const closing = entryType.get(r.referenceName) === 'Closing Entry';
      if (closing) other += r.net;
      else if (release) released -= r.net;
      else if (income && r.net > 0n) contributed += r.net;
      else other += r.net;
      const key = `${r.referenceType}\u0000${r.referenceName}`;
      const e = byEntry.get(key) ?? { rows: [] };
      e.rows.push(r);
      byEntry.set(key, e);
    }
    const left = leftOf(mine, null);
    // core2 r169c (Product/UX words-r172b S3; the lead): "open" is not
    // fully released: nothing received yet (no row naming it up to asOf),
    // or something left. "released" is something received and nothing
    // left, so a new restriction is never released. core2 r169b
    // (Product/UX PRODUCTUX-core2-r169b-retired; the lead): a retired one
    // is open only while something is left (it still has to be released or
    // returned); retired with nothing received, it is under "all" only.
    const fresh = mine.length === 0;
    if (status === 'open' && !(left > 0n || (fresh && !record.disabled)))
      continue;
    if (status === 'released' && (left > 0n || fresh)) continue;
    const entries: DonorRestrictionEntry[] = [];
    for (const { rows: er } of byEntry.values()) {
      const r0 = er[0];
      const net = er.reduce((sum, r) => sum + r.net, 0n);
      const hasRelease = (
        await Promise.all(
          er.map((r) => isReleaseAccount(fyo, r.account, cache))
        )
      ).some(Boolean);
      const type = entryType.get(r0.referenceName);
      entries.push({
        entry: r0.referenceName,
        date: r0.date,
        kind:
          type === 'Closing Entry'
            ? 'other'
            : hasRelease
            ? 'release'
            : type === 'Opening Entry'
            ? 'opening'
            : net > 0n && type !== 'Closing Entry'
            ? 'contribution'
            : 'other',
        amount: centsToString(net),
      });
    }
    entries.sort((a, b) =>
      a.date === b.date
        ? a.entry.localeCompare(b.entry)
        : a.date < b.date
        ? -1
        : 1
    );
    const p = pending.get(record.name) ?? { count: 0, amount: 0n };
    totals.contributed += contributed;
    totals.released += released;
    totals.other += other;
    totals.left += left;
    out.push({
      ...record,
      contributed: centsToString(contributed),
      released: centsToString(released),
      other: centsToString(other),
      left: centsToString(left),
      due:
        record.kind === 'Time' &&
        !!record.availableFrom &&
        record.availableFrom <= asOf &&
        left > 0n,
      pendingReleases: { count: p.count, amount: centsToString(p.amount) },
      entries,
    });
  }
  return {
    asOf,
    status,
    currency,
    restrictions: out,
    totals: {
      contributed: centsToString(totals.contributed),
      released: centsToString(totals.released),
      other: centsToString(totals.other),
      left: centsToString(totals.left),
    },
  };
}

export const listDonorRestrictionsTool: ReadTool = {
  name: 'list_donor_restrictions',
  kind: 'read',
  description:
    '#90, a US nonprofit pack company only: the donor restrictions and what\'s left of each, from the live ledger up to asOf. Each: name, purpose, kind (Purpose or Time), availableFrom, donor, longLivedAssets (its gifts\' cash is financing on the cash flow), disabled; contributed (gifts: credits on income lines naming it), released (debits on 4800 naming it), other (refunds −, openings on 3200 +; a year-end close nets 0), left = contributed − released + other; due (a Time restriction whose day has come with something left); pendingReleases (open release drafts naming it: count and amount); entries (each posted entry naming it: date, kind contribution, release, opening or other, its net amount). status "open" (default) lists those not fully released: something left, or nothing received yet and not retired; "released", those that received something and have nothing left (a new one never is). Amounts are decimal strings in the company currency.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    return listDonorRestrictions(ctx.fyo, input);
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_restriction_release                                     */
/* ------------------------------------------------------------------ */

const releaseInput = s.object({
  ...writeFields,
  restriction: s.string({
    max: 140,
    description: 'The donor restriction to release from.',
  }),
  amount: s.money({
    positive: true,
    description:
      'The amount to release, in the company currency (at most 2 decimals). At most what is left of the restriction on the date and after it.',
  }),
  date: s.date('The release date, YYYY-MM-DD.'),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description:
        'Why it is released, e.g. "the stage program ran in August". Default: the reason (from the approval UI, none: the remark is then "Release from restriction "R"" alone).',
    })
  ),
});

export const createDraftRestrictionReleaseTool: WriteTool = {
  name: 'create_draft_restriction_release',
  kind: 'write',
  description:
    "#90, a US nonprofit pack company only: DRAFT the release of an amount from a donor restriction, when its purpose is met or its time has come: a journal entry Dr 4800 Net assets released from restrictions naming the restriction / Cr 4800 naming none. On the Statement of Activities it moves the amount from the with-restrictions column to the without (0 in the total). Posts nothing: request_approval or request_batch_approval, then submit_document / submit_batch, like any journal entry. Refused: an amount more than is left on the date or after it, so a back-dated release can't take what a later one used (BUSINESS_RULE_VIOLATION on amount, details.reason RESTRICTION_EXCEEDED, details.left); a Time restriction before its availableFrom (RESTRICTION_NOT_YET_AVAILABLE); one that doesn't exist (NOT_FOUND); no 4800 account in the chart. Two drafts that fit apart but not together: the second is refused at its submit and doesn't post. Answer: journalEntry (the draft), restriction, amount, leftAfter (what's left after it, on its date).",
  input: releaseInput,
  async run(ctx, input: InferShape<typeof releaseInput.shape>, call) {
    const { fyo } = ctx;
    // #90 P3 (lead core2-task r116): a call resumed after its draft was
    // attached answers with that draft, as create_draft_journal_entry
    // does, and drafts no second release.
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
      const line = (
        (doc as unknown as { accounts?: Record<string, unknown>[] }).accounts ??
        []
      ).find((r) => r.donorRestriction && toCents(r.debit) > 0n);
      return {
        result: await releaseAnswer(
          fyo,
          call.reference.name,
          String(line?.donorRestriction ?? input.restriction),
          toCents(line?.debit ?? input.amount),
          calendarDateString(doc.date) ?? input.date
        ),
        reference: call.reference,
      };
    }
    await assertPack(fyo);
    const record = await restrictionRecord(fyo, input.restriction);
    if (!record)
      throw fieldError(
        'restriction',
        `donor restriction "${input.restriction}" doesn't exist`,
        'NOT_FOUND',
        { reason: 'RESTRICTION_NOT_FOUND' }
      );
    const account = await releaseAccount(fyo);
    if (!account)
      throw fieldError(
        'restriction',
        'the chart has no leaf income account 4800 "Net assets released from restrictions"; add it first'
      );
    if (!/^\d+(\.\d{1,2})?$/.test(input.amount.trim()))
      throw fieldError('amount', 'has more than 2 decimals; round it first');
    const cents = toCents(input.amount);
    const amountUnits = parseUnits(input.amount)!;
    let name: string;
    try {
      name = await createDraftJournalEntry(fyo, {
        date: input.date,
        entryType: 'Journal Entry',
        referenceNumber: null,
        referenceDate: null,
        ...remarkPair(fyo, (language) =>
          releaseRemark(record.name, input, language)
        ),
        lines: [
          { account, amount: amountUnits, donorRestriction: record.name },
          { account, amount: -amountUnits },
        ],
      });
    } catch (err) {
      const e = toAgentToolError(err);
      // The release has one taking line: its refusal is about `amount`.
      if (
        typeof e.details?.field === 'string' &&
        /^lines\[0\]\.debit$/.test(e.details.field)
      )
        throw new AgentToolError(e.code, e.message, {
          ...e.details,
          field: 'amount',
        });
      if (
        typeof e.details?.field === 'string' &&
        /^lines\[0\]\.donorRestriction$/.test(e.details.field)
      )
        throw new AgentToolError(e.code, e.message, {
          ...e.details,
          field: 'restriction',
        });
      throw e;
    }
    await call.attach(JOURNAL_ENTRY, name);
    return {
      result: await releaseAnswer(fyo, name, record.name, cents, input.date),
      reference: { schemaName: JOURNAL_ENTRY, name },
    };
  },
};

/**
 * #90 P4 (lead core2-task r116): the release's remark. The approval UI
 * sends no reason of its own (the route words one, "Drafted in the approval
 * UI by …", recorded with the call), so without a remark it says only what
 * the entry is; an agent's reason stands in for a remark, as before.
 */
function releaseRemark(
  restriction: string,
  input: { userRemark?: string | null; reason: string; agentId: string },
  language: RemarkLanguage = 'en'
): string {
  const head = `Release from restriction "${restriction}"`;
  const why =
    input.userRemark?.trim() ||
    (input.agentId.startsWith('human:') ? '' : input.reason);
  // Task lr1: vi or pl when the company's language is.
  if (language !== 'en')
    return REMARK_WORDS.release[language](restriction, why);
  return why ? `${head}: ${why}` : head;
}

/** The release tool's answer for its draft `name`. */
async function releaseAnswer(
  fyo: Fyo,
  name: string,
  restriction: string,
  cents: bigint,
  date: string
) {
  const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
  const rows =
    (await restrictionRows(fyo, [restriction])).get(restriction) ?? [];
  // What's left on its date once it posts (posted rows only: it's a draft).
  const leftAfter = leftOf(rows, date) - cents;
  return {
    journalEntry: await serializeJournalEntry(fyo, doc),
    restriction,
    amount: centsToString(cents),
    leftAfter: centsToString(leftAfter),
  };
}
