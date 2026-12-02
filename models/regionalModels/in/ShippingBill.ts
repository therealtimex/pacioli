/**
 * Pacioli (#52, lead core-task r43 A/B, r44): a shipping bill, a record of
 * its own for an export invoice (India). It posts nothing and isn't
 * submittable; the invoice doesn't link back, so a bill that comes after
 * the invoice posted reopens neither the invoice nor what its approval
 * signed.
 *
 * - **One live bill per invoice** (live = it exists): a second is refused,
 *   naming the first (SHIPPING_BILL_EXISTS); correct the first instead.
 * - **Its invoice** is a posted sales invoice marked an export
 *   (`gstExport`): not a draft (a bill comes after the goods leave, and a
 *   draft can still change or go), not cancelled, not a credit or debit
 *   note (SHIPPING_BILL_INVOICE_INVALID, naming the state; lead r45/r46).
 *   A cancelled invoice keeps the bill it had (the returns skip it), and
 *   the invoice isn't deleted before its bill (SHIPPING_BILL_ON_INVOICE).
 * - **The port code** is six letters or digits, stored in capitals
 *   (SHIPPING_BILL_PORT_CODE_INVALID).
 * - **Who entered it** (`enteredBy`, `agentId`): an agent tool marks its
 *   write (`markAgentWrite`); any other save (the UI, a script) is the
 *   Human's. A correction by the other one changes them.
 * - **A delete** (the Human's: no agent tool deletes a bill) leaves an
 *   AuditRecord (ShippingBillDeleted) with the bill as it was, in the same
 *   transaction.
 */
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { uniqueRunStamp } from 'models/auditRun';
import { isPesa } from 'fyo/utils';
import { toCalendarDate } from 'utils/dates';
import { ExportError, exportTypeOf } from './exports';

export const SHIPPING_BILL = 'ShippingBill';
export const SHIPPING_BILL_AUDIT_SOURCE = 'shipping-bill';
const PORT_CODE = /^[A-Z0-9]{6}$/;

export class ShippingBill extends Doc {
  salesInvoice?: string;
  portCode?: string;
  billNumber?: string;
  billDate?: Date;
  enteredBy?: string | null;
  agentId?: string | null;

  /** Set by an agent tool for the save it makes (not a field). */
  _agentWrite?: { agentId: string };

  /** Marks the next save as an agent's (agent-tools set_shipping_bill). */
  markAgentWrite(agentId: string) {
    this._agentWrite = { agentId };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async beforeSync() {
    if (typeof this.portCode === 'string') {
      this.portCode = this.portCode.trim().toUpperCase();
    }
    if (typeof this.billNumber === 'string') {
      this.billNumber = this.billNumber.trim();
    }
    this.enteredBy = this._agentWrite ? 'Agent' : 'Human';
    this.agentId = this._agentWrite?.agentId ?? null;
    this._agentWrite = undefined;
  }

  async validate() {
    await super.validate();
    if (!PORT_CODE.test(String(this.portCode ?? ''))) {
      throw new ExportError(
        'SHIPPING_BILL_PORT_CODE_INVALID',
        `Port code ${JSON.stringify(
          this.portCode ?? ''
        )}: a port code is six letters or digits (the customs port code on the shipping bill, e.g. INNSA1).`
      );
    }

    const invoice = String(this.salesInvoice ?? '');
    const rows = (await this.fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'gstExport', 'returnAgainst', 'submitted', 'cancelled'],
      filters: { name: invoice },
    })) as Record<string, unknown>[];
    const row = rows[0];
    const problem = !row
      ? `${invoice || '(none)'} is not a sales invoice`
      : row.cancelled
      ? `${invoice} is cancelled`
      : !row.submitted
      ? `${invoice} is a draft, not posted (a bill comes after the goods leave: post the invoice first)`
      : row.returnAgainst
      ? `${invoice} is a credit or debit note, not an export invoice`
      : !exportTypeOf(row.gstExport)
      ? `${invoice} is not marked an export (its gstExport is empty)`
      : null;
    if (problem) {
      throw new ExportError(
        'SHIPPING_BILL_INVOICE_INVALID',
        `A shipping bill is for an export sales invoice: ${problem}.`
      );
    }

    const others = (await this.fyo.db.getAllRaw(SHIPPING_BILL, {
      fields: ['name', 'billNumber'],
      filters: { salesInvoice: invoice },
    })) as { name: string; billNumber: string }[];
    const first = others.find((o) => o.name !== this.name);
    if (first) {
      throw new ExportError(
        'SHIPPING_BILL_EXISTS',
        `${invoice} already has shipping bill ${first.name} (No. ${first.billNumber}): one bill per invoice. Correct ${first.name} instead.`
      );
    }
  }

  async delete(): Promise<void> {
    await withDbTransaction(this.fyo, () => super.delete());
  }

  async afterDelete(): Promise<void> {
    await super.afterDelete();
    const run = `${SHIPPING_BILL_AUDIT_SOURCE}@${uniqueRunStamp()}`;
    await this.fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `${run}#${this.name!}`,
        run,
        source: SHIPPING_BILL_AUDIT_SOURCE,
        kind: 'ShippingBillDeleted',
        targetType: SHIPPING_BILL,
        targetName: this.name,
        before: JSON.stringify(this.billValues()),
        after: JSON.stringify(null),
        note: 'Deleted by the Human: no agent tool deletes a shipping bill.',
      })
      .sync();
  }

  /** The bill's own values, for the audit. */
  billValues(): Record<string, unknown> {
    return {
      salesInvoice: this.salesInvoice ?? null,
      portCode: this.portCode ?? null,
      billNumber: this.billNumber ?? null,
      billDate: toCalendarDate(this.billDate ?? null),
      fobValue: isPesa(this.fobValue) ? this.fobValue.store : null,
      customsRate: this.customsRate ?? null,
      enteredBy: this.enteredBy ?? null,
      agentId: this.agentId ?? null,
    };
  }
}
