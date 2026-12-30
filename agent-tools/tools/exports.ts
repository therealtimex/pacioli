/**
 * Pacioli (#52, lead core-task r43 B / r44): an Indian export's shipping
 * bill, a plain audited write.
 *
 * `set_shipping_bill` sets the bill of one posted export sales invoice: it adds the
 * bill, or corrects the one recorded (one bill per invoice, the core's rule:
 * models/regionalModels/in/ShippingBill.ts). It posts nothing and needs no
 * approval: the bill is not posting content, so no approval goes stale.
 * Each write leaves an AuditRecord (ShippingBillAdded / ShippingBillChanged)
 * with before and after, in the same transaction, and the bill records the
 * agent (`enteredBy` Agent, `agentId`). No tool deletes a bill: only the
 * Human does, and the core audits that (ShippingBillDeleted).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import { ExportError } from 'models/regionalModels/in/exports';
import type { ShippingBill } from 'models/regionalModels/in/ShippingBill';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError, toAgentToolError } from '../errors';
import { SALES_INVOICE, loadRaw } from '../helpers';
import { dateFromISO, dateToISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const SHIPPING_BILL = 'ShippingBill';

const billInput = s.object({
  ...writeFields,
  salesInvoice: s.string({
    max: 200,
    description:
      'The export sales invoice (gstExport WPAY or WOPAY), posted: not a draft (a bill comes after the goods leave), not cancelled, not a credit note; e.g. "SINV-1001".',
  }),
  portCode: s.string({
    max: 20,
    description:
      'The port of export: its six-character code (letters and digits, e.g. INNSA1), stored in capitals.',
  }),
  billNumber: s.string({
    min: 1,
    max: 40,
    description: 'The shipping bill number, as on the bill.',
  }),
  billDate: s.date('The shipping bill date, YYYY-MM-DD.'),
  fobValue: s.optional(
    s.nullable(
      s.money({
        positive: true,
        description:
          'The FOB value on the bill, in the company currency (rupees). Recorded, not used by the returns (they use the invoice value at its rate). Omitted or null: none.',
      })
    )
  ),
  customsRate: s.optional(
    s.nullable(
      s.money({
        bookRate: true,
        positive: true,
        description:
          "The customs-notified exchange rate on the bill (rupees per unit of the invoice's currency). Recorded, not used (the returns use the invoice's own rate). Omitted or null: none.",
      })
    )
  ),
});

interface BillValues {
  salesInvoice: string;
  portCode: string;
  billNumber: string;
  billDate: string;
  fobValue: string | null;
  customsRate: string | null;
  enteredBy: string | null;
  agentId: string | null;
}

function billValues(doc: Doc): BillValues {
  const fob = doc.fobValue as { isZero?: () => boolean; store?: string } | null;
  return {
    salesInvoice: String(doc.salesInvoice ?? ''),
    portCode: String(doc.portCode ?? ''),
    billNumber: String(doc.billNumber ?? ''),
    billDate: dateToISO(doc.billDate as Date) ?? '',
    fobValue:
      fob && typeof fob.isZero === 'function' && !fob.isZero()
        ? String(fob.store)
        : null,
    customsRate: doc.customsRate ? String(doc.customsRate) : null,
    enteredBy: (doc.enteredBy as string) || null,
    agentId: (doc.agentId as string) || null,
  };
}

async function billOf(fyo: Fyo, invoice: string): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(SHIPPING_BILL, {
    fields: ['name'],
    filters: { salesInvoice: invoice },
  })) as { name: string }[];
  return row?.name ?? null;
}

export const setShippingBill: WriteTool = {
  name: 'set_shipping_bill',
  kind: 'write',
  description:
    "India (#52): record or correct the shipping bill of an export sales invoice (gstExport WPAY or WOPAY): portCode (six letters or digits), billNumber, billDate, and optionally fobValue (in the company currency) and customsRate (recorded, not used: the returns use the invoice's value at its own rate). One bill per invoice: with none recorded this adds it (ShippingBillAdded), else it replaces the recorded bill's values (ShippingBillChanged; an omitted fobValue or customsRate is cleared). GSTR-1 table 6A (get_gstr1 exp) shows it; without one, a goods export is SHIPPING_BILL_MISSING in get_gst_register's issues. The invoice is posted first: the bill is not part of what it posts, so nothing goes stale and no approval is needed. Refused (BUSINESS_RULE_VIOLATION, details.coreCode) for an invoice that is a draft, not an export, a credit note or cancelled (SHIPPING_BILL_INVOICE_INVALID, naming which) and a bad port code (SHIPPING_BILL_PORT_CODE_INVALID). No tool deletes a bill. Returns the bill, before (null when added), after, changed and the auditRecord.",
  input: billInput,
  async run(ctx, input: InferShape<typeof billInput.shape>, call) {
    const { fyo } = ctx;
    if (!fyo.schemaMap[SHIPPING_BILL]) {
      throw fieldError(
        'salesInvoice',
        'shipping bills are for a company in India',
        'BUSINESS_RULE_VIOLATION'
      );
    }
    if (!(await loadRaw(fyo, SALES_INVOICE, input.salesInvoice))) {
      throw fieldError(
        'salesInvoice',
        `Sales invoice "${input.salesInvoice}" does not exist`,
        'NOT_FOUND'
      );
    }

    // A repeated call (same key, same input) returns what it wrote.
    if (call.reference?.schemaName === SHIPPING_BILL) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      if (await fyo.db.exists('AuditRecord', auditRecord)) {
        const doc = await fyo.doc.getDoc(SHIPPING_BILL, call.reference.name, {
          skipDocumentCache: true,
        });
        return {
          result: {
            bill: { name: doc.name, ...billValues(doc) },
            auditRecord,
            resumed: true,
          },
          reference: call.reference,
        };
      }
    }

    const existing = await billOf(fyo, input.salesInvoice);
    const doc = (
      existing
        ? // The stored bill, never fyo's cached instance: one changed and
          // not saved elsewhere would be taken as `before` (lead r51).
          await fyo.doc.getDoc(SHIPPING_BILL, existing, {
            skipDocumentCache: true,
          })
        : fyo.doc.getNewDoc(SHIPPING_BILL, { salesInvoice: input.salesInvoice })
    ) as ShippingBill;
    const before = existing ? billValues(doc) : null;

    await doc.set('portCode', input.portCode);
    await doc.set('billNumber', input.billNumber);
    await doc.set('billDate', dateFromISO(input.billDate));
    await doc.set('fobValue', fyo.pesa(input.fobValue ?? 0));
    await doc.set(
      'customsRate',
      input.customsRate ? Number(input.customsRate) : 0
    );

    // What would change, as the bill normalises it (capitals, trimmed).
    const wanted = {
      portCode: input.portCode.trim().toUpperCase(),
      billNumber: input.billNumber.trim(),
      billDate: input.billDate,
      fobValue: input.fobValue ? fyo.pesa(input.fobValue).store : null,
      customsRate: input.customsRate ? String(Number(input.customsRate)) : null,
    };
    if (
      before &&
      before.portCode === wanted.portCode &&
      before.billNumber === wanted.billNumber &&
      before.billDate === wanted.billDate &&
      (before.fobValue ? fyo.pesa(before.fobValue).store : null) ===
        wanted.fobValue &&
      before.customsRate === wanted.customsRate
    ) {
      return {
        result: {
          bill: { name: doc.name, ...before },
          before,
          after: before,
          changed: false,
          auditRecord: null,
        },
        reference: { schemaName: SHIPPING_BILL, name: doc.name as string },
      };
    }

    const { name, auditRecord } = await withDbTransaction(fyo, async () => {
      doc.markAgentWrite(input.agentId);
      try {
        await doc.sync();
      } catch (err) {
        // The core's refusals keep their code (details.coreCode); anything
        // else (a database error) goes to toAgentToolError as it is.
        if (err instanceof ExportError) throw toAgentToolError(err);
        if (err instanceof ValidationError)
          throw fieldError('salesInvoice', err.message, 'VALIDATION_ERROR', {
            coreError: err.name,
          });
        throw err;
      }
      const billName = doc.name as string;
      const record = await recordConfigAudit(fyo, {
        tool: 'set_shipping_bill',
        kind: existing ? 'ShippingBillChanged' : 'ShippingBillAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: SHIPPING_BILL,
        targetName: billName,
        before,
        after: billValues(doc),
      });
      await call.attach(SHIPPING_BILL, billName);
      return { name: billName, auditRecord: record };
    });

    const saved = await fyo.doc.getDoc(SHIPPING_BILL, name, {
      skipDocumentCache: true,
    });
    return {
      result: {
        bill: { name, ...billValues(saved) },
        before,
        after: billValues(saved),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: SHIPPING_BILL, name },
    };
  },
};
