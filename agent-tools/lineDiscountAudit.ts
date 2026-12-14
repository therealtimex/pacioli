/**
 * Task rd2 (#133, the lead's OK 12-14, plan team/task/rd2/plan-p3.md §3):
 * read-only review of line discounts given as an amount. It never changes
 * a document. It lists:
 *
 * - AFTER_TAX_AMOUNT: a line with discount after tax and an amount, where
 *   "per unit" and "once per line" differ (a quantity other than 1, or a
 *   note). Pacioli posts it per unit, as every posting path did; until rd2
 *   the line itself showed it once (its Discounted Amount is computed, so
 *   it now shows what posted). If the accountant reads the amount as once
 *   per line (question Q-133-AT), these are the documents to review.
 * - SURCHARGE_LINE: a posted invoice line with a discount amount below
 *   zero (possible before rd2). A credit note can't return it (the core
 *   and create_draft_credit_note refuse: it would credit more than was
 *   charged); the way out is to cancel it, or an adjusting entry.
 *
 * Synthetic examples only in tests (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { moneyToString } from './money';
import { s } from './spec';
import type { ReadTool } from './types';

type Category = 'AFTER_TAX_AMOUNT' | 'SURCHARGE_LINE';

interface Candidate {
  schemaName: string;
  name: string;
  status: 'posted' | 'draft';
  returnAgainst: string | null;
  line: number;
  item: string;
  category: Category;
  quantity: number;
  /** The amount off each unit, as stored. */
  discountAmount: string;
  /** AFTER_TAX_AMOUNT: the line's discount as posted (per unit × quantity). */
  postedLineDiscount?: string;
}

export const getLineDiscountAuditTool: ReadTool = {
  name: 'get_line_discount_audit',
  kind: 'read',
  description:
    'Read-only review of invoice and note lines whose discount is given as an amount (off each unit). Lists (1) AFTER_TAX_AMOUNT: discount after tax with an amount, where per unit and once per line differ (a quantity other than 1, or a note). Pacioli posts it per unit; review these with the accountant if the amount was meant once per line. (2) SURCHARGE_LINE: a posted invoice line with a discount amount below zero, which no credit note can return (cancel the invoice if nothing was filed on it; otherwise an adjusting entry with the accountant). Cancelled documents are left out. No document is changed.',
  input: s.object({}),
  async run({ fyo }) {
    const candidates: Candidate[] = [];
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
      // Only documents with a line that takes an amount are read in full.
      const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: ['parent', 'itemDiscountAmount'],
        filters: { setItemDiscountAmount: true },
      })) as { parent: string; itemDiscountAmount: unknown }[];
      const parents = [
        ...new Set(
          rows
            .filter(
              (r) => !fyo.pesa(String(r.itemDiscountAmount ?? 0)).isZero()
            )
            .map((r) => r.parent)
        ),
      ].sort();
      for (const name of parents) {
        const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
        if (doc.cancelled) continue;
        const status = doc.submitted ? 'posted' : 'draft';
        for (const [i, item] of (doc.items ?? []).entries()) {
          const amount = item.itemDiscountAmount;
          if (!item.setItemDiscountAmount || !amount || amount.isZero()) {
            continue;
          }
          const base = {
            schemaName,
            name,
            status,
            returnAgainst: (doc.returnAgainst as string) || null,
            line: i + 1,
            item: String(item.item ?? ''),
            quantity: Number(item.quantity ?? 0),
            discountAmount: moneyToString(amount),
          } as const;
          if (amount.isNegative() && doc.submitted && !doc.returnAgainst) {
            candidates.push({ ...base, category: 'SURCHARGE_LINE' });
          }
          // Per unit and once per line agree only for one unit invoiced.
          const differs = !!doc.returnAgainst || Math.abs(base.quantity) !== 1;
          if (doc.discountAfterTax && differs) {
            candidates.push({
              ...base,
              category: 'AFTER_TAX_AMOUNT',
              postedLineDiscount: moneyToString(
                doc.roundToMinorUnit(amount.mul(Math.abs(base.quantity)))
              ),
            });
          }
        }
      }
    }
    return {
      candidates,
      note: 'AFTER_TAX_AMOUNT: a discount after tax given as an amount, posted for each unit (postedLineDiscount). Until this release the line showed it taken once; the ledger, totals and tax were always per unit. If your accountant says the amount was meant once for the whole line, review these documents with them. SURCHARGE_LINE: a discount below zero raised the price; no credit note can return it. Cancel the invoice if nothing has been filed on it; otherwise make an adjusting entry with your accountant. Nothing has been changed.',
      noteVi:
        'AFTER_TAX_AMOUNT: chiết khấu sau thuế nhập bằng số tiền, được ghi sổ cho từng đơn vị (postedLineDiscount). Trước bản phát hành này, dòng hàng hiển thị như thể chỉ trừ một lần; sổ cái, tổng tiền và thuế luôn tính theo từng đơn vị. Nếu kế toán cho rằng số tiền này chỉ trừ một lần cho cả dòng, hãy cùng kế toán rà soát các chứng từ này. SURCHARGE_LINE: chiết khấu nhỏ hơn 0 đã làm tăng giá; không hóa đơn điều chỉnh giảm nào trả lại được khoản này. Hãy hủy hóa đơn nếu chưa kê khai gì trên đó; nếu đã kê khai, hãy lập bút toán điều chỉnh cùng kế toán. Không chứng từ nào bị thay đổi.',
    };
  },
};
