/**
 * Issue 221, condition 5 (lead 12-18): draft_receipt_discount_correction.
 * A Vietnamese purchase invoice made from a receipt and posted before issue
 * 221 left its discount before tax on goods received not yet invoiced
 * (3389). The tool only drafts the journal entry that clears it; the rules
 * are the core's (models/inventory/receiptDiscountCorrection.ts), checked
 * again at posting.
 */
import { PeriodLockError } from 'models/closing/periodLock';
import { assertPeriodOpen } from 'models/closing/periodLock';
import { companyToday } from 'models/companyTimeZone';
import {
  correctionPlan,
  CorrectionPlan,
  RECEIPT_DISCOUNT_CORRECTION_TOOL,
  ReceiptDiscountCorrectionError,
} from 'models/inventory/receiptDiscountCorrection';
import { remarkPair } from 'utils/remarks';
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
import { issuedView, wentToView } from '../approvalReceiptDiscount';
import { WriteTool } from '../types';
import { createDraftJournalEntry } from './imports';

const input = s.object({
  ...writeFields,
  invoice: s.string({
    min: 1,
    description:
      'The purchase invoice, as get_received_not_billed `discountsNotCleared[].invoice` names it.',
  }),
  date: s.optional(
    s.date(
      "The entry's date, YYYY-MM-DD, on or after the invoice's. Default: the company's today. The split is at the end of this day."
    )
  ),
});
type Input = InferShape<typeof input.shape>;

const NOTHING = 'Nothing was drafted.';

/** The split, as the tool and the approval give it. */
export function correctionSplitView(plan: CorrectionPlan) {
  return {
    invoice: plan.invoice,
    receipt: plan.receipt,
    date: plan.date,
    discount: moneyToString(plan.discount),
    inStock: moneyToString(plan.inStock),
    sold: moneyToString(plan.sold),
    ...(plan.issued.length ? { issued: issuedView(plan.issued) } : {}),
    rows: plan.parts.map((p) => ({
      item: p.item,
      location: p.location,
      ...(p.batch ? { batch: p.batch } : {}),
      units: p.units,
      left: p.left,
      discount: moneyToString(p.discount),
      inStock: moneyToString(p.inStock),
      sold: moneyToString(p.sold),
      ...wentToView(p),
    })),
  };
}

export const draftReceiptDiscountCorrectionTool: WriteTool = {
  name: RECEIPT_DISCOUNT_CORRECTION_TOOL,
  kind: 'write',
  description:
    "Vietnam (issue 221), a PREVIEW (VN-Q12 open): DRAFT the journal entry that corrects a purchase invoice made from a receipt and posted before Pacioli took a discount before tax off the goods' cost. That invoice cleared goods received not yet invoiced (3389) at its price after the discount, so the discount stayed on 3389 and the goods (or the cost of goods sold) were that much too high. get_received_not_billed lists such invoices per receipt (`discountsNotCleared`). The entry does what the invoice now does: Dr 3389 the discount, Cr stock in hand (1561) the part on units of the receipt still in stock at the end of `date`, Cr the cost of goods sold (632) the part on units already gone; on posting it also lowers the receipt's lot in the stock ledger by the stock part (a value-only entry: quantity 0), and cancelling it takes that away. Nothing posted moves. Result: `journalEntry`, and `split` (the receipt, and per item and location: units billed, units still in stock, discount, inStock, sold; of `sold`, `issued` is on accounts the goods were used on and `made` on goods in stock made of them, issue 302). At posting the split is worked out again; if goods moved since, it is refused (RECEIPT_DISCOUNT_STALE): discard it and draft it again. Refused (details.reason): NOT_FOUND, NOT_POSTED, CANCELLED, RETURN, NO_RECEIPT, NO_DISCOUNT (no discount before tax on the receipt's goods), ALREADY_SPLIT (it took the discount off when it posted), ALREADY_CORRECTED (one correction per invoice, drafted or posted; CONFLICT), NOTHING_LEFT (the receipt has less than the discount left on 3389: cleared another way), BEFORE_INVOICE, BEFORE_STOCK_MOVES (the goods moved in stock after `date`: date it on or after `details.movedOn`), PERIOD_LOCKED (the date is in a closed period). The invoice can't be cancelled while its correction stands. Posts nothing: request_approval, then submit_document. Draft it on its own, not in a batch with stock drafts of the same goods.",
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    const answer = async (name: string, plan?: CorrectionPlan) => {
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
      return {
        result: {
          journalEntry: await serializeJournalEntry(fyo, doc),
          ...(plan ? { split: correctionSplitView(plan) } : {}),
          drafts: doc.submitted ? [] : [{ schemaName: JOURNAL_ENTRY, name }],
        },
        reference: { schemaName: JOURNAL_ENTRY, name },
      };
    };
    // Run again after an interruption: its own draft.
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    )
      return answer(call.reference.name);
    if (fyo.singles.SystemSettings?.countryCode !== 'vn')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `This is for books on a Vietnamese chart of accounts. ${NOTHING}`,
        { reason: 'VIETNAM_ONLY' }
      );
    const date = args.date ?? (await companyToday(fyo));
    let plan: CorrectionPlan;
    try {
      await assertPeriodOpen(fyo, date, 'The correction');
      plan = await correctionPlan(fyo, args.invoice.trim(), date);
    } catch (e) {
      if (e instanceof PeriodLockError)
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `${e.message} ${NOTHING}`,
          { reason: 'PERIOD_LOCKED', field: 'date' }
        );
      if (e instanceof ReceiptDiscountCorrectionError)
        throw new AgentToolError(
          e.code === 'ALREADY_CORRECTED'
            ? 'CONFLICT'
            : e.code === 'NOT_FOUND'
            ? 'NOT_FOUND'
            : 'BUSINESS_RULE_VIOLATION',
          `${e.message} ${NOTHING}`,
          {
            ...(e.more as Record<string, unknown>),
            reason: e.code,
            field:
              e.code === 'BEFORE_INVOICE' || e.code === 'BEFORE_STOCK_MOVES'
                ? 'date'
                : 'invoice',
          }
        );
      throw e;
    }
    const amount = (m: { round(n: number): string }) =>
      parseUnits(m.round(2)) ?? ZERO;
    const remark = remarkPair(fyo, (language) =>
      language === 'en'
        ? `Corrects ${plan.invoice}'s discount on goods received with ${plan.receipt}: takes it off the goods still in stock and the cost of goods sold.`
        : REMARK_WORDS.receiptDiscountCorrection[language](
            plan.invoice,
            plan.receipt
          )
    );
    const name = await createDraftJournalEntry(fyo, {
      date,
      referenceNumber: null,
      referenceDate: null,
      userRemark: remark.userRemark,
      remarkEn: remark.remarkEn ?? null,
      discountCorrectionOf: plan.invoice,
      lines: plan.lines.map((l) => ({
        account: l.account,
        amount: l.debit ? amount(l.debit) : -amount(l.credit!),
        ...(l.costCenter ? { costCenter: l.costCenter } : {}),
        ...(l.project ? { project: l.project } : {}),
      })),
    });
    await call.attach(JOURNAL_ENTRY, name);
    return answer(name, plan);
  },
};
