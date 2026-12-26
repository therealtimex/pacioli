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
 * - LEFTOVER_PERCENT (issue 388): the same with a percentage beside the tick
 *   for an amount. Named only where a return took it off.
 *
 * Synthetic examples only in tests (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  leftoverInvoices,
  percentLines,
  shortReturns,
  ShortReturns,
} from './leftoverDiscounts';
import { moneyToString } from './money';
import { s } from './spec';
import type { ReadTool } from './types';

type Category =
  | 'AFTER_TAX_AMOUNT'
  | 'SURCHARGE_LINE'
  | 'LEFTOVER_AMOUNT'
  | 'LEFTOVER_PERCENT';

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
  /** LEFTOVER_PERCENT: the percentage that was never taken off. */
  percent?: number;
  /** LEFTOVER_…: the returns that took it off all the same. */
  returns?: { name: string; quantity: number; gaveBackPerUnit: string }[];
  /** What they gave back too little in all, counted as chargedPerUnit is. */
  short?: string;
}

const shortOf = (its: ShortReturns, invoice: Invoice) =>
  its.returns.length
    ? {
        returns: its.returns.map(({ name, quantity, gaveBack }) => ({
          name,
          quantity,
          gaveBackPerUnit: moneyToString(gaveBack),
        })),
        short: moneyToString(invoice.roundToMinorUnit(its.short)),
      }
    : {};

/** The words of finance-architect (issue 388). */
const LEFTOVER = {
  en: "LEFTOVER_AMOUNT: a discount amount that was typed on the line in Frappe Books and then taken off, or replaced by a percentage, is still stored there. The invoice's total is right. chargedPerUnit is what was charged for a unit, before VAT and before a discount on the whole invoice; a credit note should give that back. readsWrong false: a credit note gives that back. If no part was returned with v0.4.65 or older while price rules were on, nothing has to be done. Otherwise compare each such return with chargedPerUnit, both before VAT and before a discount on the whole invoice: returns names only those that gave back too little, and one can also have given back too much. Ask your accountant about that one too. readsWrong true: the line says lineSaysPerUnit instead, and a credit note for a part is refused; ask your accountant how to record it. If one was posted before, compare it with chargedPerUnit: returns names only those that gave back too little. readsWrong null: the discounts don't fit the invoice's total, and which line is wrong can't be told, so chargedPerUnit is null too, and its returns aren't checked. A credit note for a part is refused; ask your accountant what was charged. Where returns is there, the returns it names took the stored amount off all the same, so they gave back too little: short is the difference in all, counted as chargedPerUnit is. Any VAT comes on top, and a discount on the whole invoice comes off. A later return doesn't make up for it, not even the last one. On a sale the customer may still be owed this money; on a bill the supplier may still owe it to you. Ask your accountant how to record it, and its VAT, before you cancel anything. If that is done already, there is nothing left to do: the line stays on this list all the same. alsoInTaxReports true: the sums at each VAT rate or line of business are wrong too, and for a household the tax. Show your accountant before you file, or if you have filed already. Nothing has been changed.",
  vi: 'LEFTOVER_AMOUNT: số tiền chiết khấu đã nhập trên dòng trong Frappe Books, sau đó được bỏ hoặc thay bằng tỷ lệ phần trăm, vẫn còn lưu trên dòng. Tổng tiền của hóa đơn vẫn đúng. chargedPerUnit là số đã tính cho mỗi đơn vị, trước thuế GTGT và trước chiết khấu trên cả hóa đơn; phiếu trả hàng cần trả lại số đó. readsWrong false: phiếu trả hàng trả lại đúng số đó. Nếu chưa trả lại phần nào bằng v0.4.65 hoặc phiên bản cũ hơn trong lúc quy tắc giá đang bật thì không cần làm gì. Nếu có, hãy so từng phiếu đó với chargedPerUnit, cả hai đều trước thuế GTGT và trước chiết khấu trên cả hóa đơn: returns chỉ nêu các phiếu trả lại thiếu, và cũng có thể có phiếu đã trả lại thừa. Hãy hỏi kế toán cả về phiếu đó. readsWrong true: dòng hóa đơn lại ghi lineSaysPerUnit, và phiếu trả một phần bị từ chối; hãy hỏi kế toán cách ghi nhận. Nếu trước đây đã ghi sổ một phiếu, hãy so phiếu đó với chargedPerUnit: returns chỉ nêu các phiếu trả lại thiếu. readsWrong null: chiết khấu trên các dòng không khớp với tổng tiền của hóa đơn và không xác định được dòng nào sai, nên chargedPerUnit cũng là null và các phiếu trả hàng của hóa đơn không được kiểm tra. Phiếu trả một phần bị từ chối; hãy hỏi kế toán xem đã tính bao nhiêu. Nếu có returns, các phiếu trả hàng nêu ở đó vẫn trừ số tiền còn lưu nên trả lại thiếu: short là tổng số còn thiếu, tính như chargedPerUnit. Thuế GTGT (nếu có) được cộng thêm, chiết khấu trên cả hóa đơn được trừ ra. Phiếu trả hàng sau không bù phần thiếu này, kể cả phiếu cuối cùng. Với hóa đơn bán, có thể bạn còn phải trả khách số tiền này; với hóa đơn mua, có thể nhà cung cấp còn phải trả bạn. Hãy hỏi kế toán cách ghi nhận số tiền này và thuế GTGT của nó trước khi hủy bất kỳ chứng từ nào. Nếu đã xử lý rồi thì không cần làm gì thêm: dòng này vẫn nằm trong danh sách. alsoInTaxReports true: số tiền theo từng thuế suất hoặc ngành nghề cũng sai, và với hộ kinh doanh thì cả số thuế. Hãy cho kế toán xem trước khi nộp tờ khai, và cả khi đã nộp rồi. Không chứng từ nào bị thay đổi.',
};

/** Finance-architect's too. */
const PERCENT = {
  en: " LEFTOVER_PERCENT: a percentage from Frappe Books is still stored on the line, but it was never taken off. The invoice is right: chargedPerUnit is what was charged for a unit, before VAT and before a discount on the whole invoice. The returns named in returns took the percentage off, so they gave back too little: short is the difference in all, counted as chargedPerUnit is. Any VAT comes on top, and a discount on the whole invoice comes off. A later return doesn't make up for it, not even the last one. On a sale the customer may still be owed this money; on a bill the supplier may still owe it to you. Ask your accountant how to record it, and its VAT, before you cancel anything. If that is done already, there is nothing left to do: the line stays on this list all the same. Returns made with v0.4.66 or later give back what was charged. Nothing has been changed.",
  vi: ' LEFTOVER_PERCENT: trên dòng vẫn còn lưu một tỷ lệ phần trăm từ Frappe Books, nhưng tỷ lệ này chưa từng được trừ. Hóa đơn vẫn đúng: chargedPerUnit là số đã tính cho mỗi đơn vị, trước thuế GTGT và trước chiết khấu trên cả hóa đơn. Các phiếu trả hàng nêu trong returns đã trừ tỷ lệ đó nên trả lại thiếu: short là tổng số còn thiếu, tính như chargedPerUnit. Thuế GTGT (nếu có) được cộng thêm, chiết khấu trên cả hóa đơn được trừ ra. Phiếu trả hàng sau không bù phần thiếu này, kể cả phiếu cuối cùng. Với hóa đơn bán, có thể bạn còn phải trả khách số tiền này; với hóa đơn mua, có thể nhà cung cấp còn phải trả bạn. Hãy hỏi kế toán cách ghi nhận số tiền này và thuế GTGT của nó trước khi hủy bất kỳ chứng từ nào. Nếu đã xử lý rồi thì không cần làm gì thêm: dòng này vẫn nằm trong danh sách. Phiếu trả hàng lập bằng v0.4.66 trở lên trả lại đúng số đã tính. Không chứng từ nào bị thay đổi.',
};

export const getLineDiscountAuditTool: ReadTool = {
  name: 'get_line_discount_audit',
  kind: 'read',
  description:
    'Read-only review of invoice and note lines whose discount is given as an amount (off each unit). Lists (1) AFTER_TAX_AMOUNT: discount after tax with an amount, where per unit and once per line differ (a quantity other than 1, or a note). Pacioli posts it per unit; review these with the accountant if the amount was meant once per line. (2) SURCHARGE_LINE: a posted invoice line with a discount amount below zero, which no credit note can return (cancel the invoice if nothing was filed on it; otherwise an adjusting entry with the accountant). (3) LEFTOVER_AMOUNT: a posted invoice line that still has an amount from Frappe Books, taken off again there or replaced by a percentage; the total of the invoice is right. chargedPerUnit is what was charged for a unit before VAT and before a discount on the whole invoice; readsWrong true: the line says lineSaysPerUnit instead, and a credit note for a part is refused; null: which line is wrong cannot be told; alsoInTaxReports: its sums at each VAT rate or line of business are wrong too. (4) LEFTOVER_PERCENT: the same with a percentage that was never taken off; named only where a return took it off. In (3) and (4), returns names the returns that gave back too little (gaveBackPerUnit) and short says how much in all, before VAT and before a discount on the whole invoice. Cancelled documents are left out. No document is changed.',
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
          ...(line
            ? shortOf(await shortReturns(invoice, at, line.charged), invoice)
            : {}),
        });
      }
    }
    for (const its of await percentLines(fyo)) {
      const { schemaName, name, at, charged, invoice } = its;
      const item = invoice.items![at];
      candidates.push({
        schemaName,
        name,
        status: 'posted',
        returnAgainst: null,
        line: at + 1,
        item: String(item.item ?? ''),
        quantity: Number(item.quantity ?? 0),
        discountAmount: moneyToString(fyo.pesa(0)),
        category: 'LEFTOVER_PERCENT',
        percent: item.itemDiscountPercent,
        chargedPerUnit: moneyToString(charged),
        ...shortOf(its, invoice),
      });
    }
    return {
      candidates,
      note:
        'AFTER_TAX_AMOUNT: a discount after tax given as an amount, posted for each unit (postedLineDiscount). Until this release the line showed it taken once; the ledger, totals and tax were always per unit. If your accountant says the amount was meant once for the whole line, review these documents with them. SURCHARGE_LINE: a discount below zero raised the price; no credit note can return it. Cancel the invoice if nothing has been filed on it; otherwise make an adjusting entry with your accountant. ' +
        LEFTOVER.en +
        PERCENT.en,
      noteVi:
        'AFTER_TAX_AMOUNT: chiết khấu sau thuế nhập bằng số tiền, được ghi sổ cho từng đơn vị (postedLineDiscount). Trước bản phát hành này, dòng hàng hiển thị như thể chỉ trừ một lần; sổ cái, tổng tiền và thuế luôn tính theo từng đơn vị. Nếu kế toán cho rằng số tiền này chỉ trừ một lần cho cả dòng, hãy cùng kế toán rà soát các chứng từ này. SURCHARGE_LINE: chiết khấu nhỏ hơn 0 đã làm tăng giá; không hóa đơn điều chỉnh giảm nào trả lại được khoản này. Hãy hủy hóa đơn nếu chưa kê khai gì trên đó; nếu đã kê khai, hãy lập bút toán điều chỉnh cùng kế toán. ' +
        LEFTOVER.vi +
        PERCENT.vi,
    };
  },
};
