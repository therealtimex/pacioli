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
 * - LEFTOVER_AMOUNT (issue 388): a posted invoice line that still has an
 *   amount from Frappe Books, taken off again there or replaced by a
 *   percentage (leftoverDiscounts.ts).
 *
 * Synthetic examples only in tests (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { leftoverInvoices } from './leftoverDiscounts';
import { moneyToString } from './money';
import { s } from './spec';
import type { ReadTool } from './types';

type Category = 'AFTER_TAX_AMOUNT' | 'SURCHARGE_LINE' | 'LEFTOVER_AMOUNT';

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
  /**
   * LEFTOVER_AMOUNT: a unit before tax and before a discount on the whole
   * invoice, as charged and as the line says; null where it can't be told.
   */
  chargedPerUnit?: string | null;
  lineSaysPerUnit?: string | null;
  readsWrong?: boolean | null;
  alsoInTaxReports?: boolean;
}

/** The words of finance-architect (issue 388). */
const LEFTOVER = {
  en: "LEFTOVER_AMOUNT: a discount amount that was typed on the line in Frappe Books and then taken off, or replaced by a percentage, is still stored there. The invoice's total is right. chargedPerUnit is what was charged for a unit, before VAT and before a discount on the whole invoice; a credit note should give that back. readsWrong false: a credit note gives that back, and nothing has to be done. If a part was returned at the till with v0.4.65 or older while price rules were on, compare that return with chargedPerUnit. readsWrong true: the line says lineSaysPerUnit instead, and a credit note for a part is refused; ask your accountant how to record it. If one was posted before, compare it with chargedPerUnit. readsWrong null: the discounts don't fit the invoice's total, and which line is wrong can't be told, so chargedPerUnit is null too. A credit note for a part is refused; ask your accountant what was charged. alsoInTaxReports true: the sums at each VAT rate or line of business are wrong too, and for a household the tax. Show your accountant before you file, or if you have filed already. Nothing has been changed.",
  vi: 'LEFTOVER_AMOUNT: số tiền chiết khấu đã nhập trên dòng trong Frappe Books, sau đó được bỏ hoặc thay bằng tỷ lệ phần trăm, vẫn còn lưu trên dòng. Tổng tiền của hóa đơn vẫn đúng. chargedPerUnit là số đã tính cho mỗi đơn vị, trước thuế GTGT và trước chiết khấu trên cả hóa đơn; phiếu trả hàng cần trả lại số đó. readsWrong false: phiếu trả hàng trả lại đúng số đó, không cần làm gì thêm. Nếu trước đây đã trả một phần tại quầy bán hàng bằng v0.4.65 trở về trước khi quy tắc giá đang bật, hãy so phiếu trả đó với chargedPerUnit. readsWrong true: dòng hóa đơn lại ghi lineSaysPerUnit, và phiếu trả một phần bị từ chối; hãy hỏi kế toán cách ghi nhận. Nếu trước đây đã ghi sổ một phiếu, hãy so phiếu đó với chargedPerUnit. readsWrong null: chiết khấu trên các dòng không khớp với tổng tiền của hóa đơn và không xác định được dòng nào sai, nên chargedPerUnit cũng là null. Phiếu trả một phần bị từ chối; hãy hỏi kế toán xem đã tính bao nhiêu. alsoInTaxReports true: số tiền theo từng thuế suất hoặc ngành nghề cũng sai, và với hộ kinh doanh thì cả số thuế. Hãy cho kế toán xem trước khi nộp tờ khai, và cả khi đã nộp rồi. Không chứng từ nào bị thay đổi.',
};

export const getLineDiscountAuditTool: ReadTool = {
  name: 'get_line_discount_audit',
  kind: 'read',
  description:
    'Read-only review of invoice and note lines whose discount is given as an amount (off each unit). Lists (1) AFTER_TAX_AMOUNT: discount after tax with an amount, where per unit and once per line differ (a quantity other than 1, or a note). Pacioli posts it per unit; review these with the accountant if the amount was meant once per line. (2) SURCHARGE_LINE: a posted invoice line with a discount amount below zero, which no credit note can return (cancel the invoice if nothing was filed on it; otherwise an adjusting entry with the accountant). (3) LEFTOVER_AMOUNT: a posted invoice line that still has an amount from Frappe Books, taken off again there or replaced by a percentage; the total of the invoice is right. chargedPerUnit is what was charged for a unit before VAT and before a discount on the whole invoice; readsWrong true: the line says lineSaysPerUnit instead, and a credit note for a part is refused; null: which line is wrong cannot be told; alsoInTaxReports: its sums at each VAT rate or line of business are wrong too. Cancelled documents are left out. No document is changed.',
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
    for (const its of await leftoverInvoices(fyo)) {
      const { schemaName, name, invoice } = its;
      for (const [at, item] of invoice.items!.entries()) {
        const amount = item.itemDiscountAmount;
        const line = its.lines.find((l) => l.at === at);
        const unclear =
          its.unclear && !!item.setItemDiscountAmount && !amount?.isZero();
        if (!amount || (!line && !unclear)) continue;
        candidates.push({
          schemaName,
          name,
          status: 'posted',
          returnAgainst: null,
          line: at + 1,
          item: String(item.item ?? ''),
          quantity: Number(item.quantity ?? 0),
          discountAmount: moneyToString(amount),
          category: 'LEFTOVER_AMOUNT',
          chargedPerUnit: line ? moneyToString(line.charged) : null,
          lineSaysPerUnit: line ? moneyToString(line.says) : null,
          readsWrong: line ? line.readsWrong : null,
          alsoInTaxReports: its.inTaxReports,
        });
      }
    }
    return {
      candidates,
      note:
        'AFTER_TAX_AMOUNT: a discount after tax given as an amount, posted for each unit (postedLineDiscount). Until this release the line showed it taken once; the ledger, totals and tax were always per unit. If your accountant says the amount was meant once for the whole line, review these documents with them. SURCHARGE_LINE: a discount below zero raised the price; no credit note can return it. Cancel the invoice if nothing has been filed on it; otherwise make an adjusting entry with your accountant. ' +
        LEFTOVER.en,
      noteVi:
        'AFTER_TAX_AMOUNT: chiết khấu sau thuế nhập bằng số tiền, được ghi sổ cho từng đơn vị (postedLineDiscount). Trước bản phát hành này, dòng hàng hiển thị như thể chỉ trừ một lần; sổ cái, tổng tiền và thuế luôn tính theo từng đơn vị. Nếu kế toán cho rằng số tiền này chỉ trừ một lần cho cả dòng, hãy cùng kế toán rà soát các chứng từ này. SURCHARGE_LINE: chiết khấu nhỏ hơn 0 đã làm tăng giá; không hóa đơn điều chỉnh giảm nào trả lại được khoản này. Hãy hủy hóa đơn nếu chưa kê khai gì trên đó; nếu đã kê khai, hãy lập bút toán điều chỉnh cùng kế toán. ' +
        LEFTOVER.vi,
    };
  },
};
