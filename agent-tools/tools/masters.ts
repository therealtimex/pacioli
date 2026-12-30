/**
 * Master-data and settings write tools needed by the scenario driver.
 * Same guarantees as every write tool: idempotency key, agentId, reason.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  AgentToolError,
  FieldIssue,
  fieldError,
  toAgentToolError,
  validationError,
} from '../errors';
import { ValidationError } from 'fyo/utils/errors';
import { conflict, loadDoc, loadRaw } from '../helpers';
import {
  readsAsWeightBarcode,
  tillWeightBarcode,
  weightBarcodeWords,
} from '../till/weightBarcode';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { disabledAccountMessage, resolveAccountRef } from '../imports/accounts';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { draftsWithoutTax } from '../itemTaxNow';
import { nameTakenMessage, partyNameTakenBy } from '../partyNames';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { vatCutOnItem } from '../vatCutOffer';
import { checkPartyAccount, companyPartyAccounts } from './tillSettings';
import { withDbTransaction } from 'models/dbTransaction';
import { barcodeSpellings } from 'utils/barcode';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { gstinProblem } from 'models/regionalModels/in/gstin';
import { postedInvoicesOf } from 'models/regionalModels/in/gstinLock';
import { payee1099Of } from './us1099';
import {
  checkTaxCode,
  countryCodeOf,
  PERSONAL_TAX_CODE_TYPES,
  TAX_CODE_REASON,
  taxCodeField,
} from '../companyProfile';
import { storedOrganizationType } from 'models/organizationType';

const partyInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'Unique party name.' }),
  role: s.enum(
    ['Customer', 'Supplier', 'Both'] as const,
    'Required; no default.'
  ),
  email: s.optional(s.string({ max: 200 })),
  phone: s.optional(s.string({ max: 100 })),
  taxId: s.optional(s.string({ max: 100 })),
  gstin: s.optional(
    s.string({
      max: 15,
      description:
        "India (#24): the party's GSTIN, checked (state code, PAN, check character). Makes it a registered party (gstType Registered Regular): its sales are B2B in GSTR-1.",
    })
  ),
  gstType: s.optional(
    s.enum(
      ['Unregistered', 'Registered Regular', 'Consumer'] as const,
      'India (#24): the GST registration. Default Unregistered, or Registered Regular with a gstin (which it then needs).'
    )
  ),
  currency: s.optional(
    s.string({
      min: 3,
      max: 3,
      description:
        "The party's currency (ISO code, e.g. USD). Its invoices are in it; another than the company currency makes them foreign-currency invoices, which need exchangeRate. Default: the company currency.",
    })
  ),
  paymentTermDays: s.optional(
    s.int({
      min: 0,
      max: 3650,
      description:
        "#45: its payment terms in days: its invoices fall due on their date plus these. 0 or omitted: the company's default for the side (update_accounting_settings). Changing terms changes no existing draft.",
    })
  ),
  defaultAccount: s.optional(
    s.string({
      max: 200,
      description:
        "#21: its receivable (customer) or payable (supplier) account, a leaf of that type in the company's currency or its own. Default: the company's own for the role (its one enabled Receivable or Payable account; a party in another currency gets none, so name one here); when it has several, name one here (refused otherwise, listing them); change it later with update_party_account.",
    })
  ),
});

function serializeParty(doc: Doc) {
  return {
    schemaName: 'Party',
    name: doc.name as string,
    role: doc.role as string,
    defaultAccount: (doc.defaultAccount as string) || null,
    currency: (doc.currency as string) || null,
    email: (doc.email as string) || null,
    phone: (doc.phone as string) || null,
    taxId: (doc.taxId as string) || null,
    // #45: 0 (stored for empty) is none.
    paymentTermDays: Number(doc.paymentTermDays ?? 0) || null,
    ...(hasField(doc.fyo, 'Party', 'gstin')
      ? {
          gstType: (doc.gstType as string) || null,
          gstin: (doc.gstin as string) || null,
        }
      : {}),
    // #31 (US): the 1099 fields, the TIN as its last four only.
    ...(hasField(doc.fyo, 'Party', 'is1099Payee') ? payee1099Of(doc) : {}),
  };
}

/** Whether this company's schema has the field (India's regional fields). */
function hasField(fyo: Fyo, schemaName: string, fieldname: string): boolean {
  return Boolean(
    fyo.schemaMap[schemaName]?.fields.some((f) => f.fieldname === fieldname)
  );
}

/** India (#24): the GST registration a new party is given, checked. */
function partyGst(
  fyo: Fyo,
  input: { gstin?: string; gstType?: string }
): { gstin?: string; gstType?: string } {
  if (input.gstin === undefined && input.gstType === undefined) return {};
  if (!hasField(fyo, 'Party', 'gstin')) {
    throw fieldError(
      input.gstin !== undefined ? 'gstin' : 'gstType',
      'GST registration is for a company in India'
    );
  }
  if (input.gstin === undefined) {
    if (input.gstType === 'Registered Regular') {
      throw fieldError('gstin', 'a Registered Regular party needs its GSTIN');
    }
    return { gstType: input.gstType };
  }
  const problem = gstinProblem(input.gstin);
  if (problem) throw fieldError('gstin', problem);
  if (input.gstType && input.gstType !== 'Registered Regular') {
    throw fieldError(
      'gstType',
      `a party with a GSTIN is Registered Regular, not ${input.gstType}`
    );
  }
  return {
    gstin: input.gstin.trim().toUpperCase(),
    gstType: 'Registered Regular',
  };
}

export const createParty: WriteTool = {
  name: 'create_party',
  kind: 'write',
  description:
    'Create a customer or supplier (Party). Refuses if a party with that name already exists (CONFLICT, with the existing record). India: gstin (checked: state code, PAN, check character; makes the party Registered Regular, so its sales are B2B in GSTR-1) or gstType (Unregistered, Consumer).',
  input: partyInput,
  async run(ctx, input: InferShape<typeof partyInput.shape>, call) {
    const { fyo } = ctx;
    const existing = await loadRaw(fyo, 'Party', input.name);
    if (existing) {
      const doc = await loadDoc(fyo, 'Party', input.name, 'name');
      if (
        call.reference?.schemaName === 'Party' &&
        call.reference.name === input.name
      ) {
        return { result: serializeParty(doc), reference: call.reference };
      }

      throw conflict(`Party "${input.name}" already exists`, {
        field: 'name',
        existing: serializeParty(doc),
      });
    }

    // #13: no name that equals a party's or an open lead's ignoring letter
    // case, spaces and compatibility forms (agent-tools/partyNames.ts).
    const holder = await partyNameTakenBy(fyo, input.name);
    if (holder) {
      throw conflict(nameTakenMessage(input.name, holder), {
        field: 'name',
        existing:
          holder.schemaName === 'Party'
            ? serializeParty(await loadDoc(fyo, 'Party', holder.name, 'name'))
            : holder,
      });
    }

    const gst = partyGst(fyo, input);
    const doc = fyo.doc.getNewDoc('Party', {}, false);
    await doc.set('name', input.name);
    await doc.set('role', input.role);
    if (input.email) await doc.set('email', input.email);
    if (input.phone) await doc.set('phone', input.phone);
    if (input.taxId) await doc.set('taxId', input.taxId);
    if (input.paymentTermDays)
      await doc.set('paymentTermDays', input.paymentTermDays);
    if (gst.gstType) await doc.set('gstType', gst.gstType);
    if (gst.gstin) await doc.set('gstin', gst.gstin);
    if (input.currency) {
      const currency = input.currency.toUpperCase();
      if (!(await fyo.db.exists('Currency', currency))) {
        throw fieldError('currency', `currency ${currency} does not exist`);
      }
      await doc.set('currency', currency);
    }
    // #21 (lead r46): a party always has an account its invoices post to:
    // the one given, else the core's default for the role, else the
    // company's one Receivable / Payable account (a TT133 chart has no
    // "Debtors"). A Both party gets one only when given.
    if (input.defaultAccount) {
      await doc.set(
        'defaultAccount',
        await checkPartyAccount(
          fyo,
          {
            role: input.role,
            currency: (doc.currency as string) || null,
            name: input.name,
          },
          input.defaultAccount,
          'defaultAccount'
        )
      );
    } else if (
      !doc.defaultAccount &&
      input.role !== 'Both' &&
      (!doc.currency || doc.currency === companyCurrency(fyo))
    ) {
      const type = input.role === 'Customer' ? 'Receivable' : 'Payable';
      const own = await companyPartyAccounts(fyo, type);
      if (own.length === 1) await doc.set('defaultAccount', own[0]);
      // verifier-2 r64 note 2, lead r55: a party always has an account; with
      // several of the type, which one is the caller's to say.
      else if (own.length > 1)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `defaultAccount: the company has ${
            own.length
          } ${type.toLowerCase()} accounts (${own.join(
            ', '
          )}); name the party's with defaultAccount`,
          { field: 'defaultAccount', accounts: own }
        );
    }
    await doc.sync();
    await call.attach('Party', doc.name as string);

    const saved = await loadDoc(fyo, 'Party', doc.name as string, 'name');
    return {
      result: serializeParty(saved),
      reference: { schemaName: 'Party', name: saved.name as string },
    };
  },
};

/* ------------------------------------------------------------------ */
/* update_party_payment_terms (#45)                                     */
/* ------------------------------------------------------------------ */

const partyTermsInput = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description: 'The party (customer or supplier).',
  }),
  paymentTermDays: s.nullable(
    s.int({ min: 0, max: 3650 }),
    "Its payment terms in whole days (0-3650): its invoices fall due on their date plus these. 0 or null: none of its own, so the company's default for the side applies (update_accounting_settings)."
  ),
});

export const updatePartyPaymentTerms: WriteTool = {
  name: 'update_party_payment_terms',
  kind: 'write',
  description:
    "#45: set a party's payment terms (Party.paymentTermDays, whole days 0-3650; 0 or null clears them, so the company's default applies). New drafts, and a draft whose date or party changes, take them; existing drafts and posted invoices keep their due date. Audited (SettingChanged).",
  input: partyTermsInput,
  async run(ctx, input: InferShape<typeof partyTermsInput.shape>, call) {
    const { fyo } = ctx;
    if (!(await fyo.db.exists('Party', input.party)))
      throw new AgentToolError(
        'NOT_FOUND',
        `Party "${input.party}" does not exist`,
        { field: 'party' }
      );
    const party = (await fyo.db.get('Party', input.party)) as Record<
      string,
      unknown
    >;
    const before = {
      paymentTermDays: Number(party.paymentTermDays ?? 0) || null,
    };
    const after = { paymentTermDays: input.paymentTermDays || null };
    if (before.paymentTermDays === after.paymentTermDays)
      return {
        result: {
          party: input.party,
          paymentTermDays: after.paymentTermDays,
          changed: false,
        },
        reference: { schemaName: 'Party', name: input.party },
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc('Party', input.party, {
        skipDocumentCache: true,
      });
      await doc.setAndSync({ paymentTermDays: after.paymentTermDays ?? 0 });
      await call.attach('Party', input.party);
      return recordConfigAudit(fyo, {
        tool: 'update_party_payment_terms',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Party',
        targetName: input.party,
        before,
        after,
      });
    });
    return {
      result: {
        party: input.party,
        paymentTermDays: after.paymentTermDays,
        before: before.paymentTermDays,
        changed: true,
        auditRecord,
      },
      reference: { schemaName: 'Party', name: input.party },
    };
  },
};

const partyGstInput = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: 'The party, by name.' }),
  gstin: s.optional(
    s.nullable(
      s.string({
        max: 15,
        description:
          'The GSTIN, checked (state code, PAN, check character); makes the party Registered Regular. null: no GSTIN (then gstType Unregistered, the default, or Consumer).',
      })
    )
  ),
  gstType: s.optional(
    s.enum(
      ['Unregistered', 'Registered Regular', 'Consumer'] as const,
      'Unregistered or Consumer (no GSTIN), or Registered Regular (with one).'
    )
  ),
});

type PartyGst = { gstin: string | null; gstType: string | null };

/**
 * The posted (submitted, not cancelled) sales and purchase invoices, credit
 * and debit notes of a party.
 */
/**
 * India (#24, lead r11): a party's GST registration after it was created.
 * The GST register (and GSTR-1's B2B / B2C split) reads a party's GSTIN as
 * it is when the return is run: invoices do not store it. So a change of
 * GSTIN is refused while the party has posted invoices, which would move
 * between B2B and B2C in a past return; a change between Unregistered and
 * Consumer (no GSTIN either way) moves nothing and is allowed. The core
 * refuses the same (India Party.validate, GSTIN_LOCKED, lead r14) on every
 * path; this answers first, with the field and the count. Master
 * data: no approval; an AuditRecord (PartyGstChanged) with before and
 * after, in the same transaction.
 */
export const setPartyGst: WriteTool = {
  name: 'set_party_gst',
  kind: 'write',
  description:
    "India (#24): set an existing party's GST registration: gstin (checked: state code, PAN, check character; makes it Registered Regular) or null (no GSTIN), and gstType (Unregistered, Consumer; Registered Regular only with a GSTIN). Give at least one. A change of GSTIN, adding, changing or removing one, is refused (BUSINESS_RULE_VIOLATION, with the count) while the party has posted invoices or notes: the GST register and GSTR-1 read the party's GSTIN as it is now, not as it was on the invoice, so the change would move them between B2B and B2C in a past return. Unregistered to Consumer and back is allowed. Master data: no approval; leaves an AuditRecord (PartyGstChanged) with before and after. Returns the party, before, after, changed and the auditRecord.",
  input: partyGstInput,
  async run(ctx, input: InferShape<typeof partyGstInput.shape>, call) {
    const { fyo } = ctx;
    if (!hasField(fyo, 'Party', 'gstin')) {
      throw fieldError(
        input.gstin !== undefined ? 'gstin' : 'gstType',
        'GST registration is for a company in India',
        'BUSINESS_RULE_VIOLATION'
      );
    }
    const doc = await loadDoc(fyo, 'Party', input.party, 'party');
    const current = (d: Doc): PartyGst => ({
      gstin: (d.gstin as string) || null,
      gstType: (d.gstType as string) || null,
    });
    const before = current(doc);
    if (
      call.reference?.schemaName === 'Party' &&
      call.reference.name === input.party
    ) {
      const auditRecord = configAuditName(call.key, input.party);
      if (await fyo.db.exists('AuditRecord', auditRecord)) {
        return {
          result: { party: serializeParty(doc), auditRecord, resumed: true },
          reference: call.reference,
        };
      }
    }

    let after: PartyGst;
    if (input.gstin === undefined && input.gstType === undefined) {
      throw fieldError('gstin', 'give gstin or gstType');
    } else if (typeof input.gstin === 'string') {
      const problem = gstinProblem(input.gstin);
      if (problem) throw fieldError('gstin', problem);
      if (input.gstType && input.gstType !== 'Registered Regular') {
        throw fieldError(
          'gstType',
          `a party with a GSTIN is Registered Regular, not ${input.gstType}`
        );
      }
      after = {
        gstin: input.gstin.trim().toUpperCase(),
        gstType: 'Registered Regular',
      };
    } else if (input.gstin === null) {
      if (input.gstType === 'Registered Regular') {
        throw fieldError(
          'gstType',
          'a Registered Regular party needs its GSTIN'
        );
      }
      after = { gstin: null, gstType: input.gstType ?? 'Unregistered' };
    } else if (input.gstType === 'Registered Regular') {
      if (!before.gstin) {
        throw fieldError('gstin', 'a Registered Regular party needs its GSTIN');
      }
      after = { ...before, gstType: 'Registered Regular' };
    } else {
      if (before.gstin) {
        throw fieldError(
          'gstin',
          `the party has the GSTIN ${before.gstin}: give gstin null to remove it`
        );
      }
      after = { gstin: null, gstType: input.gstType ?? null };
    }

    if (after.gstin === before.gstin && after.gstType === before.gstType) {
      return {
        result: {
          party: serializeParty(doc),
          before,
          after,
          changed: false,
          auditRecord: null,
        },
        reference: { schemaName: 'Party', name: input.party },
      };
    }
    if (after.gstin !== before.gstin) {
      const n = await postedInvoicesOf(fyo, input.party);
      const total = n.sales + n.purchase;
      if (total > 0) {
        throw fieldError(
          'gstin',
          `${input.party} has ${total} posted invoice${
            total === 1 ? '' : 's'
          } or note${total === 1 ? '' : 's'} (${n.sales} sales, ${
            n.purchase
          } purchase). The GST register and GSTR-1 read a party's GSTIN as it is now, not as it was on the invoice, so changing it would move them between B2B and B2C in a return already filed. Keep this party and create a new one for the new registration.`,
          'BUSINESS_RULE_VIOLATION',
          { postedInvoices: n }
        );
      }
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      await doc.set('gstType', after.gstType);
      await doc.set('gstin', after.gstin);
      try {
        await doc.sync();
      } catch (err) {
        // lead r72: only the core's refusal is a field error. Anything else
        // (a database error, whose knex text carries the row's values) is
        // rethrown for toAgentToolError, which logs it and returns the fixed
        // message.
        if (!(err instanceof ValidationError)) throw err;
        throw fieldError('gstin', err.message);
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'set_party_gst',
        kind: 'PartyGstChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Party',
        targetName: input.party,
        before,
        after,
      });
      await call.attach('Party', input.party);
      return record;
    });
    const saved = await loadDoc(fyo, 'Party', input.party, 'party');
    return {
      result: {
        party: serializeParty(saved),
        before,
        after: current(saved),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: 'Party', name: input.party },
    };
  },
};

const itemInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'Unique item name.' }),
  for: s.enum(
    ['Sales', 'Purchases', 'Both'] as const,
    'Whether the item is sold, bought or both.'
  ),
  itemType: s.enum(['Product', 'Service'] as const),
  // lead r120 item 5: optional in the schema only so a missing one is
  // refused with its reason (below); it is still required.
  incomeAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Leaf Income account credited when sold. Required, also for an item bought only (for: Purchases), where it is never posted to: the core keeps both accounts on every item, and nothing is guessed. Pass your chart's sales revenue account (e.g. 5111 in a Vietnamese chart).",
    })
  ),
  expenseAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Leaf Expense account debited when bought. Required for a non-stock item, also one sold only (for: Sales), where it is never posted to: the core keeps both accounts on every item, and nothing is guessed. Pass your chart's cost-of-goods account (e.g. 632 in a Vietnamese chart). Omit it for a stock item (trackItem): the core sets a stock item's purchase account to Inventory Settings' stockReceivedButNotBilled.",
    })
  ),
  tax: s.nullable(
    s.string({ max: 200 }),
    'Default tax template for this item, or null. Required. Invoices must still name the tax per line.'
  ),
  rate: s.optional(
    s.money({
      description:
        'List price (informational; invoices always require an explicit rate).',
    })
  ),
  unit: s.optional(
    s.string({ max: 100, description: 'Unit of measure, default "Unit".' })
  ),
  barcode: s.optional(
    s.string({
      max: 100,
      description:
        "#21: the item's barcode, as the till scans it: 8, 12, 13 or 14 digits (EAN-8, UPC-A, EAN-13, GTIN-14; refused otherwise on barcode), unique (another item's is refused).",
    })
  ),
  itemCode: s.optional(
    s.string({
      max: 20,
      pattern: /^\d+$/,
      patternHint: 'digits only',
      description:
        "#21: the item's code in the till's weight barcodes (e.g. 21 12345 01250: prefix 21, item code 12345, weight 1.250 kg): digits only, unique among items, and as many digits as the till's weight barcode reads (set_till_settings weightBarcode.itemCodeDigits) when weight barcodes are on.",
    })
  ),
  description: s.optional(s.string({ max: 2000 })),
  businessLine: s.optional(
    s.string({
      max: 140,
      description:
        "issue 134 (#112): the item's business line (ngành nghề), in the household's own words, e.g. \"Bán tạp hóa\". A Vietnamese household's revenue books (S2a-HKD, S2b-HKD) group revenue by it, and the owner gives each line its sector group for the tax preview (get_household_tax). Free text, at most 140 characters; trimmed.",
    })
  ),
  hsnCode: s.optional(
    s.string({ max: 20, description: 'HSN/SAC code (India).' })
  ),
  hasBatch: s.optional(
    s.boolean(
      "#20: a stock item kept by batch: each stock line names its batch. Needs trackItem and Inventory Settings' enableBatches. Its invoices are drafted from its receipts or shipments (draft_invoice_from_receipt / _shipment), which carry the batch."
    )
  ),
  hasSerialNumber: s.optional(
    s.boolean(
      "#20: a stock item kept by serial number: each stock line names one per unit. Needs trackItem and Inventory Settings' enableSerialNumber."
    )
  ),
  trackItem: s.optional(
    s.boolean(
      '#18: a stock item (a Product only): its quantity and value are kept per location by receipts, shipments and stock movements. Default false. Its invoices move no stock: the goods move on a receipt or shipment (#19).'
    )
  ),
});

async function checkAccount(
  fyo: Fyo,
  name: string,
  rootType: string,
  field: string,
  issues: FieldIssue[]
) {
  const account = await loadRaw(fyo, 'Account', name);
  if (!account) {
    issues.push({
      field,
      message: `Account "${name}" does not exist; see get_company_context.accounts`,
    });
  } else if (account.isGroup || account.rootType !== rootType) {
    issues.push({
      field,
      message: `Account "${name}" must be a non-group ${rootType} account`,
    });
  } else if (account.disabled) {
    issues.push({ field, message: disabledAccountMessage(name) });
  }
}

function serializeItem(doc: Doc) {
  return {
    schemaName: 'Item',
    name: doc.name as string,
    for: doc.for as string,
    itemType: doc.itemType as string,
    incomeAccount: doc.incomeAccount as string,
    expenseAccount: doc.expenseAccount as string,
    tax: (doc.tax as string) || null,
    rate: doc.rate ? moneyToString(doc.rate) : null,
    unit: (doc.unit as string) || null,
    barcode: (doc.barcode as string) || null,
    itemCode: (doc.itemCode as string) || null,
    description: (doc.description as string) || null,
    businessLine: (doc.businessLine as string) || null,
    hsnCode: doc.hsnCode ? String(doc.hsnCode) : null,
    trackItem: Boolean(doc.trackItem),
    hasBatch: Boolean(doc.hasBatch),
    hasSerialNumber: Boolean(doc.hasSerialNumber),
  };
}

export const createItem: WriteTool = {
  name: 'create_item',
  kind: 'write',
  description:
    "Create an item or service with explicit income and expense accounts and default tax template; trackItem makes a Product a stock item (#18); #21: barcode and itemCode (the code in the till's weight barcodes), each unique; businessLine (issue 134: a household's business line, which its revenue books group by). Refuses if the name exists (CONFLICT).",
  input: itemInput,
  async run(ctx, input: InferShape<typeof itemInput.shape>, call) {
    const { fyo } = ctx;
    const existing = await loadRaw(fyo, 'Item', input.name);
    if (existing) {
      const doc = await loadDoc(fyo, 'Item', input.name, 'name');
      if (
        call.reference?.schemaName === 'Item' &&
        call.reference.name === input.name
      ) {
        return { result: serializeItem(doc), reference: call.reference };
      }

      throw conflict(`Item "${input.name}" already exists`, {
        field: 'name',
        existing: serializeItem(doc),
      });
    }

    const issues: FieldIssue[] = [];
    if (input.incomeAccount === undefined) {
      issues.push({
        field: 'incomeAccount',
        message:
          input.for === 'Purchases'
            ? "incomeAccount is required: for an item bought only (for: Purchases) it is never posted to, but the core keeps both accounts on every item and nothing is guessed. Pass your chart's sales revenue account (e.g. 5111 in a Vietnamese chart)"
            : 'incomeAccount is required: the leaf Income account credited when it is sold',
      });
    } else {
      await checkAccount(
        fyo,
        input.incomeAccount,
        'Income',
        'incomeAccount',
        issues
      );
    }
    if (input.trackItem) {
      // #18: a stock item's purchase account is the core's: Inventory
      // Settings' stockReceivedButNotBilled (Item.expenseAccount formula).
      if (input.expenseAccount !== undefined) {
        issues.push({
          field: 'expenseAccount',
          message:
            "a stock item's purchase account is Inventory Settings' stockReceivedButNotBilled, set by the core; omit expenseAccount",
        });
      }
      if (!fyo.singles.InventorySettings?.stockReceivedButNotBilled) {
        issues.push({
          field: 'trackItem',
          message:
            'Inventory Settings has no stockReceivedButNotBilled account, which a stock item is bought through; set it with update_inventory_settings',
        });
      }
    } else if (input.expenseAccount === undefined) {
      issues.push({
        field: 'expenseAccount',
        message:
          input.for === 'Sales'
            ? "expenseAccount is required for a non-stock item: for an item sold only (for: Sales) it is never posted to, but the core keeps both accounts on every item and nothing is guessed. Pass your chart's cost-of-goods account (e.g. 632 in a Vietnamese chart)"
            : 'expenseAccount is required for a non-stock item: the leaf Expense account debited when it is bought',
      });
    } else {
      await checkAccount(
        fyo,
        input.expenseAccount,
        'Expense',
        'expenseAccount',
        issues
      );
    }
    if (input.tax && !(await fyo.db.exists('Tax', input.tax))) {
      issues.push({
        field: 'tax',
        message: `Tax template "${input.tax}" does not exist; see get_company_context.taxTemplates`,
      });
    }
    if (input.unit && !(await fyo.db.exists('UOM', input.unit))) {
      issues.push({
        field: 'unit',
        message: `Unit "${input.unit}" does not exist`,
      });
    }
    // #20.
    for (const [flag, setting, noun] of [
      ['hasBatch', 'enableBatches', 'batches'],
      ['hasSerialNumber', 'enableSerialNumber', 'serial numbers'],
    ] as const) {
      if (!input[flag]) continue;
      if (!input.trackItem) {
        issues.push({
          field: flag,
          message: `only a stock item (trackItem: true) is kept by ${noun}`,
        });
      } else if (!fyo.singles.InventorySettings?.[setting]) {
        issues.push({
          field: flag,
          message: `${noun} are off in Inventory Settings; turn them on with update_inventory_settings ${setting}`,
        });
      }
    }
    if (input.trackItem && input.itemType !== 'Product') {
      issues.push({
        field: 'trackItem',
        message: 'only a Product is a stock item; a Service is never tracked',
      });
    }
    if (issues.length) {
      throw validationError(issues);
    }

    const doc = fyo.doc.getNewDoc('Item', {}, false);
    await doc.set('name', input.name);
    await doc.set('for', input.for);
    await doc.set('itemType', input.itemType);
    await doc.set('incomeAccount', input.incomeAccount);
    if (!input.trackItem) await doc.set('expenseAccount', input.expenseAccount);
    await doc.set('tax', input.tax ?? '');
    await doc.set('trackItem', Boolean(input.trackItem));
    if (input.hasBatch) await doc.set('hasBatch', true);
    if (input.hasSerialNumber) await doc.set('hasSerialNumber', true);
    if (input.trackItem) {
      await doc.set(
        'expenseAccount',
        fyo.singles.InventorySettings?.stockReceivedButNotBilled as string
      );
    }
    if (input.rate) await doc.set('rate', fyo.pesa(input.rate));
    if (input.unit) await doc.set('unit', input.unit);
    if (input.barcode) {
      await assertBarcodeFree(fyo, input.barcode, input.name);
      await setBarcode(doc, input.barcode);
    }
    if (input.itemCode) {
      await assertItemCodeFits(fyo, input.itemCode, input.name);
      await doc.set('itemCode', input.itemCode);
    }
    if (input.description) await doc.set('description', input.description);
    if (input.businessLine?.trim())
      await doc.set('businessLine', input.businessLine.trim());
    if (input.hsnCode) await doc.set('hsnCode', input.hsnCode);
    await doc.sync();
    await call.attach('Item', doc.name as string);

    const saved = await loadDoc(fyo, 'Item', doc.name as string, 'name');
    return {
      // Issue 258: made at 8 % after that rate ended.
      result: {
        ...serializeItem(saved),
        ...(await vatCutOnItem(fyo, input.tax)),
      },
      reference: { schemaName: 'Item', name: saved.name as string },
    };
  },
};

const updateItemInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'The item to change.' }),
  rate: s.optional(
    s.money({
      description:
        'The item\'s own rate, e.g. "100.00" (not negative, as the core requires). "0.00" is no rate: a pricing rule\'s limits then fall back to the line\'s rate.',
    })
  ),
  description: s.optional(
    s.nullable(s.string({ max: 5000 }), 'null clears it.')
  ),
  incomeAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Where its sales post: a leaf Income account, by code or name (not a group).',
    })
  ),
  expenseAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Where its purchases post, by code or name (not a group): a leaf Expense account, or for a stock item (trackItem) a leaf account of type Stock Received But Not Billed.',
    })
  ),
  tax: s.optional(
    s.nullable(
      s.string({ max: 200 }),
      "Issue 258: the item's default tax template (get_company_context.taxTemplates), which new documents and the till take; an item that is sold takes an -OUT template. null clears it, and the item then takes its group's. Say to the Human which items change and why before calling."
    )
  ),
  barcode: s.optional(
    s.nullable(
      s.string({ max: 100 }),
      "#21: the item's barcode as the till scans it: 8, 12, 13 or 14 digits, unique; null clears it."
    )
  ),
  businessLine: s.optional(
    s.nullable(
      s.string({ max: 140 }),
      "issue 134 (#112): the item's business line (ngành nghề), in the household's own words, e.g. \"Bán tạp hóa\". A Vietnamese household's revenue books (S2a-HKD, S2b-HKD) group revenue by it, and the owner gives each line its sector group for the tax preview (get_household_tax). Free text, at most 140 characters; trimmed. null clears it."
    )
  ),
  itemCode: s.optional(
    s.nullable(
      s.string({ max: 20, pattern: /^\d+$/, patternHint: 'digits only' }),
      "#21: the item's code in the till's weight barcodes (e.g. 21 12345 01250: prefix 21, item code 12345, weight 1.250 kg): digits only, unique among items, and as many digits as the till's weight barcode reads (set_till_settings weightBarcode.itemCodeDigits) when weight barcodes are on. null clears it."
    )
  ),
});

const ITEM_FIELDS = [
  'rate',
  'description',
  'incomeAccount',
  'expenseAccount',
  'barcode',
  'itemCode',
  'businessLine',
  'tax',
] as const;
type ItemField = typeof ITEM_FIELDS[number];

/**
 * #21, lead r59: an item code for the till's weight barcodes: no other item
 * has it (the scan finds one item), and when weight barcodes are on, it has
 * the digits the barcode reads (POSSettings.itemCodeDigits), or no weight
 * barcode could ever name it.
 */
async function assertItemCodeFits(fyo: Fyo, itemCode: string, item: string) {
  await assertScanFree(fyo, itemCode, item, 'itemCode');
  const pos = fyo.singles.POSSettings;
  const digits = Number(pos?.itemCodeDigits ?? 0);
  if (pos?.weightEnabledBarcode && digits > 0 && itemCode.length !== digits)
    throw fieldError(
      'itemCode',
      `${itemCode} has ${itemCode.length} digits; the till's weight barcode reads ${digits}-digit item codes (POSSettings itemCodeDigits, set with set_till_settings weightBarcode)`
    );
}

/**
 * lead r61: the core checks a barcode's form when it is set (8, 12, 13 or
 * 14 digits) and refuses with no field; the same refusal, its code and
 * words kept, on `barcode`.
 */
async function setBarcode(doc: Doc, value: string) {
  try {
    await doc.set('barcode', value);
  } catch (err) {
    const e = toAgentToolError(err);
    throw new AgentToolError(e.code, e.message, {
      ...(e.details ?? {}),
      field: 'barcode',
    });
  }
}

/**
 * #21, lead r63 (verifier-2 r67 note 2): one scan, one item. The till's
 * scan matches an item's barcode or its item code, so a code (either kind)
 * is refused when another item has it as either: CONFLICT naming that item,
 * on the field given. The item's own codes are its own (re-sending them is
 * no conflict).
 */
async function assertScanFree(
  fyo: Fyo,
  code: string,
  item: string,
  field: 'barcode' | 'itemCode'
) {
  for (const by of ['barcode', 'itemCode'] as const) {
    // lead r87: a barcode in either spelling (a 12-digit UPC-A is the
    // EAN-13 with a leading 0), by the core's barcodeSpellings, so the
    // other spelling is refused here, on the field, ahead of Item.validate.
    // lead r88 (verifier-2 r82 note 1): item codes too, so one scanned code
    // never names two items, whichever field it is stored in.
    const spellings = barcodeSpellings(code);
    const rows = (await fyo.db.getAllRaw('Item', {
      fields: ['name', by],
      filters: { [by]: ['in', spellings] },
    })) as Record<string, string>[];
    const other = rows.find((r) => r.name !== item);
    if (other) {
      const stored = other[by];
      throw conflict(
        `${field === 'barcode' ? 'barcode' : 'item code'} ${code} is item "${
          other.name
        }"'s ${by === 'barcode' ? 'barcode' : 'item code'}${
          stored !== code ? ` (stored as ${stored}, the same code)` : ''
        }: the till's scan would find two items`,
        { field, item: other.name, as: by, stored }
      );
    }
  }
}

/** #21: a barcode no other item has (the till's scan finds one item). */
async function assertBarcodeFree(fyo: Fyo, barcode: string, item: string) {
  await assertScanFree(fyo, barcode, item, 'barcode');
  // lead r69 (verifier-2 r72 note 2): a barcode the till reads as a weight
  // barcode (its length and prefix) could never find this item.
  const rule = tillWeightBarcode(fyo);
  if (rule && readsAsWeightBarcode(barcode, rule))
    throw conflict(weightBarcodeWords(barcode, rule), {
      field: 'barcode',
      reason: 'WEIGHT_BARCODE',
      weightBarcode: rule,
    });
}

/** An account for an item's income or expense side, or why not. */
async function itemAccountProblem(
  fyo: Fyo,
  ref: string,
  side: 'incomeAccount' | 'expenseAccount',
  tracked: boolean
): Promise<{ name?: string; problem?: string }> {
  // A group, by name or code: named with its accounts (resolveAccountRef
  // refuses one too, without them).
  const group = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, name: ref },
    })) as { name: string }[]
  ).concat(
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, accountNumber: ref },
    })) as { name: string }[]
  )[0];
  const res = group
    ? { ok: true as const, name: group.name }
    : await resolveAccountRef(fyo, ref);
  if (!res.ok) return { problem: res.message };
  const acc = await loadRaw(fyo, 'Account', res.name);
  if (!acc) return { problem: `Account "${ref}" does not exist` };
  if (acc.isGroup) {
    const leaves = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { parentAccount: res.name, isGroup: false },
        orderBy: 'name',
        order: 'asc',
        limit: 3,
      })) as { name: string }[]
    ).map((r) => r.name);
    return {
      problem: `Account "${
        res.name
      }" is a group: a group holds accounts, not entries${
        leaves.length ? `; give one of its accounts (${leaves.join(', ')})` : ''
      }`,
    };
  }
  if (acc.disabled) return { problem: disabledAccountMessage(res.name) };
  if (side === 'incomeAccount' && acc.rootType !== 'Income')
    return { problem: `Account "${res.name}" is not an Income account` };
  if (side === 'expenseAccount' && tracked) {
    if (acc.accountType !== 'Stock Received But Not Billed')
      return {
        problem: `"${res.name}" is of type ${String(
          acc.accountType || '(none)'
        )}; a stock item's purchases go to an account of type Stock Received But Not Billed (Inventory Settings' stockReceivedButNotBilled)`,
      };
  } else if (side === 'expenseAccount' && acc.rootType !== 'Expense') {
    return { problem: `Account "${res.name}" is not an Expense account` };
  }
  return { name: res.name };
}

/**
 * lead (after r49; core2 r9): an item's rate, description, its default tax
 * (issue 258: the 8 % rate ends), and its income
 * and expense accounts (not a group: a posting that takes one is refused);
 * nothing else. Master data: no approval, an AuditRecord (ItemChanged) with
 * before and after, in the same transaction. The invoice tools never apply
 * an item's rate to a line; the core judges a pricing rule's amount limits
 * on it (pricingRuleBasis), and a draft whose pricing that moves is refused
 * as stale at submit (#15). A draft's line keeps the account it was drafted
 * with; a new draft takes the item's new one.
 */
export const updateItem: WriteTool = {
  name: 'update_item',
  kind: 'write',
  description:
    "Change an item's rate (its own price: a pricing rule's amount limits are judged on it when there's no price list), description, incomeAccount or expenseAccount (by code or name; a leaf, never a group; a stock item's expense side is its Stock Received But Not Billed account), barcode or itemCode (#21, the till's; each unique, null clears it; an itemCode has the digits the till's weight barcode reads), businessLine (issue 134: a household's business line, free text; null clears it), tax (its default tax template, for new documents and the till; drafts and posted documents keep theirs); nothing else. Give at least one; a null description clears it, a rate of \"0.00\" is none, never negative (the core's rule). Master data: no approval; leaves an AuditRecord (ItemChanged) with before and after. Existing drafts keep their lines' accounts. Returns the item, before, after and the auditRecord; and draftsWithoutTax { documents: { schemaName, name, lines }[], message } when the item got a tax and unposted sales or bills, approved ones too, have it without one: ask the Human about each before you post it.",
  input: updateItemInput,
  async run(ctx, input: InferShape<typeof updateItemInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, 'Item', input.name, 'name');
    const current = (d: Doc): Record<ItemField, string | null> => ({
      rate: d.rate ? moneyToString(d.rate) : null,
      description: (d.description as string) || null,
      incomeAccount: (d.incomeAccount as string) || null,
      expenseAccount: (d.expenseAccount as string) || null,
      barcode: (d.barcode as string) || null,
      itemCode: (d.itemCode as string) || null,
      businessLine: (d.businessLine as string) || null,
      tax: (d.tax as string) || null,
    });
    const before = current(doc);
    if (
      call.reference?.schemaName === 'Item' &&
      call.reference.name === input.name
    ) {
      const auditRecord = configAuditName(call.key, input.name);
      if (await fyo.db.exists('AuditRecord', auditRecord)) {
        return {
          result: {
            item: serializeItem(doc),
            auditRecord,
            resumed: true,
            ...(input.tax ? await draftsWithoutTax(fyo, input.name) : {}),
          },
          reference: call.reference,
        };
      }
    }
    const issues: FieldIssue[] = [];
    if (ITEM_FIELDS.every((f) => input[f] === undefined)) {
      issues.push({
        field: 'rate',
        message: `give one of ${ITEM_FIELDS.join(', ')}`,
      });
    }
    if (input.rate && fyo.pesa(input.rate).isNegative()) {
      issues.push({ field: 'rate', message: "Rate can't be negative." });
    }
    const after: Record<ItemField, string | null> = { ...before };
    if (input.rate !== undefined)
      after.rate = moneyToString(fyo.pesa(input.rate));
    if (input.description !== undefined)
      after.description = input.description || null;
    if (input.barcode !== undefined) {
      if (input.barcode)
        await assertBarcodeFree(fyo, input.barcode, input.name);
      after.barcode = input.barcode || null;
    }
    if (input.itemCode !== undefined) {
      if (input.itemCode)
        await assertItemCodeFits(fyo, input.itemCode, input.name);
      after.itemCode = input.itemCode || null;
    }
    if (input.businessLine !== undefined)
      after.businessLine = input.businessLine?.trim() || null;
    if (input.tax !== undefined) {
      if (input.tax && !(await fyo.db.exists('Tax', input.tax)))
        issues.push({
          field: 'tax',
          message: `Tax template "${input.tax}" does not exist; see get_company_context.taxTemplates`,
        });
      after.tax = input.tax || null;
    }
    for (const side of ['incomeAccount', 'expenseAccount'] as const) {
      const ref = input[side];
      if (ref === undefined) continue;
      const r = await itemAccountProblem(
        fyo,
        ref,
        side,
        Boolean(doc.trackItem)
      );
      if (r.problem) issues.push({ field: side, message: r.problem });
      else after[side] = r.name!;
    }
    if (issues.length) throw validationError(issues);

    if (ITEM_FIELDS.every((f) => after[f] === before[f])) {
      return {
        result: {
          item: serializeItem(doc),
          before,
          after,
          changed: false,
          auditRecord: null,
        },
        reference: { schemaName: 'Item', name: input.name },
      };
    }
    const auditRecord = await withDbTransaction(fyo, async () => {
      if (input.rate !== undefined) await doc.set('rate', fyo.pesa(input.rate));
      if (input.description !== undefined)
        await doc.set('description', input.description ?? '');
      for (const side of ['incomeAccount', 'expenseAccount'] as const) {
        if (input[side] !== undefined) await doc.set(side, after[side]);
      }
      if (input.barcode !== undefined)
        await setBarcode(doc, input.barcode || '');
      if (input.itemCode !== undefined)
        await doc.set('itemCode', input.itemCode || '');
      if (input.businessLine !== undefined)
        await doc.set('businessLine', after.businessLine ?? '');
      if (input.tax !== undefined) await doc.set('tax', after.tax ?? '');
      try {
        await doc.sync();
      } catch (err) {
        // lead r72: as set_party_gst; a database error is not a field error.
        if (!(err instanceof ValidationError)) throw err;
        throw fieldError(
          ITEM_FIELDS.find((f) => input[f] !== undefined) ?? 'name',
          err.message
        );
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'update_item',
        kind: 'ItemChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Item',
        targetName: input.name,
        before,
        after,
      });
      await call.attach('Item', input.name);
      return record;
    });
    const saved = await loadDoc(fyo, 'Item', input.name, 'name');
    return {
      result: {
        item: serializeItem(saved),
        before,
        after,
        changed: true,
        auditRecord,
        // Issue 258: moved to 8 % after that rate ended.
        ...(after.tax !== before.tax ? await vatCutOnItem(fyo, after.tax) : {}),
        ...(after.tax && after.tax !== before.tax
          ? await draftsWithoutTax(fyo, input.name)
          : {}),
      },
      reference: { schemaName: 'Item', name: input.name },
    };
  },
};

const settingsInput = s.object({
  ...writeFields,
  enablePartialPayment: s.optional(
    s.boolean('Allow payments smaller than the invoice outstanding amount.')
  ),
  exchangeGainAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Account for exchange gains (TT133 515, or a sub-account such as "515-08"), by code or name.',
    })
  ),
  exchangeLossAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Account for exchange losses (TT133 635, or a sub-account such as "635-08"), by code or name.',
    })
  ),
  exchangeRevaluationAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Account the year-end revaluation goes through (TT133 4131), by code or name.',
    })
  ),
  // #15: the core's pricing switches and the account discounts post to.
  enablePricingRule: s.optional(
    s.boolean(
      'Apply pricing rules to sales drafts (the core picks the rule for each line). Needed for rules and coupons.'
    )
  ),
  enableCouponCode: s.optional(
    s.boolean('Allow coupon codes on sales drafts (with enablePricingRule).')
  ),
  enableDiscounting: s.optional(
    s.boolean(
      "Let discounts take effect: a line's (a percentage or amount pricing rule needs it) and a sales invoice's discount off the whole invoice (issue 245, create_draft_sales_invoice discountAmount / discountPercent; issue 253, a supplier's bill in Vietnam). Needs a discountAccount (a Vietnamese company's discount before tax goes into the lines instead)."
    )
  ),
  discountAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Leaf Expense or Income account discounts post to (TT133 521 or a sub-account), by code or name.',
    })
  ),
  // Issue 245 (task dw1): the account a payment's write-off posts to.
  writeOffAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Issue 245: the leaf Expense or Income account the write-off on a payment posts to (create_draft_payment's writeoff: the part of what it settles that is no money, such as a bank fee or a small balance let go), by code or name; e.g. TT133 811, or a Standard chart's Write Off. In the company currency, not a party account. It can be changed but not cleared. A payment approved before the change no longer posts what was approved: it is refused (APPROVAL_STALE) until approved again.",
    })
  ),
  // Issue 420: the account a rounding difference posts to.
  roundOffAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Issue 420: the leaf Expense or Income account that rounding differences post to (a rounded invoice total; the rest of 0.0025 that a payment of the nearest whole cent leaves), by code or name; e.g. TT133 811, or a Standard chart's Rounded Off. In the company currency, not a party account. It can be changed but not cleared. A document approved before the change is refused (APPROVAL_STALE) until approved again if its difference is at least the smallest unit of the currency; a smaller one posts to the new account.",
    })
  ),
  // #45: the company's default payment terms, per side.
  salesPaymentTermDays: s.optional(
    s.nullable(
      s.int({ min: 0, max: 3650 }),
      '#45: sales invoices fall due their date plus these days when the customer has no terms of its own; 0 or null: none. Changes no existing draft.'
    )
  ),
  purchasePaymentTermDays: s.optional(
    s.nullable(
      s.int({ min: 0, max: 3650 }),
      '#45: purchase invoices fall due their date plus these days when the supplier has no terms of its own; 0 or null: none. Changes no existing draft.'
    )
  ),
  gstin: s.optional(
    s.nullable(
      s.string({ max: 15 }),
      "India (#24): the company's GSTIN, checked (state code, PAN, check character); its state tells inter-state supplies from intra-state in the GST returns. null clears it."
    )
  ),
  ein: s.optional(
    s.nullable(
      s.string({ max: 20 }),
      "United States (#91): the company's EIN, 9 digits, with or without the hyphen (stored as XX-XXXXXXX); a donor acknowledgment letter prints it. null clears it."
    )
  ),
  // task set1 (#129): the company's tax code in any country that has one
  // (agent-tools/companyProfile.ts, the owner's rule too).
  taxCode: s.optional(
    s.nullable(
      s.string({ max: 30 }),
      "#129: the company's tax code, checked by its country's rule: Vietnam's MST (10 digits, or 13 for a dependent unit such as 0101234567-001; a household business may use the owner's 12-digit personal identification number), the US EIN (as ein), India's GSTIN (as gstin), Poland's NIP (10 digits with its check digit). Not Singapore's UEN: the owner sets it in Settings. Not with ein or gstin. null clears it."
    )
  ),
  defaultExportType: s.optional(
    s.nullable(
      s.enum(
        ['WPAY', 'WOPAY'] as const,
        "India (#52): the export type a new sales invoice takes when its customer's billing address is outside India (gstExport on create_draft_sales_invoice): WPAY with payment of IGST, WOPAY under a LUT or bond. null: none (a draft is an export only when it says so). Changes no existing draft."
      )
    )
  ),
  exportLuts: s.optional(
    s.array(
      s.object({
        arn: s.string({
          min: 1,
          max: 30,
          description:
            "The LUT's application reference number (ARN), as filed.",
        }),
        fromDate: s.date('First day the LUT covers, YYYY-MM-DD.'),
        toDate: s.date(
          'Last day the LUT covers, YYYY-MM-DD (a LUT runs a financial year, e.g. 2026-04-01..2027-03-31).'
        ),
      }),
      {
        max: 50,
        description:
          'India (#52): every letter of undertaking the company has filed, replacing the list (give the ones to keep too; [] clears it). Send whole rows: arn, fromDate and toDate in each (a row missing one refuses the whole save, nothing changed). An export under LUT (gstExport WOPAY) posts only when one covers its date (EXPORT_LUT_MISSING). Invoices already posted are not re-checked.',
      }
    )
  ),
  // #53 (lead r52 change A): the purchase order sign-off threshold is the
  // approver's setting, never an agent's: accepted here only to refuse it
  // in words (an unknown field would say less).
  purchaseOrderApprovalAbove: s.optional(
    s.nullable(
      s.money({
        description:
          'Refused: the purchase order sign-off threshold is set on the approver surface (POST /api/approvals/settings), never by an agent.',
      })
    )
  ),
});

/**
 * The root types each exchange account may have: a gain is income (TT133
 * 515), a loss an expense (635), and the revaluation account a balance-sheet
 * account that is not an asset (TT133 4131 is equity). None may be a
 * foreign-currency account.
 */
const EXCHANGE_ROOT_TYPES: Record<string, string[]> = {
  exchangeGainAccount: ['Income'],
  exchangeLossAccount: ['Expense'],
  exchangeRevaluationAccount: ['Equity', 'Liability'],
  discountAccount: ['Expense', 'Income'],
  // Issue 245: a receipt's write-off is a cost; a supplier's is a gain.
  writeOffAccount: ['Expense', 'Income'],
  roundOffAccount: ['Expense', 'Income'],
};

async function exchangeAccountProblem(
  fyo: Fyo,
  field: string,
  name: string
): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['rootType', 'accountType', 'currency'],
    filters: { name },
  })) as {
    rootType: string | null;
    accountType: string | null;
    currency: string | null;
  }[];
  const allowed = EXCHANGE_ROOT_TYPES[field];
  if (!row || !allowed.includes(row.rootType ?? '')) {
    return `account "${name}" has root type ${
      row?.rootType || '(none)'
    }; ${field} must be ${allowed.join(' or ')} (e.g. ${
      field === 'exchangeGainAccount'
        ? '515'
        : field === 'exchangeLossAccount'
        ? '635'
        : field === 'discountAccount'
        ? '521'
        : ['writeOffAccount', 'roundOffAccount'].includes(field)
        ? '811'
        : '4131'
    } or a sub-account of it)`;
  }
  // A party account (331 is a Liability) would mix revaluation into what a
  // customer or supplier owes (verifier agent-verify s04 r4 note 2).
  if (['Receivable', 'Payable'].includes(row.accountType ?? '')) {
    return `account "${name}" is a ${String(
      row.accountType
    ).toLowerCase()} account; ${field} must not be a party account (e.g. 4131 or a sub-account of it)`;
  }
  const company = companyCurrency(fyo);
  if (row.currency && row.currency !== company) {
    return `account "${name}" is in ${row.currency}; ${field} must be in ${company}`;
  }
  return null;
}

const EXCHANGE_FIELDS = [
  'exchangeGainAccount',
  'exchangeLossAccount',
  'exchangeRevaluationAccount',
  'discountAccount',
  'writeOffAccount',
  'roundOffAccount',
] as const;
const SWITCHES = [
  'enablePartialPayment',
  'enablePricingRule',
  'enableCouponCode',
  'enableDiscounting',
] as const;
const TERM_FIELDS = [
  'salesPaymentTermDays',
  'purchasePaymentTermDays',
] as const;

export const updateAccountingSettings: WriteTool = {
  name: 'update_accounting_settings',
  kind: 'write',
  description:
    "Change company accounting settings: enablePartialPayment; the pricing switches enablePricingRule, enableCouponCode and enableDiscounting, and the discountAccount discounts post to (#15: a leaf Expense or Income account); the writeOffAccount a payment's write-off posts to (issue 245: a leaf Expense or Income account; changed, never cleared); the roundOffAccount rounding differences post to (issue 420, likewise); and the foreign-currency accounts the core posts to (exchangeGainAccount, exchangeLossAccount, exchangeRevaluationAccount; by TT133 code or name, leaf accounts in the company currency: the gain an Income account, the loss an Expense account, the revaluation account Equity or Liability, not a receivable or payable). India: gstin, the company’s GSTIN (checked). United States (#91): ein, the company’s EIN (9 digits, stored XX-XXXXXXX; null clears it), which donor acknowledgment letters print; #129: taxCode, the company’s tax code in any country but Singapore (Vietnam’s MST, Poland’s NIP; the same as ein or gstin where those apply), checked by its country’s rule; #52: defaultExportType (WPAY / WOPAY / null) and exportLuts (the LUTs filed, ARN and dates, replacing the list). #45: the default payment terms, salesPaymentTermDays and purchasePaymentTermDays (days; 0 or null none; no draft changes). Give at least one. Returns the before and after values and, when something changed, its AuditRecord (SettingChanged). Nothing else is ever set by another tool: set the exchange accounts here once, e.g. 515-08 / 635-08 when the chart has them. #53: not the purchase order sign-off threshold (purchaseOrderApprovalAbove): it is the approver's setting, set on the approver surface (POST /api/approvals/settings); given here it is refused (BUSINESS_RULE_VIOLATION) and nothing changes. get_order shows it (signOff.threshold).",
  input: settingsInput,
  async run(ctx, input: InferShape<typeof settingsInput.shape>, call) {
    const { fyo } = ctx;
    if (input.purchaseOrderApprovalAbove !== undefined) {
      throw fieldError(
        'purchaseOrderApprovalAbove',
        "the purchase order sign-off threshold is the approver's setting: set it on the approver surface (POST /api/approvals/settings). An agent tool never changes it, so a sign-off cannot be switched off by the agent it binds. Nothing was changed.",
        'BUSINESS_RULE_VIOLATION'
      );
    }
    if (
      input.taxCode !== undefined &&
      (input.ein !== undefined || input.gstin !== undefined)
    )
      throw fieldError(
        'taxCode',
        'give taxCode or ein/gstin, not both: they are the same value'
      );
    const given = [
      ...SWITCHES.filter((f) => input[f] !== undefined),
      ...EXCHANGE_FIELDS.filter((f) => input[f] !== undefined),
      ...TERM_FIELDS.filter((f) => input[f] !== undefined),
      ...(input.gstin !== undefined ? ['gstin'] : []),
      ...(input.ein !== undefined ? ['ein'] : []),
      ...(input.taxCode !== undefined ? ['taxCode'] : []),
      ...(input.defaultExportType !== undefined ? ['defaultExportType'] : []),
      ...(input.exportLuts !== undefined ? ['exportLuts'] : []),
    ];
    const india = hasField(fyo, 'AccountingSettings', 'gstin');
    // #52: the export settings are India's.
    for (const f of ['defaultExportType', 'exportLuts'] as const) {
      if (input[f] !== undefined && !hasField(fyo, 'AccountingSettings', f)) {
        throw fieldError(f, 'export settings are for a company in India');
      }
    }
    const luts = input.exportLuts?.map((l) => ({
      arn: l.arn.trim().toUpperCase(),
      fromDate: l.fromDate,
      toDate: l.toDate,
    }));
    const lutIssues: FieldIssue[] = [];
    luts?.forEach((l, i) => {
      if (!l.arn)
        lutIssues.push({ field: `exportLuts[${i}].arn`, message: 'is empty' });
      if (l.toDate < l.fromDate)
        lutIssues.push({
          field: `exportLuts[${i}].toDate`,
          message: `${l.toDate} is before fromDate ${l.fromDate}`,
        });
      if (luts.findIndex((x) => x.arn === l.arn) !== i)
        lutIssues.push({
          field: `exportLuts[${i}].arn`,
          message: `${l.arn} is given twice`,
        });
    });
    if (lutIssues.length) throw validationError(lutIssues);
    if (input.gstin !== undefined) {
      if (!india) {
        throw fieldError('gstin', 'a GSTIN is for a company in India');
      }
      if (input.gstin !== null)
        checkTaxCode('in', input.gstin, { field: 'gstin' });
    }
    // #91 (task 91b): a US company's EIN (AccountingSettings.taxId).
    const us = fyo.singles.SystemSettings?.countryCode === 'us';
    let ein: string | null | undefined = undefined;
    if (input.ein !== undefined) {
      if (!us || !hasField(fyo, 'AccountingSettings', 'taxId')) {
        throw fieldError('ein', 'an EIN is for a company in the United States');
      }
      ein =
        input.ein === null
          ? null
          : checkTaxCode('us', input.ein, { field: 'ein' });
    }
    // task set1 (#129): taxCode, any country with a tax code field but
    // Singapore (the owner's, SG5), by companyProfile's rule.
    let taxCode: string | null | undefined = undefined;
    const taxField = taxCodeField(fyo);
    if (input.taxCode !== undefined) {
      const country = countryCodeOf(fyo);
      if (country === 'sg')
        throw fieldError(
          'taxCode',
          "a Singapore company's UEN and GST registration number are the owner's to set, in Settings (Company). Nothing was changed.",
          'BUSINESS_RULE_VIOLATION',
          { reason: TAX_CODE_REASON.sg }
        );
      if (!taxField)
        throw fieldError(
          'taxCode',
          "this company's country has no tax code field. Nothing was changed.",
          'BUSINESS_RULE_VIOLATION',
          { reason: TAX_CODE_REASON.none }
        );
      taxCode =
        input.taxCode === null
          ? null
          : checkTaxCode(country, input.taxCode, {
              household:
                country === 'vn' &&
                PERSONAL_TAX_CODE_TYPES.includes(
                  (await storedOrganizationType(fyo)) ?? ''
                ),
            });
    }
    if (!given.length) {
      throw fieldError(
        'enablePartialPayment',
        'give at least one setting to change'
      );
    }
    const accounts: Partial<Record<typeof EXCHANGE_FIELDS[number], string>> =
      {};
    const issues: FieldIssue[] = [];
    for (const f of EXCHANGE_FIELDS) {
      const value = input[f];
      if (value === undefined) continue;
      const res = await resolveAccountRef(fyo, value);
      if (!res.ok) {
        issues.push({ field: f, message: res.message });
        continue;
      }
      const problem = await exchangeAccountProblem(fyo, f, res.name);
      if (problem) issues.push({ field: f, message: problem });
      else accounts[f] = res.name;
    }
    if (issues.length) throw validationError(issues);

    const settings = await fyo.doc.getDoc('AccountingSettings');
    const read = (): Record<string, unknown> => ({
      ...Object.fromEntries(
        SWITCHES.map((f) => [f, Boolean(fyo.singles.AccountingSettings?.[f])])
      ),
      ...Object.fromEntries(
        EXCHANGE_FIELDS.map((f) => [
          f,
          (fyo.singles.AccountingSettings?.[f] as string | undefined) || null,
        ])
      ),
      ...Object.fromEntries(
        TERM_FIELDS.map((f) => [
          f,
          Number(fyo.singles.AccountingSettings?.[f] ?? 0) || null,
        ])
      ),
      ...(us
        ? {
            ein:
              (fyo.singles.AccountingSettings?.taxId as string | undefined) ||
              null,
          }
        : {}),
      ...(taxField
        ? {
            taxCode:
              (fyo.singles.AccountingSettings?.[taxField] as
                | string
                | undefined) || null,
          }
        : {}),
      ...(india
        ? {
            gstin:
              (fyo.singles.AccountingSettings?.gstin as string | undefined) ||
              null,
          }
        : {}),
      ...(hasField(fyo, 'AccountingSettings', 'exportLuts')
        ? {
            defaultExportType:
              (fyo.singles.AccountingSettings?.defaultExportType as
                | string
                | undefined) || null,
            exportLuts: (
              (fyo.singles.AccountingSettings?.exportLuts as
                | Doc[]
                | undefined) ?? []
            ).map((r) => ({
              arn: String(r.arn ?? ''),
              fromDate: dateToISO(r.fromDate as Date) ?? '',
              toDate: dateToISO(r.toDate as Date) ?? '',
            })),
          }
        : {}),
    });
    const before = read();
    await call.attach('AccountingSettings', 'AccountingSettings');
    let changed = false;
    for (const f of SWITCHES) {
      const value = input[f];
      if (value !== undefined && before[f] !== value) {
        await settings.set(f, value);
        changed = true;
      }
    }
    for (const [f, name] of Object.entries(accounts)) {
      if (before[f] !== name) {
        await settings.set(f, name);
        changed = true;
      }
    }
    if (input.gstin !== undefined) {
      const gstin =
        input.gstin === null ? null : input.gstin.trim().toUpperCase();
      if ((before.gstin ?? null) !== gstin) {
        await settings.set('gstin', gstin);
        changed = true;
        // A Single's field set to null keeps its stored row: delete it.
        if (gstin === null) {
          await fyo.db.delete('AccountingSettings', 'gstin');
        }
      }
    }
    if (ein !== undefined && (before.ein ?? null) !== ein) {
      await settings.set('taxId', ein);
      changed = true;
      // A Single's field set to null keeps its stored row: delete it.
      if (ein === null) await fyo.db.delete('AccountingSettings', 'taxId');
    }
    if (
      taxCode !== undefined &&
      taxField &&
      (before.taxCode ?? null) !== taxCode
    ) {
      await settings.set(taxField, taxCode);
      changed = true;
      if (taxCode === null) await fyo.db.delete('AccountingSettings', taxField);
    }
    // #52: the default export type (null deletes the Single's row, as for
    // the GSTIN) and the LUTs, replaced as a list.
    if (
      input.defaultExportType !== undefined &&
      (before.defaultExportType ?? null) !== input.defaultExportType
    ) {
      await settings.set('defaultExportType', input.defaultExportType);
      changed = true;
      if (input.defaultExportType === null) {
        await fyo.db.delete('AccountingSettings', 'defaultExportType');
      }
    }
    if (
      luts !== undefined &&
      JSON.stringify(before.exportLuts) !== JSON.stringify(luts)
    ) {
      // Doc.set on a table appends: empty it first.
      for (
        let i = ((settings.exportLuts as Doc[]) ?? []).length - 1;
        i >= 0;
        i--
      )
        await settings.remove('exportLuts', i);
      for (const l of luts)
        await settings.append('exportLuts', {
          arn: l.arn,
          fromDate: dateFromISO(l.fromDate),
          toDate: dateFromISO(l.toDate),
        });
      changed = true;
    }
    for (const f of TERM_FIELDS) {
      const value = input[f];
      if (value === undefined) continue;
      const days = value || null;
      if (before[f] !== days) {
        await settings.set(f, days ?? 0);
        changed = true;
      }
    }
    // #45: a change of settings is audited (SettingChanged), as the other
    // settings tools are.
    let auditRecord: string | null = null;
    if (changed)
      auditRecord = await withDbTransaction(fyo, async () => {
        await settings.sync();
        return recordConfigAudit(fyo, {
          tool: 'update_accounting_settings',
          kind: 'SettingChanged',
          key: call.key,
          agentId: input.agentId,
          reason: input.reason,
          targetType: 'AccountingSettings',
          targetName: 'AccountingSettings',
          before,
          after: read(),
        });
      });

    return {
      result: { before, after: read(), auditRecord },
      reference: {
        schemaName: 'AccountingSettings',
        name: 'AccountingSettings',
      },
    };
  },
};
