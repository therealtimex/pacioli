/**
 * Issue 397: the notices beside a VAT return's figures, for whoever gets only
 * the file or the paper: how many the page has, and the one on contractors'
 * VAT in words. ui/tests/testNoticesOnPages397.spec.ts keeps the server's
 * answer, the page and this count together.
 */
import { hasNotByBank } from './notByBank';
import { notFilledKey } from './vatReturn';
import type { VatReturn } from './vatReturn';

type Words = (key: string, vars?: Record<string, string>) => string;

/**
 * The foreign contractors' VAT in [24], or null. It can be deducted only with
 * the voucher for paying it, which the books may not have by the period's end.
 */
export function contractorsVat(r: VatReturn): string | null {
  const vat = r.indicators.find((i) => i.id === '24')?.ofWhichFct;
  return vat && Number(vat) > 0 ? vat : null;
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
    ...(vatCutLeft(r).length ? ['vatCut'] : []),
    ...(r.salesAcross?.beforeDirect ? ['beforeDirect'] : []),
    ...(r.salesAcross?.maybeBeforeDirect ? ['maybeBeforeDirect'] : []),
    ...(r.salesAcross?.invoicedLater ? ['invoicedLater'] : []),
    ...(r.salesAcross?.deliveredEarlier ? ['deliveredEarlier'] : []),
    ...(r.salesAcross?.beforeDeduction ? ['beforeDeduction'] : []),
    ...(r.salesAcross?.notInvoiced ? ['notInvoiced'] : []),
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
    noticeCountWords(r, t),
    vat ? t('vatReturn.fctPaid', { amount: amount(vat, r.currency) }) : '',
  ].filter(Boolean);
}
