/**
 * Issue 301: draft_late_bill_entries. A Vietnamese supplier's bill entered
 * after some of its goods had left in a later year put
 * their part of its discount, or of VAT that can't be deducted, on its own
 * year. The tool drafts the entries that move that part to the year the goods
 * left in. It only drafts; the rules are the core's
 * (models/inventory/yearMoveEntries.ts), checked again at posting.
 */
import { assertPeriodOpen, PeriodLockError } from 'models/closing/periodLock';
import { closingEntryNames } from 'models/closing/yearEnd';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import type { YearMovePlan } from 'models/inventory/yearMove';
import {
  LATE_BILL_TOOL,
  liveYearMoves,
  yearMoveEntries,
  yearMoveOf,
} from 'models/inventory/yearMoveEntries';
import type { YearMoveEntry } from 'models/inventory/yearMoveEntries';
import type { Fyo } from 'fyo';
import { remarkDate, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import { parseUnits, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { createDraftJournalEntry } from './imports';

const input = s.object({
  ...writeFields,
  document: s.string({
    min: 1,
    description:
      'The posted purchase invoice that was entered after its goods left.',
  }),
});
type Input = InferShape<typeof input.shape>;

const NOTHING = 'Nothing was drafted.';

/** What a plan moves and what it only names, as tools and pages give it. */
export function yearMoveView(plan: YearMovePlan) {
  return {
    document: plan.document,
    date: plan.date,
    amount: moneyToString(plan.amount),
    years: plan.years.map((y) => ({
      yearStart: y.yearStart,
      date: y.date,
      amount: moneyToString(y.amount),
      goods: y.parts.map((p) => ({
        item: p.item,
        ...(p.batch ? { batch: p.batch } : {}),
        location: p.location,
        units: p.units,
        leftWith: p.outflow,
        account: p.to.account,
        amount: moneyToString(p.amount),
      })),
    })),
    ...(plan.left.length
      ? {
          notMoved: plan.left.map((x) => ({
            item: x.item,
            leftWith: x.outflow,
            why: x.why,
            amount: moneyToString(x.amount),
          })),
        }
      : {}),
  };
}

const refuse = (
  reason: string,
  message: string,
  more: Record<string, unknown> = {},
  code:
    | 'NOT_FOUND'
    | 'CONFLICT'
    | 'BUSINESS_RULE_VIOLATION' = 'BUSINESS_RULE_VIOLATION'
) =>
  new AgentToolError(code, `${message} ${NOTHING}`, {
    reason,
    field: 'document',
    ...more,
  });

/** Those of the entries' years whose income and expenses are closed already. */
async function closedYears(fyo: Fyo, entries: YearMoveEntry[]) {
  const ends = new Set<string>();
  for (const e of entries) ends.add((await fiscalYearOf(fyo, e.date)).end);
  const out = [];
  for (const yearEnd of [...ends].sort()) {
    const closingEntries = await closingEntryNames(fyo, { date: yearEnd });
    if (closingEntries.length)
      out.push({
        yearEnd,
        closingEntries,
        note: `The year to ${yearEnd} is already closed (${closingEntries.join(
          ', '
        )}). After these entries post, draft its closing entries again (create_draft_closing_entries).`,
      });
  }
  return out;
}

/** The plan and its entries, or why there is nothing to draft. */
async function planOf(
  fyo: Fyo,
  document: string
): Promise<{ plan: YearMovePlan; entries: YearMoveEntry[] }> {
  const [row] = (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['submitted', 'cancelled'],
    filters: { name: document },
  })) as Record<string, unknown>[];
  if (!row)
    throw refuse(
      'NOT_FOUND',
      `No purchase invoice ${document}.`,
      {},
      'NOT_FOUND'
    );
  if (row.cancelled || !row.submitted)
    throw refuse(
      'YEAR_MOVE_NOT_POSTED',
      `${document} is ${
        row.cancelled ? 'cancelled' : 'a draft'
      }. Only what a posted bill put on its own year can be moved.`
    );
  const live = await liveYearMoves(fyo, document);
  if (live.length)
    throw refuse(
      'YEAR_MOVE_EXISTS',
      `${live
        .map((x) => `${x.name} (${x.submitted ? 'posted' : 'a draft'})`)
        .join(', ')} already move it.`,
      { entries: live.map((x) => x.name) },
      'CONFLICT'
    );
  const plan = await yearMoveOf(fyo, document);
  const entries = plan ? yearMoveEntries(fyo, plan) : [];
  if (!plan || !entries.length)
    throw refuse(
      'YEAR_MOVE_NOTHING',
      plan?.left.length
        ? `${document} has a part on goods that left in a later year, but they had been moved or made into others before. Pacioli can't move that part: tell the owner to give the bill to the accountant.`
        : `Nothing of ${document} belongs to a later year.`,
      plan ? { move: yearMoveView(plan) } : {}
    );
  for (const e of entries)
    try {
      await assertPeriodOpen(fyo, e.date, 'One of the entries');
    } catch (error) {
      if (!(error instanceof PeriodLockError)) throw error;
      throw refuse(
        'PERIOD_LOCKED',
        `${error.message} Both years need an entry, so neither can be made. If that year's tax return is filed, the accountant decides.`,
        { date: e.date }
      );
    }
  return { plan, entries };
}

export const draftLateBillEntriesTool: WriteTool = {
  name: LATE_BILL_TOOL,
  kind: 'write',
  description:
    "Vietnam (issue 301): DRAFT the entries that put a late bill's cost in the right year. A supplier's bill dated in December and entered after some of its goods were sold or used in January puts their part of its discount, or of VAT the company can't deduct, on December's costs; it belongs to January's. The tool drafts a set of journal entries: the first on the bill's day takes that part off its year's costs and leaves it on the goods, and one on the first day such goods left in each later year does the opposite there. The two years together don't change, and the bill stays as posted. Result: `journalEntries` (the first, then the later ones), `move` (days, amounts, the goods and what they left with; `notMoved`: goods that had been moved to another warehouse or made into others, which the entries leave out: tell the owner to give them to the accountant), `closedYears` when one of the years has posted closing entries (`note`: draft them again after these post) and `drafts`. **Ask for approval of all of them in ONE batch** (request_batch_approval with `drafts`, in that order): they post together or none does, and one alone is refused (YEAR_MOVE_TOGETHER). Before the owner approves, say the bill's number, both days and the amount. If something changes before they post, they are refused (YEAR_MOVE_STALE): discard them, the last one first, and draft them again. To cancel: the later entry first, then the first, then the bill. If the bill was entered into a year whose tax return is filed already, the accountant decides first. Refused (details.reason): NOT_FOUND, YEAR_MOVE_NOT_POSTED, YEAR_MOVE_NOTHING (nothing belongs to a later year, or only goods in `notMoved`), YEAR_MOVE_EXISTS (drafted or posted already; CONFLICT), PERIOD_LOCKED (one of the days is in a closed period).",
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    const answer = async (
      names: string[],
      plan?: YearMovePlan,
      closed: Awaited<ReturnType<typeof closedYears>> = []
    ) => {
      const docs = [];
      for (const name of names)
        docs.push(await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey'));
      const journalEntries = [];
      for (const doc of docs)
        journalEntries.push(await serializeJournalEntry(fyo, doc));
      return {
        result: {
          journalEntries,
          ...(plan ? { move: yearMoveView(plan) } : {}),
          ...(closed.length ? { closedYears: closed } : {}),
          drafts: docs
            .filter((d) => !d.submitted)
            .map((d) => ({ schemaName: JOURNAL_ENTRY, name: d.name! })),
        },
        reference: { schemaName: JOURNAL_ENTRY, name: names[0] },
      };
    };
    // Run again after an interruption: its own drafts.
    if (call.reference?.schemaName === JOURNAL_ENTRY) {
      const first = await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name);
      if (first)
        return answer(
          (await liveYearMoves(fyo, String(first.yearMoveOf))).map(
            (x) => x.name
          )
        );
    }
    const document = args.document.trim();
    const { plan, entries } = await planOf(fyo, document);
    const amount = (m: { round(n: number): string }) =>
      parseUnits(m.round(2)) ?? ZERO;
    const names = await withDbTransaction(fyo, async () => {
      const out: string[] = [];
      for (const e of entries) {
        const [first] = out;
        const later = entries[1].date;
        const remark = remarkPair(fyo, (language) => {
          const from = remarkDate(language, plan.date);
          const on = remarkDate(language, first ? e.date : later);
          if (language === 'en')
            return first
              ? `The part of ${document} (${from}) for goods that left on ${on} or later. It goes with ${first}, which takes it out of the bill's year.`
              : `Takes the part of ${document} for goods that left on ${on} or later out of this year's costs. The next entry puts it in the year they left.`;
          const words = REMARK_WORDS.lateBill;
          return first
            ? words.later[language](document, from, on, first)
            : words.first[language](document, on);
        });
        const name = await createDraftJournalEntry(fyo, {
          date: e.date,
          referenceNumber: null,
          referenceDate: null,
          userRemark: remark.userRemark,
          remarkEn: remark.remarkEn ?? null,
          yearMove: { of: document, ...(first ? { after: first } : {}) },
          lines: e.lines.map((l) => ({
            account: l.account,
            amount: l.debit ? amount(l.debit) : -amount(l.credit!),
            ...(l.costCenter ? { costCenter: l.costCenter } : {}),
            ...(l.project ? { project: l.project } : {}),
          })),
        });
        if (!first) await call.attach(JOURNAL_ENTRY, name);
        out.push(name);
      }
      return out;
    });
    return answer(names, plan, await closedYears(fyo, entries));
  },
};
