/**
 * Pacioli (#116 round 116-1, tools r142): Vietnam's micro-enterprises
 * (organization type `micro`, Circular 58/2026), the company's side. The
 * rules and their sources are the pack's (regional/vnMicro.ts).
 *
 * - **The tax group, dated** (MicroTaxGroup): the VAT method × the CIT
 *   method, groups 1–4 (TT58 Art. 4(1), 5–8), which decide the books. The
 *   owner sets it, an approver action (POST /api/approvals/settings
 *   `microTaxGroup`), recorded as `set_micro_tax_group`. Each change adds a
 *   row; none is overwritten, so the rows are the history. **It changes on
 *   any day** (the tax methods change under tax law, Art. 4(1); the books
 *   switch on that day and carry their balances, Art. 11(2)); only the
 *   regime choice waits for a year's start (models/organizationType.ts).
 *   On a day, the group is the latest row in force (effectiveFrom on or
 *   before it, then the order recorded).
 * - **Refused for a company that is not micro on that day**
 *   (BUSINESS_RULE_VIOLATION, NOT_MICRO): a company becoming micro at the
 *   next fiscal year's start may set its group from that day.
 * - **No agent tool sets it.** Agents read it in the settings' answer.
 * - **The regime of the day's fiscal year** (TT132 or TT58, Q-116-2) comes
 *   with it.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { toCalendarDate } from 'utils/dates';
import {
  fiscalYearStartOn,
  nextFiscalYearStartOn,
  organizationTypeOn,
  typeStretchStartOn,
} from 'models/organizationType';
import {
  MICRO_CIT_METHODS,
  MICRO_GROUP_CHANGE_WORDS,
  microGroupMissingWords,
  MICRO_GROUPS,
  MICRO_OPTIONAL_BOOKS,
  MICRO_REGIME_CHANGE_WORDS,
  MICRO_VAT_METHODS,
  MicroCitMethod,
  microGroupOf,
  MicroGroupRow,
  microRegimeOf,
  MicroRegimeRow,
  MicroVatMethod,
  TT58_FIRST_FISCAL_YEAR_START,
} from 'regional/vnMicro';
import { booksStartDate } from 'reports/statements/ledger';
import { AgentToolError, fieldError } from './errors';
import { addDays } from './money';
import { recordApproverAction } from './selfApproval';

export const MICRO_TAX_GROUP = 'MicroTaxGroup';

const NOTHING = 'Nothing was changed.';

/** Refused unless the company is a micro-enterprise on `asOf`. */
export async function requireMicroOn(
  fyo: Fyo,
  asOf: string,
  nothing = ''
): Promise<void> {
  const type = await organizationTypeOn(fyo, asOf);
  if (type === 'micro') return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `This company is not a micro-enterprise on ${asOf} (organizationType: ${
      type ?? 'none'
    }); the tax group is for a Vietnamese micro-enterprise (micro, Circular 58/2026) only.${
      nothing ? ` ${nothing}` : ''
    }`,
    { reason: 'NOT_MICRO', organizationType: type, asOf }
  );
}

/** The regime (TT132 or TT58) of the fiscal year containing `date`. */
export async function microRegimeOn(
  fyo: Fyo,
  date: string
): Promise<MicroRegimeRow & { fiscalYearStart: string }> {
  const fiscalYearStart = await fiscalYearStartOn(fyo, date);
  return { ...microRegimeOf(fiscalYearStart), fiscalYearStart };
}

/**
 * agent r195 (Product/UX r149 S2): the fiscal years from `fromDate` to
 * `toDate` that are still on Circular 132 (begun before 2026-07-01). No
 * Circular 58 form or book is printed over any day of one (Q-116-2).
 */
export async function tt132YearsIn(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ fiscalYearStart: string; fiscalYearEnd: string }[]> {
  const out: { fiscalYearStart: string; fiscalYearEnd: string }[] = [];
  let start = await fiscalYearStartOn(fyo, fromDate);
  while (start <= toDate) {
    const next = await nextFiscalYearStartOn(fyo, start);
    if (microRegimeOf(start).regime === 'TT132')
      out.push({ fiscalYearStart: start, fiscalYearEnd: addDays(next, -1) });
    if (next <= start) break;
    start = next;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The tax group                                                       */
/* ------------------------------------------------------------------ */

export interface MicroTaxGroupRow {
  group: MicroGroupRow['group'];
  vat: MicroVatMethod;
  cit: MicroCitMethod;
  /** The day it was recorded from (the log's; never rewritten). */
  effectiveFrom: string;
  /**
   * tools r147c (the lead's call): the day it applies from, the later of
   * effectiveFrom and the first day a group may apply
   * (microGroupEarliestFrom). A row recorded from an earlier day (before
   * r147 refused it, e.g. in a Circular 132 year) applies from then.
   */
  appliesFrom: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
}

const dateString = (v: unknown) =>
  toCalendarDate(v as Date | string) ?? String(v ?? '').slice(0, 10);

/** Every row, by effectiveFrom, then the order recorded. */
export async function microTaxGroupHistory(
  fyo: Fyo
): Promise<MicroTaxGroupRow[]> {
  const rows = (await fyo.db.getAllRaw(MICRO_TAX_GROUP, {
    fields: [
      'name',
      'vat',
      'cit',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  const earliest = rows.length ? (await microGroupEarliestFrom(fyo)).from : '';
  return rows
    .map((r) => {
      const vat = r.vat as MicroVatMethod;
      const cit = r.cit as MicroCitMethod;
      const effectiveFrom = dateString(r.effectiveFrom);
      return {
        group: microGroupOf(vat, cit).group,
        vat,
        cit,
        effectiveFrom,
        appliesFrom: effectiveFrom < earliest ? earliest : effectiveFrom,
        approverId: String(r.approverId ?? ''),
        reason: String(r.reason ?? ''),
        actionId: (r.actionId as string) || null,
        seq: Number(r.name),
      };
    })
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    );
}

/**
 * The group in force on a day: the latest row applying on or before it
 * (tools r147c: by appliesFrom, so none before the first day a group may
 * apply) within the day's micro stretch (`stretchFrom`, the day the company last became
 * micro; null when it has been micro since before every type change).
 * None on a day the company is not micro (core-dev's reading S3-2), and a
 * row set in an earlier micro stretch doesn't carry into a later one (the
 * lead's call on verifier-2 r101 S3 2, tools r143).
 */
export async function microTaxGroupOn(fyo: Fyo, asOf: string) {
  const history = await microTaxGroupHistory(fyo);
  const micro = (await organizationTypeOn(fyo, asOf)) === 'micro';
  const stretchFrom = micro ? await typeStretchStartOn(fyo, asOf) : null;
  const inForce = micro
    ? history
        .filter(
          (h) =>
            h.appliesFrom <= asOf &&
            (stretchFrom === null || h.effectiveFrom >= stretchFrom)
        )
        .pop() ?? null
    : null;
  return {
    asOf,
    stretchFrom,
    inForce,
    group: inForce ? microGroupOf(inForce.vat, inForce.cit) : null,
    history,
  };
}

/**
 * Issue 256: whether the micro-enterprise deducts its input VAT on a day
 * (tax groups 3 and 4). False with no group in force: it isn't known.
 */
export async function microGroupOnDeducts(fyo: Fyo, asOf: string) {
  return (await microTaxGroupOn(fyo, asOf)).inForce?.vat === 'deduction';
}

/**
 * tools r147 (lead, on verifier-2's r146 probe): the first day a tax group
 * may apply from, and why. Circular 58's groups apply from the company's
 * first fiscal year under it (one starting on or after 2026-07-01; before,
 * the year is Circular 132's), and not before its books: the start of the
 * fiscal year that holds the earlier of its first live ledger row and the
 * fiscal year it was set up for (a group from that year's first day keeps
 * a mid-year start's months, as the Settings card offers).
 */
export async function microGroupEarliestFrom(fyo: Fyo): Promise<{
  from: string;
  tt58From: string;
  booksFrom: string;
}> {
  const holding = await fiscalYearStartOn(fyo, TT58_FIRST_FISCAL_YEAR_START);
  const tt58From =
    holding < TT58_FIRST_FISCAL_YEAR_START
      ? await nextFiscalYearStartOn(fyo, holding)
      : holding;
  const setup =
    toCalendarDate(
      (await fyo.getValue('AccountingSettings', 'fiscalYearStart')) as
        | Date
        | string
    ) ?? tt58From;
  const posted = await booksStartDate(fyo);
  const booksFrom = await fiscalYearStartOn(
    fyo,
    posted !== null && posted < setup ? posted : setup
  );
  return {
    from: booksFrom > tt58From ? booksFrom : tt58From,
    tt58From,
    booksFrom,
  };
}

/** Refused when `from` is before the first day a group may apply from. */
async function requireGroupFromInRange(fyo: Fyo, from: string) {
  const e = await microGroupEarliestFrom(fyo);
  if (from >= e.from) return;
  const tt132 = from < e.tt58From;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    tt132
      ? `The tax group applies from ${
          e.from
        }: ${from} is in a fiscal year under Circular 132/2018 (it began before ${TT58_FIRST_FISCAL_YEAR_START}), and Circular 58/2026's tax groups apply from this company's first fiscal year under it${
          e.from === e.tt58From ? '' : ` and its books, which start then`
        }. ${NOTHING}`
      : `The tax group applies from ${e.from}: ${from} is before this company's books start (the fiscal year from ${e.booksFrom}), Circular 58/2026. ${NOTHING}`,
    {
      field: 'microTaxGroup.effectiveFrom',
      reason: tt132 ? 'TT132_YEAR' : 'BEFORE_BOOKS_START',
      effectiveFrom: from,
      earliestFrom: e.from,
    }
  );
}

/**
 * tools r147b (Product/UX S2 on r147): on a day before the first day a
 * group may apply from (a Circular 132 year, or before the books start),
 * the first group set from that day on, with its day; null with none. The
 * pages then say it, rather than ask for a group the owner has set.
 */
export async function microGroupAhead(
  fyo: Fyo,
  asOf: string
): Promise<{
  earliestFrom: string;
  next: {
    effectiveFrom: string;
    recordedFrom: string;
    group: MicroGroupRow['group'];
    words: MicroGroupRow['words'];
    books: string[];
  } | null;
} | null> {
  const { from } = await microGroupEarliestFrom(fyo);
  if (asOf >= from) return null;
  const { history } = await microTaxGroupOn(fyo, asOf);
  // tools r147c: by the day each row applies (a row recorded earlier
  // applies from `from`), with the day it was recorded from.
  const days = [...new Set(history.map((h) => h.appliesFrom))].sort();
  for (const day of days) {
    const on = await microTaxGroupOn(fyo, day);
    if (on.group && on.inForce)
      return {
        earliestFrom: from,
        next: {
          effectiveFrom: on.inForce.appliesFrom,
          recordedFrom: on.inForce.effectiveFrom,
          group: on.group.group,
          words: on.group.words,
          books: [...on.group.books],
        },
      };
  }
  return { earliestFrom: from, next: null };
}

/** The words asking for a group: from the first day one may apply, if later. */
function missingWords(
  stretchFrom: string | null,
  history: { effectiveFrom: string }[],
  ahead: Awaited<ReturnType<typeof microGroupAhead>>
) {
  if (ahead) return microGroupMissingWords(ahead.earliestFrom);
  return microGroupMissingWords(
    stretchFrom,
    stretchFrom !== null && history.some((h) => h.effectiveFrom < stretchFrom)
  );
}

export async function setMicroTaxGroup(
  fyo: Fyo,
  input: {
    vat: string;
    cit: string;
    effectiveFrom: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  group: MicroGroupRow['group'];
  vat: MicroVatMethod;
  cit: MicroCitMethod;
  effectiveFrom: string;
  changed: boolean;
  actionId: string | null;
}> {
  await requireMicroOn(fyo, input.effectiveFrom, NOTHING);
  await requireGroupFromInRange(fyo, input.effectiveFrom);
  if (!(MICRO_VAT_METHODS as readonly string[]).includes(input.vat))
    throw fieldError(
      'microTaxGroup.vat',
      `"${input.vat}" is not a VAT method (${MICRO_VAT_METHODS.join(
        ', '
      )}). ${NOTHING}`
    );
  if (!(MICRO_CIT_METHODS as readonly string[]).includes(input.cit))
    throw fieldError(
      'microTaxGroup.cit',
      `"${input.cit}" is not a CIT method (${MICRO_CIT_METHODS.join(
        ', '
      )}). ${NOTHING}`
    );
  const vat = input.vat as MicroVatMethod;
  const cit = input.cit as MicroCitMethod;
  const { group } = microGroupOf(vat, cit);
  const { inForce } = await microTaxGroupOn(fyo, input.effectiveFrom);
  // The same group already in force from that very day: nothing to add.
  // tools r148 (verifier-2 r147c S4): the day it applies from, not the one
  // it was recorded from (a group recorded in a now-refused year applies
  // from the first allowed day; setting it again from there adds nothing).
  if (
    inForce?.vat === vat &&
    inForce.cit === cit &&
    inForce.appliesFrom === input.effectiveFrom
  )
    return {
      group,
      vat,
      cit,
      effectiveFrom: input.effectiveFrom,
      changed: false,
      actionId: null,
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_micro_tax_group',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        group,
        vat,
        cit,
        effectiveFrom: input.effectiveFrom,
        before: inForce
          ? {
              group: inForce.group,
              vat: inForce.vat,
              cit: inForce.cit,
              effectiveFrom: inForce.effectiveFrom,
            }
          : null,
      },
    });
    await fyo.doc
      .getNewDoc(MICRO_TAX_GROUP, {
        vat,
        cit,
        effectiveFrom: input.effectiveFrom,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    group,
    vat,
    cit,
    effectiveFrom: input.effectiveFrom,
    changed: true,
    actionId,
  };
}

/**
 * tools r144 (Product/UX: Forms sent a micro owner to Accounting books
 * without saying which, if any, are theirs): a micro-enterprise's books
 * today, for list_accounting_books: the fiscal year's regime (Circular
 * 132/2018 for one that began before 2026-07-01, with its note: Pacioli
 * has no TT132 books), the tax group in force and its books (none, with
 * the words asking for a group, when none is set).
 *
 * tools r145 (core-dev's S3-3, with agent r191's dated lists): on any day,
 * not only today: the list asked with `asOf` gives that day's (the type
 * and the group in force then). One helper for both.
 */
export async function microBooksOn(fyo: Fyo, day: string) {
  const { stretchFrom, group, history } = await microTaxGroupOn(fyo, day);
  const regime = await microRegimeOn(fyo, day);
  // tools r147b: before the first day a group may apply from, that day and
  // the group set from it (then nothing is asked for).
  const ahead = group ? null : await microGroupAhead(fyo, day);
  return {
    asOf: day,
    regime: regime.regime,
    fiscalYearStart: regime.fiscalYearStart,
    regimeNote: regime.note,
    group: group?.group ?? null,
    // tools r144b (Product/UX S4): what the group is, in words (en, vi, pl).
    groupWords: group?.words ?? null,
    books: group?.books ?? [],
    optionalBooks: [...MICRO_OPTIONAL_BOOKS],
    ...(ahead ? ahead : {}),
    ...(group || ahead?.next
      ? {}
      : { missing: missingWords(stretchFrom, history, ahead) }),
  };
}

/**
 * The settings' answer for a micro-enterprise, today or from the next
 * fiscal year's start (a change waiting); nothing for any other company.
 */
export async function microTaxGroupSettings(fyo: Fyo, today: string) {
  const yearStart = await fiscalYearStartOn(fyo, today);
  const nextYear = await nextFiscalYearStartOn(fyo, yearStart);
  const microToday = (await organizationTypeOn(fyo, today)) === 'micro';
  if (!microToday && (await organizationTypeOn(fyo, nextYear)) !== 'micro')
    return {};
  const asOf = microToday ? today : nextYear;
  const { stretchFrom, inForce, group, history } = await microTaxGroupOn(
    fyo,
    asOf
  );
  const regime = await microRegimeOn(fyo, asOf);
  const ahead = group ? null : await microGroupAhead(fyo, asOf);
  return {
    microTaxGroup: {
      asOf,
      stretchFrom,
      // tools r147: the first day a group may apply from (a From before
      // it is refused: a Circular 132 year, or before the books start).
      earliestFrom: (await microGroupEarliestFrom(fyo)).from,
      group: group?.group ?? null,
      // tools r147b: before that day, the group set from it, if any.
      ...(ahead ? { next: ahead.next } : {}),
      // No group for this stretch: ask for one (tools r143); "doesn't
      // carry over" only when an earlier stretch had one (tools r144);
      // tools r147b: from the first day one may apply, and not once set.
      ...(group || ahead?.next
        ? {}
        : { missing: missingWords(stretchFrom, history, ahead) }),
      vat: inForce?.vat ?? null,
      cit: inForce?.cit ?? null,
      effectiveFrom: inForce?.effectiveFrom ?? null,
      // tools r147c: the day it applies from, when later than recorded.
      appliesFrom: inForce?.appliesFrom ?? null,
      books: group?.books ?? [],
      optionalBooks: [...MICRO_OPTIONAL_BOOKS],
      statements: group?.statements ?? null,
      regime: {
        regime: regime.regime,
        fiscalYearStart: regime.fiscalYearStart,
        books: regime.books,
        basis: regime.basis,
        note: regime.note,
      },
      groups: MICRO_GROUPS.map((g) => ({
        group: g.group,
        vat: g.vat,
        cit: g.cit,
        article: g.article,
        books: g.books,
        statements: g.statements,
        words: g.words,
      })),
      changeWords: MICRO_GROUP_CHANGE_WORDS,
      regimeChangeWords: MICRO_REGIME_CHANGE_WORDS,
      history,
    },
  };
}

/**
 * #116 (116-4): when a micro company's B01/B02-DNSN are due, for the tax
 * group in force at `periodEnd` (TT58 Art. 10(1)): groups 2 and 4 (CIT on
 * taxable income) submit them within `dueDays` (90) of the fiscal year's
 * end; groups 1 and 3 (CIT as a % of revenue) submit none, though they
 * may prepare them and keep them (Art. 10(1)(b)); with no group, it is
 * not known.
 */
export async function microStatementsFiling(
  fyo: Fyo,
  form: string,
  periodEnd: string
) {
  const { group } = await microTaxGroupOn(fyo, periodEnd);
  const yearEnd = addDays(await nextFiscalYearStartOn(fyo, periodEnd), -1);
  const due = group?.statements?.forms.includes(form)
    ? addDays(yearEnd, group.statements.dueDays)
    : null;
  return {
    group: group?.group ?? null,
    fiscalYearEnd: yearEnd,
    required: due !== null,
    due,
    basis: due
      ? 'Thông tư 58/2026 Điều 10 khoản 1 điểm a'
      : group
      ? 'Thông tư 58/2026 Điều 10 khoản 1 điểm b'
      : null,
    words: due
      ? {
          local: `Nộp cho cơ quan nhà nước có thẩm quyền trong 90 ngày kể từ ngày kết thúc năm tài chính: hạn ${due}.`,
          en: `Submitted to the competent authority within 90 days of the fiscal year's end: due ${due}.`,
        }
      : group
      ? {
          local: `Nhóm ${group.group} không phải nộp báo cáo tài chính (trừ khi luật khác quy định); nếu lập thì lưu tại doanh nghiệp.`,
          en: `Group ${group.group} submits no financial statements (unless another law requires them); if prepared, they are kept by the company.`,
        }
      : {
          local: 'Chưa chọn nhóm thuế của doanh nghiệp siêu nhỏ cho ngày này.',
          en: 'No micro tax group is set for this date.',
        },
  };
}
