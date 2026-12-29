/**
 * Issue 397: the notices beside a VAT return's figures, for whoever gets only
 * the file or the paper: how many the page has, and the one on contractors'
 * VAT in words. ui/tests/testNoticesOnPages397.spec.ts keeps the server's
 * answer, the page and this count together.
 */
import { amt, day } from './format';
import { hasNotByBank } from './notByBank';
import { namedWords, notFilledKey } from './vatReturn';
import type {
  BoughtBeforeDeduction,
  ContractorTaxDays,
  VatReturn,
} from './vatReturn';

type Words = (key: string, vars?: Record<string, string>) => string;

/**
 * The foreign contractors' VAT in [24], or null. It can be deducted only with
 * the voucher for paying it, which the books may not have by the period's end.
 * Null too where the books say more: not paid, or on which day (issue 226).
 */
export function contractorsVat(r: VatReturn): string | null {
  const days = r.fctInput?.taxDays;
  if (days?.unpaid || days?.later) return null;
  const vat = r.indicators.find((i) => i.id === '24')?.ofWhichFct;
  return vat && Number(vat) > 0 ? vat : null;
}

/** More than these are only counted. */
const BILLS_NAMED = 3;

/** Issue 450: bills for goods that came before the deduction method. */
export function boughtBeforeNotices(b: BoughtBeforeDeduction, t: Words) {
  const since = day(b.since);
  const list = (key: 'here' | 'still') => {
    const x = b[key];
    if (!x) return [];
    const offForSome = key === 'still' && b.still?.offForSome;
    const documents = x.sales.slice(0, BILLS_NAMED).map((s) => ({
      ...s,
      schemaName: 'PurchaseInvoice',
    }));
    const names = documents
      .map((s) =>
        t('vatReturn.boughtBill', {
          name: s.name,
          came: day(s.delivered),
          billed: day(s.invoiceDate),
        })
      )
      .join('; ');
    const more = x.count - documents.length;
    const vars = {
      since,
      vat: amt(x.vat, x.currency),
      list: more
        ? `${names}; ${t('vatReturn.boughtMore', { count: String(more) })}`
        : names,
    };
    return [
      {
        key,
        documents,
        text:
          key === 'here'
            ? t('vatReturn.boughtHere', vars)
            : t('vatReturn.boughtStill', vars) +
              (offForSome
                ? ` ${t('vatReturn.boughtStillOff', {
                    off: amt(offForSome, x.currency),
                  })}`
                : ''),
        words: key === 'here' ? [t('vatReturn.boughtHereWhy')] : [],
        count: x.count,
        // The sentence has them already when there are only a few.
        bills: more
          ? x.sales.map((s) => ({
              schemaName: 'PurchaseInvoice',
              name: s.name,
              text: `${s.party}: ${t('vatReturn.boughtBill', {
                name: s.name,
                came: day(s.delivered),
                billed: day(s.invoiceDate),
              })}`,
            }))
          : [],
      },
    ];
  };
  const { maybe } = b;
  return [
    ...list('here'),
    ...list('still'),
    ...(maybe
      ? [
          {
            key: 'maybe' as const,
            documents: [],
            text: t('vatReturn.boughtMaybe', {
              since,
              count: String(maybe.count),
              vat: amt(maybe.vat, maybe.currency),
            }),
            words: [],
            count: maybe.count,
            bills: maybe.bills.map((s) => ({
              schemaName: 'PurchaseInvoice',
              name: s.name,
              text: `${s.party}: ${t('vatReturn.boughtUndated', {
                name: s.name,
                billed: day(s.invoiceDate),
              })}`,
            })),
          },
        ]
      : []),
  ];
}

/** Issue 226: contractors' VAT that the books haven't paid; '' without any. */
export function taxUnpaidWords(
  { unpaid }: ContractorTaxDays,
  t: Words,
  amount: (value: string) => string
): string {
  if (!unpaid) return '';
  const { without, parties } = unpaid;
  const hasCredit = Number(without['43']) > 0;
  return t(
    hasCredit
      ? 'vatReturn.contractorTaxUnpaidCredit'
      : 'vatReturn.contractorTaxUnpaid',
    {
      amount: amount(unpaid.amount),
      names: parties.join(', '),
      v24: amount(without['24']),
      v25: amount(without['25']),
      last: amount(without[hasCredit ? '43' : '40']),
    }
  );
}

/** Issue 226: the days on which it was paid, one line for each return. */
export function taxDayNotes(
  days: ContractorTaxDays,
  t: Words,
  amount: (value: string) => string
) {
  return (['later', 'earlier'] as const).flatMap((key) => {
    const rows = days[key] ?? [];
    if (!rows.length) return [];
    const list = rows
      .map((r) =>
        t('vatReturn.contractorTaxDay', {
          amount: amount(r.amount),
          names: r.parties.join(', '),
          date: day(r.day),
          entry: r.entry,
        })
      )
      .join('; ');
    const said =
      key === 'later'
        ? t('vatReturn.contractorTaxLater', { list })
        : t('vatReturn.contractorTaxEarlier', { list });
    const read = rows.some((r) => r.isRead)
      ? ` ${t('vatReturn.contractorTaxRead')}`
      : '';
    return [
      {
        key,
        text: said + read,
        documents: rows.map((r) => ({
          schemaName: 'JournalEntry',
          name: r.entry,
        })),
      },
    ];
  });
}

/**
 * The 8 % invoices to check, without the sales kept at 8 % that the notice on
 * sales delivered in an earlier period names already.
 */
export function vatCutLeft(r: VatReturn) {
  const named = new Set(
    (r.salesAcross?.deliveredEarlier?.sales ?? []).map((s) => s.name)
  );
  return (r.vatCut?.invoices ?? []).filter(
    (i) => i.ended || i.schemaName !== 'SalesInvoice' || !named.has(i.name)
  );
}

/**
 * What the page asks the reader to look at, by its part of the answer. Not
 * counted: the preview sentence and what the books don't tell (every return
 * has them), and the lines from a secondary source, which the file marks.
 */
export function vatReturnNotices(r: VatReturn): string[] {
  const days =
    (r.percentOfRevenueDays ?? []).length + (r.directMethodDays ?? []).length;
  return [
    ...r.issues.map((i) => i.code),
    ...(contractorsVat(r) ? ['fctInput'] : []),
    ...(r.fctInput?.taxDays?.unpaid ? ['contractorTaxUnpaid'] : []),
    ...(vatCutLeft(r).length ? ['vatCut'] : []),
    ...(r.salesAcross?.beforeDirect ? ['beforeDirect'] : []),
    ...(r.salesAcross?.maybeBeforeDirect ? ['maybeBeforeDirect'] : []),
    ...(r.salesAcross?.saidAfterDirect ? ['saidAfterDirect'] : []),
    ...(r.salesAcross?.invoicedLater ? ['invoicedLater'] : []),
    ...(r.salesAcross?.deliveredEarlier ? ['deliveredEarlier'] : []),
    ...(r.salesAcross?.beforeDeduction ? ['beforeDeduction'] : []),
    ...(r.salesAcross?.notInvoiced ? ['notInvoiced'] : []),
    ...(r.boughtBefore?.here ? ['boughtBefore'] : []),
    ...(r.changes ? ['changes'] : []),
    ...(r.contractorChanges ? ['contractorChanges'] : []),
    ...(hasNotByBank(r.notByBank) ? ['notByBank'] : []),
    ...(r.vatInCost ? ['vatInCost'] : []),
    ...(r.vatMethodNotSaved ? ['vatMethodNotSaved'] : []),
    ...(days ? ['otherMethodDays'] : []),
    ...(r.ownDeclaration ? ['ownDeclaration'] : []),
  ];
}

/** Said on the paper and in the file; '' without a notice. */
export function noticeCountWords(r: VatReturn, t: Words): string {
  const count = vatReturnNotices(r).length;
  return count ? t('vatReturn.noticeCount', { count: String(count) }) : '';
}

/** The sentences at the top of the file. */
export function fileNotices(
  r: VatReturn,
  t: Words,
  amount: (value: string, currency: string) => string
): string[] {
  const vat = contractorsVat(r);
  const days = r.fctInput?.taxDays;
  const inDong = (v: string) => amount(v, r.currency);
  return [
    // Issue 419: whoever has only the file sees why these lines are empty.
    ...r.notFilled
      .filter((n) => n.ids[0] === '22' && n.ids.length > 1)
      .map(
        (n) =>
          `${n.ids.map((id) => `[${id}]`).join(', ')} ${t(notFilledKey(n), {
            period: n.period ?? '',
            n: String(n.more ?? ''),
          })}`
      ),
    // Issue 427: and on what [22] rests where that return isn't recorded.
    ...r.indicators.flatMap(({ id, byReturns }) =>
      byReturns
        ? [
            `[${id}]: ${t('vatReturn.source.returns', {
              period: byReturns.made,
            })}`,
          ]
        : []
    ),
    // Issue 455: whoever copies the figures sees what they are without.
    ...(r.namedFor ? ['37', '38', '40', '41', '43'] : []).flatMap((id) =>
      namedWords(
        r,
        id,
        t,
        (value) => amount(value, 'VND'),
        (p) => p
      ).map((words) => `[${id}]: ${words}`)
    ),
    noticeCountWords(r, t),
    vat ? t('vatReturn.fctPaid', { amount: amount(vat, r.currency) }) : '',
    ...(days
      ? [
          taxUnpaidWords(days, t, inDong),
          ...taxDayNotes(days, t, inDong).map((n) => n.text),
        ]
      : []),
  ].filter(Boolean);
}
