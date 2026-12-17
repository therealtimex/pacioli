/** #133: read-only review candidates; never repairs posted notes. */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { overpaidBy } from 'models/baseModels/Invoice/returnLimit';
import {
  isVietnamCompany,
  taxRowKey,
} from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { moneyToString } from './money';
import { s } from './spec';
import type { ReadTool } from './types';

export const getReturnTaxAuditTool: ReadTool = {
  name: 'get_return_tax_audit',
  kind: 'read',
  description:
    'Read-only review of submitted, uncancelled credit/debit notes against their source invoice. Returns document identifiers and mismatch categories. GAVE_BACK_TOO_MUCH (issue 192): the note gave back more than was paid for its goods; `gaveBack`, `paid` and `tooMuch` say how much. Changed terms can be intentional; review candidates with the accountant. No posted document is changed.',
  input: s.object({}),
  async run({ fyo }) {
    const candidates: {
      schemaName: string;
      name: string;
      returnAgainst: string;
      categories: string[];
      gaveBack?: string;
      paid?: string;
      tooMuch?: string;
    }[] = [];
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
      const notes = (await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string }[];
      for (const { name } of notes) {
        const note = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
        if (!note.returnAgainst) continue;
        const categories = await note.getReturnTermsDifferences();
        const over = await overpaidBy(note);
        if (over) categories.push('GAVE_BACK_TOO_MUCH');
        if (!categories.length) continue;
        const own = await note.computeTaxSummary();
        const totals = (
          rows: { account?: string; rate?: number; amount?: Money }[]
        ) => {
          const map = new Map<string, Money>();
          for (const row of rows) {
            const key = taxRowKey(
              isVietnamCompany(fyo),
              row.account ?? '',
              row.rate ?? 0
            );
            map.set(
              key,
              (map.get(key) ?? fyo.pesa(0)).add(row.amount ?? fyo.pesa(0))
            );
          }
          return map;
        };
        const stored = totals(note.taxes ?? []);
        const computed = totals(own.rows);
        if (
          [...new Set([...stored.keys(), ...computed.keys()])].some(
            (key) =>
              !(stored.get(key) ?? fyo.pesa(0)).eq(
                computed.get(key) ?? fyo.pesa(0)
              )
          )
        )
          categories.push('STORED_TAX_DIFFERS');
        // Discount changes can have been overwritten by the historical bug.
        // Only detectable surviving differences can be listed.
        candidates.push({
          schemaName,
          name,
          returnAgainst: note.returnAgainst,
          categories,
          ...(over
            ? {
                gaveBack: moneyToString(over.gives),
                paid: moneyToString(over.paid),
                tooMuch: moneyToString(over.gives.sub(over.paid)),
              }
            : {}),
        });
      }
    }
    return {
      candidates,
      note: "Review these notes' tax and discounts against their original invoices. Changed terms may be intentional. Posted documents have not been changed.",
      noteVi:
        'Cần kiểm tra thuế và chiết khấu trên các giấy báo này so với hóa đơn gốc. Các thay đổi có thể là có chủ ý. Chứng từ đã ghi sổ không bị thay đổi.',
    };
  },
};
