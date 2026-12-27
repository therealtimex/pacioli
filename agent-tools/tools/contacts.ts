/**
 * Addresses and contact details (#10): a party's (Party.email, Party.phone,
 * Party.address) and the company's as documents print them (PrintSettings:
 * email, phone, address; the setup wizard's own source for the printed
 * header). AccountingSettings.email is left alone: it is the user the app
 * signs in as (setup/initialization.ts), not a contact.
 *
 * A recorded configuration change, no approval, as for the chart (#7): an
 * address never reaches the ledger. Since #50, though, a draft invoice's
 * posting content carries the party's and the company's address (models/
 * baseModels/Invoice/addressSnapshot.ts), so a change here makes the
 * approvals of that party's (or, for the company, every) approved, unposted
 * invoice stale: they are approved again with the new address. A posted
 * invoice keeps the address it was posted with. Each change leaves the AgentToolCall row
 * and an insert-only AuditRecord (ContactChanged) with the contact before and
 * after, written in the same transaction as the change.
 *
 * An address is given whole and replaces the current one: optional lines left
 * out are cleared, never kept from before. The party's or company's own
 * Address record is updated in place; one also linked from another party, the
 * company or a lead is left as it is and a new record is made, so a change
 * never moves someone else's address.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { codeStateMap } from 'regional/in';
import { getCountryInfo } from 'utils/misc';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import { formatAddress } from '../addressFormat';
import { fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { customerExemption } from '../taxExemption';
import { ReadTool, WriteTool } from '../types';

const ADDRESS = ModelNameEnum.Address as string;
const PARTY = ModelNameEnum.Party as string;
const PRINT_SETTINGS = ModelNameEnum.PrintSettings as string;
const LEAD = 'Lead';

const ADDRESS_FIELDS = [
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
] as const;
type AddressField = typeof ADDRESS_FIELDS[number];

export interface AddressOut {
  /** The Address record's name. */
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  /** The lines in the country's postal order, the country last (#6 prints them). */
  lines: string[];
  /** The same as one string, the lines joined with ", ". */
  formatted: string;
  /** The order used: the country's ISO code, `jp-local`, `cn-local`, `kr-local`, or `default`. */
  format: string;
}

export interface ContactOut {
  email: string | null;
  phone: string | null;
  address: AddressOut | null;
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

async function addressOf(
  fyo: Fyo,
  name: string | null
): Promise<AddressOut | null> {
  if (!name || !(await fyo.db.exists(ADDRESS, name))) return null;
  const row = (await fyo.db.get(ADDRESS, name)) as Record<string, unknown>;
  const fields = Object.fromEntries(
    ADDRESS_FIELDS.map((f) => [f, str(row[f])])
  ) as Record<AddressField, string | null>;
  return { name, ...fields, ...formatAddress(fields) };
}

async function printSettings(fyo: Fyo): Promise<Record<string, string | null>> {
  const values = await fyo.db.getSingleValues(
    ...['companyName', 'email', 'phone', 'address'].map((fieldname) => ({
      fieldname,
      parent: PRINT_SETTINGS,
    }))
  );
  const out: Record<string, string | null> = {
    companyName: null,
    email: null,
    phone: null,
    address: null,
  };
  for (const v of values) out[v.fieldname] = str(v.value);
  return out;
}

/** A party's contact details, or NOT_FOUND on `field`. */
export async function partyContact(
  fyo: Fyo,
  party: string,
  field = 'party'
): Promise<ContactOut & { party: string; role: string | null }> {
  if (!(await fyo.db.exists(PARTY, party))) {
    throw fieldError(field, `Party "${party}" does not exist`, 'NOT_FOUND');
  }
  const row = (await fyo.db.get(PARTY, party)) as Record<string, unknown>;
  return {
    party,
    role: str(row.role),
    email: str(row.email),
    phone: str(row.phone),
    address: await addressOf(fyo, str(row.address)),
  };
}

/** The company's contact details as documents print them (PrintSettings). */
export async function companyContact(
  fyo: Fyo
): Promise<ContactOut & { companyName: string | null }> {
  const ps = await printSettings(fyo);
  const companyName =
    ps.companyName ??
    str(
      (
        await fyo.db.getSingleValues({
          fieldname: 'companyName',
          parent: ModelNameEnum.AccountingSettings,
        })
      )[0]?.value
    );
  return {
    companyName,
    email: ps.email,
    phone: ps.phone,
    address: await addressOf(fyo, ps.address),
  };
}

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 ().\-/]*$/;

const addressInput = s.object(
  {
    addressLine1: s.string({ max: 200 }),
    addressLine2: s.optional(s.string({ max: 200 })),
    city: s.string({ max: 100, description: 'City or town.' }),
    state: s.optional(
      s.string({
        max: 100,
        description:
          'State or province. For India, one of the state names the app lists (e.g. "Karnataka").',
      })
    ),
    postalCode: s.optional(s.string({ max: 20 })),
    country: s.string({
      max: 100,
      description:
        'The country\'s name as the app lists it, e.g. "India", "United States", "Japan", "Vietnam".',
    }),
  },
  'The whole address. It replaces the current one: optional lines left out are cleared.'
);
type AddressIn = InferShape<typeof addressInput.shape>;

export const contactFields = {
  email: s.optional(
    s.nullable(
      s.string({
        max: 200,
        pattern: EMAIL,
        patternHint: 'must be an email address, e.g. accounts@example.com',
      }),
      'Omit to keep; null to clear.'
    )
  ),
  phone: s.optional(
    s.nullable(
      s.string({
        max: 100,
        pattern: PHONE,
        patternHint:
          'must be a phone number: digits, spaces and ( ) . - /, optionally starting with +',
      }),
      'Omit to keep; null to clear.'
    )
  ),
  address: s.optional(
    s.nullable(addressInput, 'Omit to keep; null to remove the address.')
  ),
};
export type ContactIn = {
  email?: string | null;
  phone?: string | null;
  address?: AddressIn | null;
};

function requireSomething(input: ContactIn) {
  if (
    input.email === undefined &&
    input.phone === undefined &&
    input.address === undefined
  ) {
    throw fieldError(
      'email',
      'nothing to change: give at least one of email, phone or address'
    );
  }
}

/** The country and (for India) the state the core accepts, named on the field. */
function checkAddress(a: AddressIn) {
  const countries = Object.keys(getCountryInfo());
  if (!countries.includes(a.country)) {
    const near = countries.find(
      (c) => c.toLowerCase() === a.country.toLowerCase()
    );
    throw fieldError(
      'address.country',
      near
        ? `unknown country "${a.country}"; did you mean "${near}"?`
        : `unknown country "${a.country}"; give the country's name as the app lists it, e.g. "India", "United States"`
    );
  }
  if (a.country === 'India' && a.state !== undefined) {
    const states = Object.values(codeStateMap);
    if (!states.includes(a.state)) {
      const near = states.find(
        (st) => st.toLowerCase() === a.state?.toLowerCase()
      );
      throw fieldError(
        'address.state',
        near
          ? `unknown Indian state "${a.state}"; did you mean "${near}"?`
          : `unknown Indian state "${a.state}"; give the state's name, e.g. "Karnataka", "Maharashtra"`
      );
    }
  }
}

const normalized = (a: AddressIn): Record<AddressField, string | null> => ({
  addressLine1: a.addressLine1,
  addressLine2: a.addressLine2 ?? null,
  city: a.city,
  state: a.state ?? null,
  postalCode: a.postalCode ?? null,
  country: a.country,
});

const sameAddress = (
  current: AddressOut | null,
  next: Record<AddressField, string | null>
) => !!current && ADDRESS_FIELDS.every((f) => current[f] === next[f]);

/* ------------------------------------------------------------------ */
/* Applying a change                                                   */
/* ------------------------------------------------------------------ */

type Owner = { kind: 'party'; name: string } | { kind: 'company' };

/** Who else links this Address record (other than `owner`). */
async function otherLinks(
  fyo: Fyo,
  address: string,
  owner: Owner
): Promise<string[]> {
  const others: string[] = [];
  const parties = (await fyo.db.getAllRaw(PARTY, {
    fields: ['name'],
    filters: { address },
  })) as { name: string }[];
  for (const p of parties) {
    if (owner.kind === 'party' && p.name === owner.name) continue;
    others.push(`Party "${p.name}"`);
  }
  if (owner.kind !== 'company') {
    const ps = await printSettings(fyo);
    if (ps.address === address) others.push('the company (PrintSettings)');
  }
  if (fyo.schemaMap[LEAD]) {
    const leads = (await fyo.db.getAllRaw(LEAD, {
      fields: ['name'],
      filters: { address },
    })) as { name: string }[];
    for (const l of leads) others.push(`Lead "${l.name}"`);
  }
  return others;
}

async function freeAddressName(fyo: Fyo, base: string): Promise<string> {
  const stem = base.slice(0, 180);
  for (let i = 1; ; i++) {
    const name = i === 1 ? stem : `${stem} ${i}`;
    if (!(await fyo.db.exists(ADDRESS, name))) return name;
  }
}

/**
 * Writes the address and returns the Address record to link. The current one
 * is updated in place when only this owner links it; otherwise a new one.
 */
async function writeAddress(
  fyo: Fyo,
  owner: Owner,
  current: string | null,
  next: Record<AddressField, string | null>,
  baseName: string
): Promise<string> {
  let doc: Doc;
  if (current && !(await otherLinks(fyo, current, owner)).length) {
    doc = await fyo.doc.getDoc(ADDRESS, current, { skipDocumentCache: true });
  } else {
    doc = fyo.doc.getNewDoc(ADDRESS, {
      name: await freeAddressName(fyo, baseName),
    });
  }
  for (const f of ADDRESS_FIELDS) {
    await doc.set(f, next[f]);
  }
  await doc.sync();
  return doc.name as string;
}

function changedFields(before: ContactOut, after: ContactOut): string[] {
  const out: string[] = [];
  if (before.email !== after.email) out.push('email');
  if (before.phone !== after.phone) out.push('phone');
  const a = before.address;
  const b = after.address;
  if (!!a !== !!b || (a && b && (a.name !== b.name || !sameAddress(a, b)))) {
    out.push('address');
  }
  return out;
}

const forAudit = (c: ContactOut) => ({
  email: c.email,
  phone: c.phone,
  address: c.address,
});

/* ------------------------------------------------------------------ */
/* get_contacts                                                        */
/* ------------------------------------------------------------------ */

const getInput = s.object({
  party: s.optional(
    s.string({
      max: 200,
      description:
        "A party's name: its contact details as well as the company's.",
    })
  ),
});

export async function contactsView(fyo: Fyo, party?: string) {
  const company = await companyContact(fyo);
  if (party === undefined) return { company };
  const its = await partyContact(fyo, party);
  // Issue 407: a US customer's sales tax exemption; null: not exempt.
  const isUsCustomer =
    fyo.getField(PARTY, 'salesTaxExempt') &&
    ['Customer', 'Both'].includes(its.role ?? '');
  return {
    company,
    party: {
      ...its,
      ...(isUsCustomer
        ? { taxExemption: await customerExemption(fyo, party) }
        : {}),
    },
  };
}

export const getContactsTool: ReadTool = {
  name: 'get_contacts',
  kind: 'read',
  description:
    "Read the company's contact details as documents print them (email, phone, address) and, with `party`, a customer's or supplier's. An address comes as its fields plus `lines` (in the country's postal order, the country last, as documents print it) and `formatted`, the same as one string. A US company's customer also has `taxExemption` { certificate }, null when not exempt from sales tax (set_party_sales_tax_exemption). Unknown party: NOT_FOUND on party.",
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return contactsView(ctx.fyo, input.party);
  },
};

/* ------------------------------------------------------------------ */
/* set_party_contact                                                   */
/* ------------------------------------------------------------------ */

const partyInput = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: "The party's name." }),
  ...contactFields,
});

type Who = { agentId: string; reason: string };

async function partyResult(
  fyo: Fyo,
  party: string,
  extra: { changed: string[]; auditRecord: string | null }
) {
  return { ...(await partyContact(fyo, party)), ...extra };
}

export const setPartyContactTool: WriteTool = {
  name: 'set_party_contact',
  kind: 'write',
  description:
    "Add or change a customer's or supplier's email, phone and address (a recorded configuration change, no approval: it never touches the ledger). Since #50 an invoice signs the addresses it posts with, so an approved, unposted invoice of this party goes stale and must be approved again; posted invoices keep the address they were posted with. Omit a field to keep it, or give null to clear it. An address is given whole and replaces the current one (optional lines left out are cleared); the party's own Address record is updated, and one shared with another party or the company is left alone and a new one made. Invoices show the party's current contact (the document view's `contacts`). Refusals name the field: unknown party NOT_FOUND on party; a bad email or phone, an unknown country or Indian state VALIDATION_ERROR. The same values again: changed [] and no record. Leaves an AuditRecord (ContactChanged) with before and after.",
  input: partyInput,
  async run(ctx, input: InferShape<typeof partyInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === PARTY &&
      (await fyo.db.exists(PARTY, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const done = await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord);
      return {
        result: await partyResult(fyo, call.reference.name, {
          changed: done
            ? changedFromAudit(await auditAfter(fyo, auditRecord))
            : [],
          auditRecord: done ? auditRecord : null,
        }),
        reference: call.reference,
      };
    }
    requireSomething(input);
    if (input.address) checkAddress(input.address);
    const before = await partyContact(fyo, input.party);
    const reference = { schemaName: PARTY, name: before.party };
    const next = input.address ? normalized(input.address) : null;

    const noChange =
      (input.email === undefined || input.email === before.email) &&
      (input.phone === undefined || input.phone === before.phone) &&
      (input.address === undefined ||
        (input.address === null
          ? before.address === null
          : sameAddress(before.address, next!)));
    if (noChange) {
      return {
        result: await partyResult(fyo, before.party, {
          changed: [],
          auditRecord: null,
        }),
        reference,
      };
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      const party = await loadDoc(fyo, PARTY, before.party, 'party');
      if (input.email !== undefined) await party.set('email', input.email);
      if (input.phone !== undefined) await party.set('phone', input.phone);
      if (input.address === null) {
        await party.set('address', null);
      } else if (next && !sameAddress(before.address, next)) {
        const address = await writeAddress(
          fyo,
          { kind: 'party', name: before.party },
          before.address?.name ?? null,
          next,
          `${before.party} address`
        );
        await party.set('address', address);
      }
      await party.sync();
      const after = await partyContact(fyo, before.party);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_party_contact',
        kind: 'ContactChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: PARTY,
        targetName: before.party,
        before: forAudit(before),
        after: forAudit(after),
      });
      await call.attach(PARTY, before.party);
      return record;
    });
    const after = await partyContact(fyo, before.party);
    return {
      result: {
        ...after,
        changed: changedFields(before, after),
        auditRecord,
      },
      reference,
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_company_contact                                                 */
/* ------------------------------------------------------------------ */

const companyInput = s.object({
  ...writeFields,
  ...contactFields,
});

async function companyResult(
  fyo: Fyo,
  extra: { changed: string[]; auditRecord: string | null }
) {
  return { ...(await companyContact(fyo)), ...extra };
}

export const setCompanyContactTool: WriteTool = {
  name: 'set_company_contact',
  kind: 'write',
  description:
    "Add or change the company's email, phone and address as documents print them (Print Settings; a recorded configuration change, no approval). Since #50 every approved, unposted invoice signs the company's address, so each goes stale and must be approved again; posted invoices keep the address they were posted with. Omit a field to keep it, or give null to clear it. An address is given whole and replaces the current one (optional lines left out are cleared). The sign-in email (Accounting Settings) is not changed. Refusals name the field: a bad email or phone, an unknown country or Indian state VALIDATION_ERROR. The same values again: changed [] and no record. Leaves an AuditRecord (ContactChanged) with before and after.",
  input: companyInput,
  async run(ctx, input: InferShape<typeof companyInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === PRINT_SETTINGS) {
      const auditRecord = configAuditName(call.key, PRINT_SETTINGS);
      const done = await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord);
      return {
        result: await companyResult(fyo, {
          changed: done
            ? changedFromAudit(await auditAfter(fyo, auditRecord))
            : [],
          auditRecord: done ? auditRecord : null,
        }),
        reference: call.reference,
      };
    }
    const reference = { schemaName: PRINT_SETTINGS, name: PRINT_SETTINGS };
    const done = await writeCompanyContact(fyo, input, async (before, after) => {
      const record = await recordConfigAudit(fyo, {
        tool: 'set_company_contact',
        kind: 'ContactChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: PRINT_SETTINGS,
        targetName: PRINT_SETTINGS,
        before: forAudit(before),
        after: forAudit(after),
      });
      await call.attach(PRINT_SETTINGS, PRINT_SETTINGS);
      return record;
    });
    return {
      result: {
        ...done.after,
        changed: done.changed,
        auditRecord: done.recordId,
      },
      reference,
    };
  },
};

/**
 * Task set1 (#129): the company's contact write, one for the agent
 * (set_company_contact, an AuditRecord) and the owner (POST
 * /api/approvals/settings companyContact, an ApproverAction), so both
 * change the same values the same way. `record` writes the caller's record
 * in the same transaction and returns its id.
 *
 * Nothing else happens here, on purpose: approved, unposted invoices sign
 * the company's address (and, in Vietnam with e-invoicing on, its email)
 * in their posting content, so the change makes their approvals stale by
 * the content rule the gate already applies (agent-tools/approvals.ts).
 * companyChangeLapses (agent-tools/companyProfile.ts) counts them first.
 */
export async function writeCompanyContact(
  fyo: Fyo,
  input: ContactIn,
  record: (
    before: ContactOut,
    after: ContactOut
  ) => Promise<string>
): Promise<{
  before: ContactOut & { companyName: string | null };
  after: ContactOut & { companyName: string | null };
  changed: string[];
  recordId: string | null;
}> {
  requireSomething(input);
  if (input.address) checkAddress(input.address);
  const before = await companyContact(fyo);
  const next = input.address ? normalized(input.address) : null;

  const noChange =
    (input.email === undefined || input.email === before.email) &&
    (input.phone === undefined || input.phone === before.phone) &&
    (input.address === undefined ||
      (input.address === null
        ? before.address === null
        : sameAddress(before.address, next!)));
  if (noChange) return { before, after: before, changed: [], recordId: null };

  const recordId = await withDbTransaction(fyo, async () => {
    // The cached single, so fyo.singles.PrintSettings follows the change
    // (a rollback empties the cache: models/dbTransaction).
    const ps = await fyo.doc.getDoc(PRINT_SETTINGS);
    if (input.email !== undefined) await ps.set('email', input.email);
    if (input.phone !== undefined) await ps.set('phone', input.phone);
    if (input.address === null) {
      await ps.set('address', null);
    } else if (next && !sameAddress(before.address, next)) {
      const address = await writeAddress(
        fyo,
        { kind: 'company' },
        before.address?.name ?? null,
        next,
        `${before.companyName ?? 'Company'} company address`
      );
      await ps.set('address', address);
    }
    await ps.sync();
    // 91b v3 (Product/UX S4): a Single's set(null) + sync leaves the
    // stored row, so null answered and changed nothing: delete it.
    for (const field of ['email', 'phone', 'address'] as const)
      if (input[field] === null) await fyo.db.delete(PRINT_SETTINGS, field);
    return record(before, await companyContact(fyo));
  });
  const after = await companyContact(fyo);
  return { before, after, changed: changedFields(before, after), recordId };
}

/* ------------------------------------------------------------------ */
/* Resume helpers                                                      */
/* ------------------------------------------------------------------ */

async function auditAfter(fyo: Fyo, auditRecord: string) {
  const row = (await fyo.db.get(ModelNameEnum.AuditRecord, auditRecord)) as {
    before?: string;
    after?: string;
  };
  const parse = (v?: string) =>
    (v ? (JSON.parse(v) as ContactOut | null) : null) ?? {
      email: null,
      phone: null,
      address: null,
    };
  return { before: parse(row.before), after: parse(row.after) };
}

function changedFromAudit(a: { before: ContactOut; after: ContactOut }) {
  return changedFields(a.before, a.after);
}

/** A party's or the company's change history, oldest first. */
export async function contactHistory(fyo: Fyo, party?: string) {
  return party === undefined
    ? configAuditsFor(fyo, PRINT_SETTINGS, PRINT_SETTINGS)
    : configAuditsFor(fyo, PARTY, party);
}
