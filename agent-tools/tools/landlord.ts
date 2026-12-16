/**
 * Pacioli (#139, task hh5): the property master and lease register, for
 * agents (master data: no approval, an AuditRecord each), and a Vietnamese
 * individual landlord's 01/BĐS preview (read-only). The owner's choices for
 * a year (filing once or twice, the allowance spread) are set on the
 * approver surface; no agent tool sets them.
 */
import { companyToday } from 'models/companyTimeZone';
import { fieldError } from '../errors';
import { landlordTax } from '../landlordTax';
import {
  createLease,
  createRentalProperty,
  LEASE,
  leaseRow,
  leaseView,
  listLeaseRows,
  listPropertyRows,
  PROPERTY_TYPES,
  propertyRow,
  RENTAL_PROPERTY,
  TENANT_KINDS,
  updateLease,
  updateRentalProperty,
} from '../rentalProperties';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const PREVIEW =
  'Pacioli files nothing, and never prepares personal returns (#132).';

const daysRow = s.object({
  year: s.int({ min: 1900, max: 2200, description: 'The calendar year.' }),
  rentedDays: s.optional(
    s.int({ min: 0, max: 366, description: 'Days rented at a fair rent.' })
  ),
  personalUseDays: s.optional(
    s.int({ min: 0, max: 366, description: 'Days of personal use.' })
  ),
});

const propertyFields = {
  address: s.string({
    max: 300,
    description:
      'The street and number (Vietnam: 01/BK-BĐS [04], "Số nhà, đường phố/xóm/ấp/thôn").',
  }),
  ward: s.nullable(
    s.string({
      max: 140,
      description:
        'Vietnam: the xã/phường/đặc khu (01/BK-BĐS [05]); elsewhere the city.',
    })
  ),
  province: s.string({
    max: 140,
    description:
      'Vietnam: the tỉnh/thành phố (01/BK-BĐS [06]); the United States: the state.',
  }),
  countryCode: s.nullable(
    s.string({
      max: 2,
      description: "Two letters; default: the company's country.",
    })
  ),
  propertyType: s.enum(
    PROPERTY_TYPES,
    'house; apartment (or several homes); shortTerm (short stays, homestay, lodging: refused in a Vietnamese landlord company, a business not a lease); commercial (shop, office, warehouse); land; other.'
  ),
  ownerShare: s.nullable(
    s.string({
      max: 9,
      description:
        "The owner's share of the property in %, more than 0 and at most 100, as a decimal string (\"50\"); default 100. In Vietnam the rent counted is the owner's share (Pacioli's reading, VN-Q6 d).",
    })
  ),
  days: s.nullable(
    s.array(daysRow, {
      max: 50,
      description:
        'Per year, the days rented and of personal use (US Schedule E, Japan); not read in Vietnam. Replaces the whole table; null clears it.',
    })
  ),
};

const createPropertyInput = s.object({
  ...writeFields,
  name: s.string({
    min: 1,
    max: 140,
    description: 'The property’s name, unique ("Nhà 12 Lê Lợi").',
  }),
  address: propertyFields.address,
  ward: s.optional(propertyFields.ward),
  province: propertyFields.province,
  countryCode: s.optional(propertyFields.countryCode),
  propertyType: propertyFields.propertyType,
  ownerShare: s.optional(propertyFields.ownerShare),
  days: s.optional(propertyFields.days),
});

const audit = (
  tool: string,
  input: { agentId: string; reason: string },
  key: string
) => ({ tool, key, agentId: input.agentId, reason: input.reason });

export const createRentalPropertyTool: WriteTool = {
  name: 'create_rental_property',
  kind: 'write',
  description:
    "#139: record a property that is let (the property master, any country; Vietnam's landlords first, US Schedule E later): name, address, ward/city, province/state, propertyType, the owner's share (%, default 100) and per-year days. Master data: no approval; leaves an AuditRecord (RentalPropertyAdded). Refused: a name that exists (CONFLICT); in a Vietnamese landlord company, shortTerm (lodging is a business, not a lease: use a household business; reason LODGING_NOT_A_LEASE, with words in en/vi/pl).",
  input: createPropertyInput,
  async run(ctx, input: InferShape<typeof createPropertyInput.shape>, call) {
    if (
      call.reference?.schemaName === RENTAL_PROPERTY &&
      call.reference.name === input.name.trim()
    )
      return {
        result: { property: await propertyRow(ctx.fyo, input.name.trim()) },
        reference: call.reference,
      };
    const out = await createRentalProperty(
      ctx.fyo,
      input,
      audit('create_rental_property', input, call.key)
    );
    await call.attach(RENTAL_PROPERTY, out.property.name);
    return {
      result: out,
      reference: { schemaName: RENTAL_PROPERTY, name: out.property.name },
    };
  },
};

const updatePropertyInput = s.object({
  ...writeFields,
  name: s.string({ min: 1, max: 140, description: 'The property’s name.' }),
  address: s.optional(propertyFields.address),
  ward: s.optional(propertyFields.ward),
  province: s.optional(propertyFields.province),
  countryCode: s.optional(propertyFields.countryCode),
  propertyType: s.optional(propertyFields.propertyType),
  ownerShare: s.optional(propertyFields.ownerShare),
  days: s.optional(propertyFields.days),
  disabled: s.optional(
    s.boolean(
      'A property no longer let; its leases stay, new ones are refused.'
    )
  ),
});

export const updateRentalPropertyTool: WriteTool = {
  name: 'update_rental_property',
  kind: 'write',
  description:
    "#139: change a property's address, ward, province, countryCode, propertyType, ownerShare (null: 100), days (the whole table; null clears it) or disabled; nothing else. Master data: no approval; leaves an AuditRecord (RentalPropertyChanged) with before and after (none when nothing changed). In a Vietnamese landlord company shortTerm is refused (lodging, LODGING_NOT_A_LEASE).",
  input: updatePropertyInput,
  async run(ctx, input: InferShape<typeof updatePropertyInput.shape>, call) {
    const out = await updateRentalProperty(
      ctx.fyo,
      input,
      audit('update_rental_property', input, call.key)
    );
    return {
      result: out,
      reference: { schemaName: RENTAL_PROPERTY, name: out.property.name },
    };
  },
};

export const listRentalPropertiesTool: ReadTool = {
  name: 'list_rental_properties',
  kind: 'read',
  description:
    "#139: every property in the property master (name, address, ward, province, countryCode, propertyType, ownerShare, days, disabled), with its leases' names.",
  input: s.object({}),
  async run(ctx) {
    const leases = await listLeaseRows(ctx.fyo);
    return {
      properties: (await listPropertyRows(ctx.fyo)).map((p) => ({
        ...p,
        leases: leases.filter((l) => l.property === p.name).map((l) => l.name),
      })),
    };
  },
};

const money = (description: string) => s.money({ description });

const leaseFields = {
  property: s.string({
    min: 1,
    max: 140,
    description: 'The property (create_rental_property).',
  }),
  tenant: s.string({
    min: 1,
    max: 140,
    description: 'The tenant: a Party that is a customer.',
  }),
  tenantKind: s.enum(
    TENANT_KINDS,
    'organization or individual. Only an organization can file the tax for the landlord (Decree 68/2026 Art. 8(3)(đ)).'
  ),
  fromDate: s.date('The lease’s first day (YYYY-MM-DD).'),
  toDate: s.date('The lease’s last day (YYYY-MM-DD).'),
  rent: s.money({
    positive: true,
    description: "The rent due each period, in the company's currency.",
  }),
  rentEvery: s.int({
    min: 1,
    max: 120,
    description:
      'Months between rent payments: 1 monthly, 3 quarterly, 12 yearly; more than 12 is rent paid in advance for several years (one period of that many months).',
  }),
  spreadPrepaid: s.boolean(
    'For rent paid for several years (rentEvery over 12): true (default) spreads it by days over the years it covers; false takes it when due (Decree 68/2026 Art. 5(2)(đ)). The owner’s choice.'
  ),
  contractValue: s.nullable(
    money(
      'The lease’s total value (01/BK-BĐS [07]); default: the schedule’s total.'
    )
  ),
  tenantFiles: s.boolean(
    'Vietnam: the lease says the organization tenant declares and pays the tax for the landlord (Decree 68/2026 Art. 8(3)(đ)); such a lease is never on the landlord’s 01/BĐS.'
  ),
  contractAllowance: s.nullable(
    money(
      'With tenantFiles: the amount a year the lease says is deducted from the rent for PIT (Decree 68/2026 Art. 4(4)(b)); the tenant-filed leases’ amounts add up to at most 1 billion a year.'
    )
  ),
  deposit: s.nullable(
    money(
      'The deposit held: not revenue (Pacioli’s default, VN-Q6 b). A deposit kept under the lease is added as compensation (add_lease_compensation).'
    )
  ),
  notes: s.nullable(s.string({ max: 2000, description: 'Free text.' })),
};

const createLeaseInput = s.object({
  ...writeFields,
  property: leaseFields.property,
  tenant: leaseFields.tenant,
  tenantKind: leaseFields.tenantKind,
  fromDate: leaseFields.fromDate,
  toDate: leaseFields.toDate,
  rent: leaseFields.rent,
  rentEvery: leaseFields.rentEvery,
  spreadPrepaid: s.optional(leaseFields.spreadPrepaid),
  contractValue: s.optional(leaseFields.contractValue),
  tenantFiles: s.optional(leaseFields.tenantFiles),
  contractAllowance: s.optional(leaseFields.contractAllowance),
  deposit: s.optional(leaseFields.deposit),
  notes: s.optional(leaseFields.notes),
  lodging: s.optional(
    s.boolean(
      'true when the letting is short stays (homestay, guest rooms, by the night): refused in a Vietnamese landlord company (a business, not a lease).'
    )
  ),
});

const LEASE_REFUSALS =
  'Refused: a property or tenant that does not exist, a tenant that is not a customer, a disabled property, toDate before fromDate; tenantFiles with an individual tenant (INDIVIDUAL_TENANT_CANNOT_FILE: an individual tenant can’t file for you); contractAllowance without tenantFiles; in a Vietnamese landlord company, lodging (a shortTerm property or lodging: true; LODGING_NOT_A_LEASE: a business, not a lease, use a household business) and tenant-filed contract allowances over 1 billion in a year (ALLOWANCE_OVER_LIMIT). Refusals carry `words` in en/vi/pl.';

export const createLeaseTool: WriteTool = {
  name: 'create_lease',
  kind: 'write',
  description: `#139: record a lease (any country): property, tenant (a customer) and tenantKind, the term, the rent due each period and every how many months (rentEvery; over 12 is rent paid for several years, spread by days or not: spreadPrepaid), the contract value, whether the organization tenant files the tax for the landlord (tenantFiles, Vietnam) with the yearly amount its contract deducts (contractAllowance), the deposit (not revenue). Master data: no approval; leaves an AuditRecord (LeaseAdded). Returns the lease with its schedule's total. ${LEASE_REFUSALS}`,
  input: createLeaseInput,
  async run(ctx, input: InferShape<typeof createLeaseInput.shape>, call) {
    if (call.reference?.schemaName === LEASE)
      return {
        result: {
          lease: leaseView(
            ctx.fyo,
            await leaseRow(ctx.fyo, call.reference.name)
          ),
        },
        reference: call.reference,
      };
    const out = await createLease(
      ctx.fyo,
      input,
      audit('create_lease', input, call.key)
    );
    await call.attach(LEASE, out.lease.name);
    return {
      result: {
        lease: leaseView(ctx.fyo, out.lease),
        auditRecord: out.auditRecord,
      },
      reference: { schemaName: LEASE, name: out.lease.name },
    };
  },
};

const leaseName = s.string({
  min: 1,
  max: 140,
  description: 'The lease (its number, from create_lease or list_leases).',
});

const updateLeaseInput = s.object({
  ...writeFields,
  lease: leaseName,
  property: s.optional(leaseFields.property),
  tenant: s.optional(leaseFields.tenant),
  tenantKind: s.optional(leaseFields.tenantKind),
  fromDate: s.optional(leaseFields.fromDate),
  toDate: s.optional(leaseFields.toDate),
  rent: s.optional(leaseFields.rent),
  rentEvery: s.optional(leaseFields.rentEvery),
  spreadPrepaid: s.optional(leaseFields.spreadPrepaid),
  contractValue: s.optional(leaseFields.contractValue),
  tenantFiles: s.optional(leaseFields.tenantFiles),
  contractAllowance: s.optional(leaseFields.contractAllowance),
  deposit: s.optional(leaseFields.deposit),
  notes: s.optional(leaseFields.notes),
});

export const updateLeaseTool: WriteTool = {
  name: 'update_lease',
  kind: 'write',
  description: `#139: change a lease's fields (as create_lease; null clears contractValue, contractAllowance, deposit, notes). The whole lease is checked again. Master data: no approval; leaves an AuditRecord (LeaseChanged) with before and after (none when nothing changed). ${LEASE_REFUSALS}`,
  input: updateLeaseInput,
  async run(ctx, input: InferShape<typeof updateLeaseInput.shape>, call) {
    const { lease, ...rest } = input;
    const out = await updateLease(
      ctx.fyo,
      lease,
      rest,
      audit('update_lease', input, call.key)
    );
    return {
      result: { ...out, lease: leaseView(ctx.fyo, out.lease) },
      reference: { schemaName: LEASE, name: lease },
    };
  },
};

const endLeaseInput = s.object({
  ...writeFields,
  lease: leaseName,
  toDate: s.date(
    'The lease’s new last day (YYYY-MM-DD), on or after its first.'
  ),
});

export const endLeaseTool: WriteTool = {
  name: 'end_lease',
  kind: 'write',
  description:
    "#139: end a lease on a day (sets its toDate; a last period cut short counts pro rata by days, Pacioli's default, VN-Q6 g). Master data: no approval; leaves an AuditRecord (LeaseChanged).",
  input: endLeaseInput,
  async run(ctx, input: InferShape<typeof endLeaseInput.shape>, call) {
    const out = await updateLease(
      ctx.fyo,
      input.lease,
      { toDate: input.toDate },
      audit('end_lease', input, call.key)
    );
    return {
      result: { ...out, lease: leaseView(ctx.fyo, out.lease) },
      reference: { schemaName: LEASE, name: input.lease },
    };
  },
};

const compensationInput = s.object({
  ...writeFields,
  lease: leaseName,
  date: s.date('The day it was received (YYYY-MM-DD).'),
  amount: s.money({
    positive: true,
    description: 'The amount received.',
  }),
  note: s.optional(
    s.nullable(s.string({ max: 300, description: 'What it was for.' }))
  ),
});

export const addLeaseCompensationTool: WriteTool = {
  name: 'add_lease_compensation',
  kind: 'write',
  description:
    "#139: record penalties or compensation the landlord received under a lease (01/BĐS [14], 01/BK-BĐS [11]: PIT 5%, no VAT), including a deposit kept. Between the lease's start and a year after its end. Master data: no approval; leaves an AuditRecord (LeaseChanged).",
  input: compensationInput,
  async run(ctx, input: InferShape<typeof compensationInput.shape>, call) {
    const out = await updateLease(
      ctx.fyo,
      input.lease,
      {},
      audit('add_lease_compensation', input, call.key),
      { date: input.date, amount: input.amount, note: input.note ?? null }
    );
    return {
      result: { ...out, lease: leaseView(ctx.fyo, out.lease) },
      reference: { schemaName: LEASE, name: input.lease },
    };
  },
};

const listLeasesInput = s.object({
  property: s.optional(
    s.string({ max: 140, description: 'Only this property’s leases.' })
  ),
  asOf: s.optional(s.date('Only leases in force on this day (YYYY-MM-DD).')),
});

export const listLeasesTool: ReadTool = {
  name: 'list_leases',
  kind: 'read',
  description:
    '#139: the lease register: each lease (property, tenant, tenantKind, term, rent, rentEvery, spreadPrepaid, contractValue and contractValueUsed, tenantFiles, contractAllowance, deposit, compensation, notes), by start. Filter by property or a day in force.',
  input: listLeasesInput,
  async run(ctx, input: InferShape<typeof listLeasesInput.shape>) {
    const rows = (await listLeaseRows(ctx.fyo)).filter(
      (l) =>
        (!input.property || l.property === input.property) &&
        (!input.asOf || (l.fromDate <= input.asOf && l.toDate >= input.asOf))
    );
    return { leases: rows.map((l) => leaseView(ctx.fyo, l)) };
  },
};

const taxInput = s.object({
  year: s.optional(
    s.int({
      min: 2000,
      max: 2100,
      description:
        "The calendar year (only 2026 and 2027); default: the company's today's.",
    })
  ),
  period: s.optional(
    s.enum(
      ['H1', 'H2', 'year'] as const,
      'H1 (the first half, due 31 July), H2 (the second half, due 31 January), or year (default; once a year, due 31 January).'
    )
  ),
});

export const getLandlordTaxTool: ReadTool = {
  name: 'get_landlord_tax',
  kind: 'read',
  description: `#139: a Vietnamese individual landlord's (organization type landlord) VAT and PIT on rent for a half-year or the year, a PREVIEW laid out as 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026), read from the signed texts in the Official Gazette (\`sources.kind\` primary): Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8, Decree 141/2026's 1 billion. Revenue is the rent due under each lease (the lease register, not the ledger), × the property's owner share. \`yearRevenue\` counts every lease, tenant-filed ones too; at 1 billion or less \`box\` is notice (revenue only, no tax, due 31/01 next year). Over it: \`lines\` [10] rent on the leases the landlord files for, [11] the allowance deducted, [12] VAT 5% of [10], [13] PIT 5% of [10]−[11], [14] compensation, [15] PIT 5% of it, [16]–[19]; \`appendix.rows\` one per own lease ([04]–[13]) and totals [14]–[22]; \`payments\` per province and ward (Decree 68 Art. 8(4)(d)); \`tenantFiled\`: leases the tenant files for, never on 01/BĐS (Art. 8(3)(đ)), with the tenant's figures; \`allowance\` (chosen or Pacioli's default: tenants' contract amounts first, then own leases by start; \`carriedToNext\` after the first half), \`filing\` (twice or once; default twice), \`due\`, \`notes\` and \`reading\` in en/vi/pl, \`checks\`. The owner chooses the filing and the spread on the approver surface (POST /api/approvals/settings landlordYear); no agent tool does. Refused: a year outside the table (YEAR_NOT_IN_TABLE) and a company that isn't a landlord (NOT_LANDLORD). Nothing is posted or filed. ${PREVIEW}`,
  input: taxInput,
  async run(ctx, input: InferShape<typeof taxInput.shape>) {
    const year =
      input.year ?? Number((await companyToday(ctx.fyo)).slice(0, 4));
    if (!Number.isInteger(year))
      throw fieldError('year', 'year is a calendar year, such as 2026.');
    return landlordTax(ctx.fyo, { year, period: input.period ?? 'year' });
  },
};
