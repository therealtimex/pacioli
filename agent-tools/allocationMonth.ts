/**
 * Issue 319: a month of a schedule, on the approval of its journal entry.
 * For each schedule the entry names: which month it is, what it spreads and
 * onto which account, who approved the bill and with what reason, what belongs
 * to an earlier year, and whether its schedules spread more than the
 * bill has.
 *
 * Whoever approves the first month sees the months, the first month and the
 * cost account here: the schedule itself posts nothing and has no approval.
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature. The words are finance-architect's (26 December 2026) or made
 * from them.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  ScheduleRow,
  allocatedTo,
  allocationDue,
  allocationSchedules,
  earlierYearOf,
  monthsEnded,
  sourceSpreadOf,
} from 'models/allocations/allocations';
import { aboveSourceWords } from 'models/allocations/sourceSpread';
import { monthIn } from 'models/fixedAssets/laterDepreciationWords';
import { amountIn, dayIn } from 'models/fixedAssets/reconciliation';
import { monthEndOf } from 'models/schedules/monthRoom';
import { ModelNameEnum } from 'models/types';
import { listApprovalRecords } from './approvals';
import type { ApprovalRecord } from './approvals';
import {
  AGENT_APPROVAL_BATCH_ITEM,
  ITEM_FIELDS,
  getBatch,
  rowToItem,
} from './batches';
import { deferredTaxNote } from './deferredTax';
import { dateToISO, moneyToString } from './money';
import type { AllocationMonthView } from './viewTypes';

type Language = 'en' | 'vi' | 'pl';
type Words = AllocationMonthView['words'];
const inEach = (f: (l: Language) => string): Words => ({
  en: f('en'),
  vi: f('vi'),
  pl: f('pl'),
});

/** The nth month of a schedule, YYYY-MM. */
function monthAt(start: string, n: number): string {
  const [y, m] = start.split('-').map(Number);
  const at = y * 12 + (m - 1) + (n - 1);
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
}

type SourceApproval = NonNullable<AllocationMonthView['sourceApproval']>;
type Decider = Pick<ApprovalRecord, 'approverKind' | 'approverCredential'>;

/** Who approved the posting of a document that is posted, alone or in a batch. */
export async function postingApproval(
  fyo: Fyo,
  source: { schemaName: string; name: string }
): Promise<(SourceApproval & Decider) | null> {
  const own = (
    await listApprovalRecords(fyo, {
      ...source,
      action: 'submit',
      status: 'approved',
    })
  ).find((a) => a.consumedAt);
  if (own)
    return {
      approverKind: own.approverKind,
      approverCredential: own.approverCredential,
      approverId: own.approverId,
      decidedAt: own.decidedAt,
      requestReason: own.requestReason,
      draftedBy: own.draftedBy,
    };
  const items = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    filters: {
      referenceType: source.schemaName,
      referenceName: source.name,
    },
    fields: ITEM_FIELDS,
  })) as Record<string, unknown>[];
  for (const item of items.map(rowToItem)) {
    if (!item.consumedAt) continue;
    const batch = await getBatch(fyo, item.batch);
    if (batch?.status === 'approved')
      return {
        approverKind: batch.approverKind,
        approverCredential: batch.approverCredential,
        approverId: batch.approverId,
        decidedAt: batch.decidedAt,
        requestReason: batch.requestReason,
        draftedBy: null,
      };
  }
  return null;
}

/** Who approved the source's posting, and why it was asked for. */
async function sourceApproval(
  fyo: Fyo,
  source: { schemaName: string; name: string }
): Promise<SourceApproval | null> {
  const by = await postingApproval(fyo, source);
  if (!by) return null;
  const { approverKind: _kind, approverCredential: _credential, ...its } = by;
  return its;
}

async function monthOf(
  fyo: Fyo,
  doc: Doc,
  s: ScheduleRow,
  date: string
): Promise<AllocationMonthView | null> {
  const due = await allocationDue(fyo, s, date);
  const mine = due.entries.find((e) => e.entry === doc.name);
  if (!mine) return null;
  // What is booked before this entry, whichever month it stands in.
  const before = due.entries
    .filter((e) => e.entry !== doc.name && e.date <= date)
    .reduce((a, e) => a.add(e.amount), fyo.pesa(0));
  const to = monthsEnded(s.startMonth, s.months, date);
  let from = to;
  while (
    from > 1 &&
    allocatedTo(fyo, s, monthEndOf(monthAt(s.startMonth, from - 1))).gt(before)
  )
    from--;
  const total = allocatedTo(fyo, s, '9999-12-31');
  const a = (m: typeof total, l: Language) => amountIn(fyo, m, l);
  const range = (l: Language) =>
    `${monthIn(monthAt(s.startMonth, from), l)} – ${monthIn(
      monthAt(s.startMonth, to),
      l
    )}`;
  // Its own amount first, so that the total isn't taken for it.
  const which = inEach((l) => {
    const [posts, all, target] = [
      a(mine.amount, l),
      a(total, l),
      s.targetAccount,
    ];
    const nth = {
      en:
        from < to
          ? `months ${from} to ${to} of ${s.months} (${range(l)})`
          : `month ${to} of ${s.months}`,
      vi:
        from < to
          ? `tháng thứ ${from} đến ${to} trong ${s.months} tháng (${range(l)})`
          : `tháng thứ ${to} trong ${s.months} tháng`,
      pl:
        from < to
          ? `miesiące od ${from} do ${to} z ${s.months} (${range(l)})`
          : `miesiąc ${to} z ${s.months}`,
    }[l];
    return {
      en: `This entry posts ${posts} to ${target} for ${nth}; the schedule's total is ${all}.`,
      vi: `Bút toán này ghi ${posts} vào ${target} cho ${nth}; tổng số của lịch phân bổ là ${all}.`,
      pl: `Ten zapis księguje ${posts} na konto ${target} za ${nth}; suma harmonogramu to ${all}.`,
    }[l];
  });
  const x = await sourceSpreadOf(fyo, s);
  const { openingDate, balanceAccount: on } = s;
  /** An opening can name the document it is left of. */
  const fromSource = (l: Language) =>
    s.sourceName
      ? { en: ', from ', vi: ', từ ', pl: ', z ' }[l] + s.sourceName
      : '';
  const spreads = openingDate
    ? inEach(
        (l) =>
          ({
            en: `It spreads ${a(s.total, l)} of what was on ${on} on ${dayIn(
              openingDate,
              l
            )}${fromSource(l)}.`,
            vi: `Khoản này phân bổ ${a(
              s.total,
              l
            )} trong số dư trên ${on} tại ngày ${dayIn(
              openingDate,
              l
            )}${fromSource(l)}.`,
            pl: `Rozlicza ${a(s.total, l)} z salda konta ${on} na dzień ${dayIn(
              openingDate,
              l
            )}${fromSource(l)}.`,
          }[l])
      )
    : x?.above
    ? aboveSourceWords(fyo, x, s.name)
    : x
    ? inEach((l) => {
        const { name } = x.source;
        const has = a(x.has, l);
        // How much an opening's earlier months took isn't stored.
        const some = !x.partOutside && x.has.gt(x.spread);
        const spread = a(x.spread, l);
        const less = x.returned
          ? {
              en: ' (after returns)',
              vi: ' (đã trừ phần trả lại)',
              pl: ' (po odjęciu zwrotów)',
            }[l]
          : '';
        return {
          en: `It spreads ${name}, which put ${has} on ${on}${less}${
            some ? `; its schedules cover ${spread} of that` : ''
          }.`,
          vi: `Khoản này phân bổ từ ${name}, đã ghi ${has} vào ${on}${less}${
            some ? `; các lịch phân bổ gồm ${spread} trong số đó` : ''
          }.`,
          pl: `Rozlicza ${name}, z którego ${has} zaksięgowano na koncie ${on}${less}${
            some ? `; harmonogramy obejmują z tego ${spread}` : ''
          }.`,
        }[l];
      })
    : null;
  const earlier = await earlierYearOf(fyo, s, date, before);
  const tax = await deferredTaxNote(fyo, s, date, mine.amount);
  const by = s.sourceName
    ? await sourceApproval(fyo, {
        schemaName: s.sourceType,
        name: s.sourceName,
      })
    : null;
  return {
    schedule: s.name,
    amount: moneyToString(mine.amount),
    source: s.sourceName
      ? { schemaName: s.sourceType, name: s.sourceName }
      : null,
    words: inEach((l) => (spreads ? `${which[l]} ${spreads[l]}` : which[l])),
    ...(x?.above ? { above: true } : {}),
    ...(earlier ? { earlierYear: earlier.toApprove } : {}),
    ...(tax ? { taxOnRevenue: tax } : {}),
    ...(by ? { sourceApproval: by } : {}),
  };
}

export async function allocationMonthNote(
  doc: Doc
): Promise<AllocationMonthView[] | null> {
  if (doc.schemaName !== ModelNameEnum.JournalEntry || doc.cancelled)
    return null;
  const names = new Set(
    ((doc.accounts ?? []) as Doc[])
      .map((l) => l.allocationSchedule)
      .filter(Boolean)
      .map(String)
  );
  const date = dateToISO(doc.date);
  if (!names.size || !date) return null;
  const out: AllocationMonthView[] = [];
  for (const s of await allocationSchedules(doc.fyo)) {
    if (!names.has(s.name) || s.sourceCancelled) continue;
    const view = await monthOf(doc.fyo, doc, s, date);
    if (view) out.push(view);
  }
  return out.length ? out : null;
}
