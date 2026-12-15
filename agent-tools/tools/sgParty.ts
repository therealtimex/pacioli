/**
 * Issue 120 SG9a part 2 (the lead's second addendum, A): a Singapore
 * party's GST registration number after the party was created. It is
 * Party.taxId, which a tax invoice prints as the customer's "GST Reg. No."
 * (Product/UX S3-2) and the F5 reads (SRCA_S_CUSTOMER_NOT_REGISTERED).
 * For a Singapore party, taxId is the GST registration number everywhere it
 * is named: a separate party UEN field is queued (InvoiceNow slice 2).
 *
 * The number is trimmed and uppercased. Its shape is SG5's company check
 * (agent-tools/sgIdentifiers.ts: sgIdentifierStored then
 * sgIdentifierLooksRight, so IRAS's dashed form "M2-1234567-K" passes):
 * one that doesn't look right is saved with a warning, never refused.
 *
 * What a change reaches (sweep 4b, from the code): drafts and documents
 * posted later. Posting keeps the customer's number with a sale (task gstn,
 * invoiceNow.ts legalSnapshotFormula), and a posted sale's tax invoice and
 * InvoiceNow file use that one (print sweep 2; sgInvoiceNow/document.ts).
 * The party's number as it is now is still read for a sale posted with
 * none kept (its tax invoice, not its InvoiceNow file), for a purchase
 * invoice's or a payment's print and a sale's print while the company isn't
 * GST-registered (sweep 5: printModel.ts partyOf), the InvoiceNow check's
 * SUPPLIER_NO_GST_NUMBER, and by the GST F5's
 * SRCA_S_CUSTOMER_NOT_REGISTERED. A sale the owner's confirm page lists
 * (invoiceNowOlderIdentity.ts: no stored identity, dated from 1 November
 * 2025, not cancelled, not a till sale, no prepared InvoiceNow file, in
 * InvoiceNow's scope) can take its number from the owner, confirmed from
 * the original invoice (invoiceNowLegacy.ts); no agent can.
 *
 * Adding a number to a party with none is always allowed; a change or
 * removal of an existing number is refused while the party has posted
 * invoices or notes, as some read it as it is now (the lock, unchanged
 * since SG9a part 2). Task gn1: the owner corrects or removes it instead
 * (agent-tools/partyGstCorrection.ts, /party-gst?party=). Master data: no approval; an AuditRecord
 * (PartyGstChanged, India's kind) with before and after, in the same
 * transaction.
 */
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import { postedInvoicesOf } from 'models/regionalModels/in/gstinLock';
import { isSingaporeCompany } from 'regional/sg';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { sgIdentifierLooksRight, sgIdentifierStored } from '../sgIdentifiers';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const NAME = 'set_party_gst_registration_number';

const input = s.object({
  ...writeFields,
  party: s.string({
    min: 1,
    max: 200,
    description: 'The party: an existing Party, by its exact name.',
  }),
  gstRegistrationNumber: s.nullable(
    s.string({
      max: 30,
      description:
        "The party's GST registration number (Party.taxId; not the UEN), such as M21234567K or the party's UEN when that is its GST number; trimmed and uppercased. null removes it. An empty string is refused.",
    })
  ),
});
type Args = InferShape<typeof input.shape>;

type PartyGstNumber = { taxId: string | null };

/** Two numbers compared as one: uppercased, without spaces or dashes. */
export function sameGstNumber(a: string | null, b: string | null): boolean {
  const plain = (x: string | null) =>
    x === null ? null : x.toUpperCase().replace(/[\s-]/g, '');
  return plain(a) === plain(b);
}

/** The warning for a number that doesn't look like one (saved anyway). */
export const SG_PARTY_GST_NUMBER_SHAPE = 'SG_PARTY_GST_NUMBER_SHAPE';
const SHAPE_TEXT =
  "Saved, but this doesn't look like a GST registration number: it is usually the party's UEN, or a number such as M21234567K. Check it against the party's GST registration.";

export const setPartyGstRegistrationNumber: WriteTool = {
  name: NAME,
  kind: 'write',
  description:
    "Singapore: set a party's GST registration number (Party.taxId; not the UEN), the number a tax invoice prints as the customer's GST Reg. No. (a separate party UEN field is to come). gstRegistrationNumber: the number, trimmed and uppercased, or null to remove it; an empty string is refused (VALIDATION_ERROR). A number that doesn't look like one (SG5's check: 9 or 10 letters and digits ending in a letter, dashes ignored) is saved, with a `warning` (SG_PARTY_GST_NUMBER_SHAPE), never refused. What a change reaches: drafts and documents posted later. Posting keeps the customer's number with a sale, and a posted sale's tax invoice and InvoiceNow file use that one, never the party's later number. The party's number as it is now is still read for a sale posted with none kept (before Pacioli kept it, or for a customer with none then): its tax invoice prints it, its InvoiceNow file doesn't carry it. It is read as it is now for a purchase invoice's or a payment's print, a sale's print while the company isn't GST-registered and the InvoiceNow check (SUPPLIER_NO_GST_NUMBER) too, and by the GST F5 (SRCA_S_CUSTOMER_NOT_REGISTERED). A sale the owner's confirm page lists (posted before Pacioli kept the customer's UEN, so with no stored identity; dated from 1 November 2025; not cancelled, not a till sale, no prepared InvoiceNow file, in InvoiceNow's scope) can take its number from the owner instead: the owner confirms it from the original invoice, with the UEN, on /invoicenow/confirm?party=<party> (an agent can't), and Pacioli then keeps it with that sale for its tax invoice and InvoiceNow file. Adding a number to a party that has none is always allowed, even with posted invoices. Changing or removing an existing, different number is refused (BUSINESS_RULE_VIOLATION, with the count in details.postedInvoices) while the party has posted, not cancelled, sales or purchase invoices or notes, as some read it as it is now (above); if it is wrong, the owner corrects or removes it on /party-gst?party=<party> (task gn1; an agent can't), and a sale already posted keeps the number it was issued with: a credit note against it and a new invoice then carry the right number. With none posted it is allowed. The same number again, letter case, spaces and dashes ignored (m2-1234567-k is M21234567K): changed false and no record, and the stored number stays as it was. Refused outside a Singapore company (BUSINESS_RULE_VIOLATION). Master data: no approval; leaves an AuditRecord (PartyGstChanged) with before and after {taxId}. Returns party, before, after, changed, auditRecord and warning ({code, text}, or null; null when nothing changed).",
  input,
  async run(ctx, args: Args, call) {
    const { fyo } = ctx;
    if (!isSingaporeCompany(fyo)) {
      throw fieldError(
        'party',
        `${NAME} is Singapore's: it sets a party's GST registration number for a company in Singapore. (India's party GSTIN is set_party_gst.)`,
        'BUSINESS_RULE_VIOLATION'
      );
    }
    let after: PartyGstNumber;
    if (args.gstRegistrationNumber === null) {
      after = { taxId: null };
    } else {
      const v = args.gstRegistrationNumber.trim().toUpperCase();
      if (!v) {
        throw fieldError(
          'gstRegistrationNumber',
          'give the number, or null to remove it'
        );
      }
      after = { taxId: v };
    }

    const doc = await loadDoc(fyo, 'Party', args.party, 'party');
    const current = (): PartyGstNumber => {
      const v = doc.get('taxId');
      return { taxId: typeof v === 'string' && v.trim() ? v.trim() : null };
    };
    if (
      call.reference?.schemaName === 'Party' &&
      call.reference.name === args.party
    ) {
      const auditRecord = configAuditName(call.key, args.party);
      if (await fyo.db.exists('AuditRecord', auditRecord)) {
        return {
          result: {
            party: args.party,
            after: current(),
            auditRecord,
            resumed: true,
          },
          reference: call.reference,
        };
      }
    }
    const before = current();
    const shaped = sgIdentifierStored('gstRegistrationNumber', after.taxId);
    const warning =
      shaped !== null && !sgIdentifierLooksRight(shaped)
        ? { code: SG_PARTY_GST_NUMBER_SHAPE, text: SHAPE_TEXT }
        : null;

    // Verifier S4-2: the same number however it is written (case, spaces,
    // dashes) is no change; what is stored stays as it was. Nothing is
    // saved, so no "Saved, but…" warning (delta verifier, note 1).
    if (sameGstNumber(after.taxId, before.taxId)) {
      return {
        result: {
          party: args.party,
          before,
          after: before,
          changed: false,
          auditRecord: null,
          warning: null,
        },
        reference: { schemaName: 'Party', name: args.party },
      };
    }
    if (before.taxId !== null) {
      const n = await postedInvoicesOf(fyo, args.party);
      const count = n.sales + n.purchase;
      if (count > 0) {
        throw fieldError(
          'gstRegistrationNumber',
          `${args.party} has ${count} posted invoice${
            count === 1 ? '' : 's'
          } or note${
            count === 1 ? '' : 's'
          }, so its GST registration number can't be changed or removed here. A sale posted with the number keeps it, but some read the party's number as it is now: a sale posted without one, a purchase invoice's or a payment's print, a sale's print while the company isn't GST-registered, the GST F5 and the InvoiceNow check. If the number is wrong, the owner corrects or removes it on /party-gst?party=${encodeURIComponent(
            args.party
          )} (an agent can't). Sales already posted keep the number they were issued with: a credit note against one and a new invoice then carry the right number.`,
          'BUSINESS_RULE_VIOLATION',
          { postedInvoices: { ...n, count } }
        );
      }
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      await doc.set('taxId', after.taxId);
      try {
        await doc.sync();
      } catch (err) {
        // As set_party_gst (lead r72): only the core's refusal is a field
        // error; anything else is rethrown for toAgentToolError.
        if (!(err instanceof ValidationError)) throw err;
        throw fieldError('gstRegistrationNumber', err.message);
      }
      const record = await recordConfigAudit(fyo, {
        tool: NAME,
        kind: 'PartyGstChanged',
        key: call.key,
        agentId: args.agentId,
        reason: args.reason,
        targetType: 'Party',
        targetName: args.party,
        before,
        after,
      });
      await call.attach('Party', args.party);
      return record;
    });
    return {
      result: {
        party: args.party,
        before,
        after,
        changed: true,
        auditRecord,
        warning,
      },
      reference: { schemaName: 'Party', name: args.party },
    };
  },
};
