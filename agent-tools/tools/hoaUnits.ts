/**
 * Pacioli #104 P3a (core-dev; plan-104 §P3a, Product/UX words-104 W5 and
 * words-p3a): a homeowners' association's units, their unit owners, each
 * unit's ledger, and the kind of association.
 *
 * Units and owners are master data: recorded configuration changes with
 * an AuditRecord, no approval. Named "property unit" because `create_unit`
 * and `list_units` are units of measure (#17).
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { activeUnitsOn, isoDay, ownerOn, unitOwners } from 'models/hoa/units';
import { receivableTie, unitLedger } from 'models/hoa/unitLedger';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';
import {
  ConfigAuditKind,
  configAuditName,
  recordConfigAudit,
} from '../auditLog';
import { AgentToolError, fieldError, toAgentToolError } from '../errors';
import { addDays, moneyToString } from '../money';
import type { Money } from 'pesa';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const UNIT = ModelNameEnum.PropertyUnit;
const SETTINGS = ModelNameEnum.HoaSettings;

export const KIND_LABELS = {
  condominium: 'Condominium management association',
  residential: 'Residential real estate management association',
} as const;

export async function assertAssociation(fyo: Fyo) {
  if ((await reportingPack(fyo)) !== US_HOA)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      "Units are for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
      { reason: 'NOT_AN_ASSOCIATION' }
    );
}

export interface PropertyUnitView {
  name: string;
  share: string | null;
  area: string | null;
  residential: boolean;
  disabled: boolean;
  unitOwners: { party: string; fromDate: string }[];
  /** The unit owner on the date asked (list_property_units `date`). */
  unitOwner: string | null;
}

/** core r138 (#104 P6): list_property_units' answer, GET /api/view/property-units. */
export interface PropertyUnitsAnswer {
  date: string;
  associationKind: 'condominium' | 'residential' | null;
  associationKindLabel: string | null;
  units: PropertyUnitView[];
  sharesTotal: string;
}

/** core r138 (#104 P6): get_unit_ledger's answer, GET /api/view/unit-ledger. */
export interface UnitLedgerViewLine {
  invoice: string;
  date: string;
  unitOwner: string;
  unitOwnerFrom: string | null;
  unitOwnerUntil: string | null;
  returnAgainst: string | null;
  billed: string;
  paid: string;
  outstanding: string;
}
export interface UnitLedgerTieView {
  words: string;
  account: string;
  unitsOutstanding: string;
  noUnitOutstanding: string;
  unappliedReceipts: string;
  balance: string;
  ties: boolean;
}
export interface UnitLedgerAnswer {
  unit: string;
  lines: UnitLedgerViewLine[];
  outstanding: string;
  tie: UnitLedgerTieView[];
}

async function unitView(
  fyo: Fyo,
  name: string,
  date: string
): Promise<PropertyUnitView | null> {
  const [row] = (await fyo.db.getAllRaw(UNIT, {
    fields: ['name', 'share', 'area', 'residential', 'disabled'],
    filters: { name },
    limit: 1,
  })) as Record<string, unknown>[];
  if (!row) return null;
  const owners = await unitOwners(fyo, name);
  const owner = ownerOn(owners, date);
  const num = (v: unknown, places: number) =>
    v === null || v === undefined || v === ''
      ? null
      : Number(v).toFixed(places);
  return {
    name,
    share: num(row.share, 4),
    area: num(row.area, 2),
    residential: Boolean(row.residential),
    disabled: Boolean(row.disabled),
    unitOwners: owners,
    unitOwner: owner,
  };
}

const today = () => isoDay(new Date());

/** 4250 → "4,250.00" (Product/UX words-p3a A4: figures the owner checks). */
const grouped = (m: Money) => {
  const [int, frac] = moneyToString(m).split('.');
  const neg = int.startsWith('-');
  const digits = (neg ? int.slice(1) : int).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ','
  );
  return `${neg ? '-' : ''}${digits}.${frac ?? '00'}`;
};

async function recorded(
  fyo: Fyo,
  args: {
    tool: string;
    kind: ConfigAuditKind;
    schemaName: string;
    name: string;
    key: string;
    agentId: string;
    reason: string;
    before: unknown;
    write: () => Promise<void>;
    after: () => Promise<unknown>;
    attach: () => Promise<void>;
  }
): Promise<string> {
  try {
    return await withDbTransaction(fyo, async () => {
      await args.write();
      const record = await recordConfigAudit(fyo, {
        tool: args.tool,
        kind: args.kind,
        key: args.key,
        agentId: args.agentId,
        reason: args.reason,
        targetType: args.schemaName,
        targetName: args.name,
        before: args.before,
        after: await args.after(),
      });
      await args.attach();
      return record;
    });
  } catch (err) {
    throw toAgentToolError(err);
  }
}

async function resumedRecord(
  fyo: Fyo,
  key: string,
  name: string
): Promise<string | null> {
  const id = configAuditName(key, name);
  return (await fyo.db.exists(ModelNameEnum.AuditRecord, id)) ? id : null;
}

const shareSpec = s.string({
  max: 9,
  pattern: /^\d{1,3}(\.\d{1,4})?$/,
  patternHint:
    'must be a percent such as "2.5" or "12.3456" (at most 4 decimals)',
  description:
    "The unit's percent of interest, 0–100, at most 4 decimals. Assessments split by share use it; the units' shares add up to 100.",
});

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'The unit, e.g. "Unit 101" or "Lot 7".',
  }),
  share: s.optional(shareSpec),
  area: s.optional(
    s.string({
      max: 14,
      pattern: /^\d+(\.\d{1,2})?$/,
      patternHint: 'must be square feet such as "1250" or "1250.5"',
      description: 'Square feet (Area (sq ft)).',
    })
  ),
  residential: s.optional(
    s.boolean(
      'Used as a home (a condominium) or zoned residential (a lot). Default true.'
    )
  ),
  unitOwner: s.optional(
    s.object({
      party: s.string({
        max: 200,
        description: 'A customer (role Customer or Both).',
      }),
      fromDate: s.date('The unit owner from this date, YYYY-MM-DD.'),
    })
  ),
});

export const createPropertyUnitTool: WriteTool = {
  name: 'create_property_unit',
  kind: 'write',
  description:
    "#104 P3a: add a homeowners' association's unit (or lot): its share (%), area (sq ft), whether it's used as a home, and optionally its first unit owner. A recorded configuration change, posts nothing, no approval. Refused: a company not on the association chart (NOT_AN_ASSOCIATION); a name taken (CONFLICT); a share outside 0–100 (SHARE_OUT_OF_RANGE). Leaves an AuditRecord (PropertyUnitAdded). Record later owners with record_unit_owner; invoices name it with propertyUnit.",
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === UNIT &&
      (await fyo.db.exists(UNIT, call.reference.name))
    )
      return {
        result: {
          unit: await unitView(fyo, call.reference.name, today()),
          changed: true,
          auditRecord: await resumedRecord(fyo, call.key, call.reference.name),
        },
        reference: call.reference,
      };
    await assertAssociation(fyo);
    const name = input.name.trim();
    if (await fyo.db.exists(UNIT, name))
      throw new AgentToolError(
        'CONFLICT',
        `name: unit "${name}" already exists`,
        {
          field: 'name',
        }
      );
    if (
      input.unitOwner &&
      !(await fyo.db.exists(ModelNameEnum.Party, input.unitOwner.party))
    )
      throw fieldError(
        'unitOwner.party',
        `party "${input.unitOwner.party}" does not exist`
      );
    const auditRecord = await recorded(fyo, {
      tool: 'create_property_unit',
      kind: 'PropertyUnitAdded',
      schemaName: UNIT,
      name,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before: null,
      write: async () => {
        await fyo.doc
          .getNewDoc(UNIT, {
            name,
            share: input.share === undefined ? null : Number(input.share),
            area: input.area === undefined ? null : Number(input.area),
            residential: input.residential ?? true,
            owners: input.unitOwner
              ? [
                  {
                    party: input.unitOwner.party,
                    fromDate: input.unitOwner.fromDate,
                  },
                ]
              : [],
          })
          .sync();
      },
      after: () => unitView(fyo, name, today()),
      attach: () => call.attach(UNIT, name),
    });
    return {
      result: {
        unit: await unitView(fyo, name, today()),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: UNIT, name },
    };
  },
};

const ownerInput = s.object({
  ...writeFields,
  unit: s.string({ max: 140, description: 'The unit (list_property_units).' }),
  party: s.string({ max: 200, description: 'The new unit owner, a customer.' }),
  fromDate: s.date(
    'The unit owner from this date (the sale or transfer), YYYY-MM-DD.'
  ),
});

export const recordUnitOwnerTool: WriteTool = {
  name: 'record_unit_owner',
  kind: 'write',
  description:
    "#104 P3a: record a change of unit owner from a date. Invoices dated from then bill the new owner; invoices already posted stay with the owner billed (the unit's ledger shows both). A recorded configuration change, no approval. Refused: another unit owner from the same date (OWNERS_OUT_OF_ORDER). Leaves an AuditRecord (UnitOwnerRecorded).",
  input: ownerInput,
  async run(ctx, input: InferShape<typeof ownerInput.shape>, call) {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const unit = input.unit.trim();
    if (!(await fyo.db.exists(UNIT, unit)))
      throw new AgentToolError(
        'NOT_FOUND',
        `unit: "${unit}" does not exist (list_property_units)`,
        {
          field: 'unit',
        }
      );
    if (!(await fyo.db.exists(ModelNameEnum.Party, input.party)))
      throw fieldError('party', `party "${input.party}" does not exist`);
    const before = await unitView(fyo, unit, input.fromDate);
    const done = await resumedRecord(fyo, call.key, unit);
    if (done)
      return {
        result: {
          unit: await unitView(fyo, unit, input.fromDate),
          changed: true,
          auditRecord: done,
        },
        reference: { schemaName: UNIT, name: unit },
      };
    const auditRecord = await recorded(fyo, {
      tool: 'record_unit_owner',
      kind: 'UnitOwnerRecorded',
      schemaName: UNIT,
      name: unit,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before,
      write: async () => {
        const doc = await fyo.doc.getDoc(UNIT, unit, {
          skipDocumentCache: true,
        });
        await doc.append('owners', {
          party: input.party,
          fromDate: input.fromDate,
        });
        await doc.sync();
      },
      after: () => unitView(fyo, unit, input.fromDate),
      attach: () => call.attach(UNIT, unit),
    });
    return {
      result: {
        unit: await unitView(fyo, unit, input.fromDate),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: UNIT, name: unit },
    };
  },
};

const listInput = s.object({
  date: s.optional(s.date('The unit owner on this date. Default today.')),
  includeDisabled: s.optional(s.boolean('Default false.')),
});

export const listPropertyUnitsTool: ReadTool = {
  name: 'list_property_units',
  kind: 'read',
  description:
    "#104 P3a: a homeowners' association's units by name, each with its share (%), area (sq ft), residential, its unit owners from their dates, and `unitOwner` on `date`. `sharesTotal` adds the shares of the units listed. `associationKind` is Settings, Association, Kind of association (null until chosen).",
  input: listInput,
  async run(
    ctx,
    input: InferShape<typeof listInput.shape>
  ): Promise<PropertyUnitsAnswer> {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const date = input.date ?? today();
    const names = (
      (await fyo.db.getAllRaw(UNIT, { fields: ['name'] })) as { name: string }[]
    )
      .map((r) => r.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const units: PropertyUnitView[] = [];
    for (const n of names) {
      const v = await unitView(fyo, n, date);
      if (v && (input.includeDisabled || !v.disabled)) units.push(v);
    }
    const sharesTotal = (await activeUnitsOn(fyo, date))
      .filter((u) => units.some((v) => v.name === u.name))
      .reduce((t, u) => t + Math.round(Number(u.share ?? 0) * 10000), 0);
    const kind = await associationKindOf(fyo);
    return {
      date,
      associationKind: kind,
      associationKindLabel: kind ? KIND_LABELS[kind] : null,
      units,
      sharesTotal: (sharesTotal / 10000).toFixed(4),
    };
  },
};

const ledgerInput = s.object({
  unit: s.string({ max: 140, description: 'The unit.' }),
});

export const getUnitLedgerTool: ReadTool = {
  name: 'get_unit_ledger',
  kind: 'read',
  description:
    "#104 P3a: a unit's ledger: each posted invoice naming it (and each credit note against one), with the unit owner billed, billed, paid and outstanding; after a sale, both unit owners' rows, each with that owner's dates (unitOwnerFrom, unitOwnerUntil). `tie`: for each receivable account these invoices post to, all units' outstanding plus invoices naming no unit, less receipts not yet applied, equals the account's balance (`ties`). As the figures stand now.",
  input: ledgerInput,
  async run(
    ctx,
    input: InferShape<typeof ledgerInput.shape>
  ): Promise<UnitLedgerAnswer> {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const unit = input.unit.trim();
    if (!(await fyo.db.exists(UNIT, unit)))
      throw new AgentToolError(
        'NOT_FOUND',
        `unit: "${unit}" does not exist (list_property_units)`,
        {
          field: 'unit',
        }
      );
    const { lines, outstanding } = await unitLedger(fyo, unit);
    // Product/UX words-p3a A4: each unit owner's dates beside their rows.
    const owners = await unitOwners(fyo, unit);
    const periodOf = (party: string, date: string) => {
      let from: string | null = null;
      let until: string | null = null;
      for (const [i, o] of owners.entries())
        if (o.party === party && o.fromDate <= date) {
          from = o.fromDate;
          const next = owners[i + 1];
          until = next ? addDays(next.fromDate, -1) : null;
        }
      return { unitOwnerFrom: from, unitOwnerUntil: until };
    };
    const accounts = [
      ...new Set(
        (
          (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
            fields: ['account'],
            filters: { submitted: true, cancelled: false },
          })) as { account: string }[]
        ).map((r) => r.account)
      ),
    ].sort();
    const tie: UnitLedgerTieView[] = [];
    for (const a of accounts) {
      const t = await receivableTie(fyo, a);
      const words = `Units' outstanding ${grouped(
        t.unitsOutstanding
      )} + invoices that name no unit ${grouped(
        t.noUnitOutstanding
      )} − receipts not yet applied ${grouped(t.unappliedReceipts)} = ${grouped(
        t.balance
      )}, the balance of ${t.account}.`;
      tie.push({
        words,
        account: t.account,
        unitsOutstanding: moneyToString(t.unitsOutstanding),
        noUnitOutstanding: moneyToString(t.noUnitOutstanding),
        unappliedReceipts: moneyToString(t.unappliedReceipts),
        balance: moneyToString(t.balance),
        ties: t.ties,
      });
    }
    return {
      unit,
      lines: lines.map((l) => ({
        invoice: l.invoice,
        date: l.date,
        unitOwner: l.unitOwner,
        ...periodOf(l.unitOwner, l.date),
        returnAgainst: l.returnAgainst,
        billed: moneyToString(l.billed),
        paid: moneyToString(l.paid),
        outstanding: moneyToString(l.outstanding),
      })),
      outstanding: moneyToString(outstanding),
      tie,
    };
  },
};

export async function associationKindOf(
  fyo: Fyo
): Promise<keyof typeof KIND_LABELS | null> {
  const v = (await fyo.getValue(SETTINGS, 'associationKind')) as
    | string
    | null
    | undefined;
  return v === 'condominium' || v === 'residential' ? v : null;
}

const settingsInput = s.object({
  ...writeFields,
  associationKind: s.enum(
    ['condominium', 'residential'] as const,
    'Form 1120-H Item A: "condominium" (Condominium management association) or "residential" (Residential real estate management association). Decides the 85% homes test on the Form 1120-H preview.'
  ),
});

export const updateHoaSettingsTool: WriteTool = {
  name: 'update_hoa_settings',
  kind: 'write',
  description:
    '#104 P3a: Settings, Association: the Kind of association (Form 1120-H Item A). A recorded configuration change, no approval. Leaves an AuditRecord (HoaSettingsChanged) with before and after.',
  input: settingsInput,
  async run(ctx, input: InferShape<typeof settingsInput.shape>, call) {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const before = { associationKind: await associationKindOf(fyo) };
    const done = await resumedRecord(fyo, call.key, SETTINGS);
    if (done || before.associationKind === input.associationKind)
      return {
        result: {
          associationKind: input.associationKind,
          associationKindLabel: KIND_LABELS[input.associationKind],
          changed: Boolean(done),
          auditRecord: done,
        },
      };
    const auditRecord = await recorded(fyo, {
      tool: 'update_hoa_settings',
      kind: 'HoaSettingsChanged',
      schemaName: SETTINGS,
      name: SETTINGS,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before,
      write: async () => {
        const doc = await fyo.doc.getDoc(SETTINGS);
        await doc.setAndSync('associationKind', input.associationKind);
      },
      after: async () => ({ associationKind: await associationKindOf(fyo) }),
      attach: () => call.attach(SETTINGS, SETTINGS),
    });
    return {
      result: {
        associationKind: input.associationKind,
        associationKindLabel: KIND_LABELS[input.associationKind],
        changed: true,
        auditRecord,
      },
    };
  },
};
