/**
 * Loyalty programs (#16, v0.3): setting them up and reading points.
 *
 * A program awards points on a customer's posted sales invoices: per tier,
 * `pointsPerUnit` points for each unit of currency of the invoice total once
 * the total reaches the tier's minimum. A point is worth `pointValue` in the
 * company currency when redeemed; redeemed value is debited to the program's
 * expense account. Points expire `expiryDays` after they are earned.
 *
 * A customer earns on a program once enrolled (Party.loyaltyProgram): the
 * core copies the program onto each of its invoices and writes a
 * LoyaltyPointEntry when one posts. Earning changes no ledger row; the
 * invoice still posts only through an approval.
 *
 * Programs and enrolment are master data: no approval. Redeeming points on
 * a draft waits for the core change that puts the redemption in the
 * approval snapshot (team/agent-dev/agent-task-s08-r5-core-dependency.md).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { postedLoyaltyValueOf } from 'models/baseModels/Invoice/Invoice';
import {
  isLoyaltyProgramExpiredAndMaxed,
  loyaltyAmountOf,
  loyaltyProgramEarningStatus,
  redeemableLoyaltyPoints,
} from 'models/helpers';
import type { Money } from 'pesa';
import { FieldIssue, validationError } from '../errors';
import { conflict, loadDoc, loadRaw } from '../helpers';
import { disabledAccountMessage } from '../imports/accounts';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

export const LOYALTY_PROGRAM = 'LoyaltyProgram';

function serializeProgram(doc: Doc, asOf = dateToISO(new Date()) as string) {
  const maximumUse = Number(doc.maximumUse ?? 0);
  return {
    name: doc.name as string,
    enabled: Boolean(doc.isEnabled),
    fromDate: dateToISO(doc.fromDate),
    toDate: dateToISO(doc.toDate),
    tiers: ((doc.collectionRules as Doc[]) ?? []).map((r) => ({
      name: (r.tierName as string) || null,
      pointsPerUnit: Number(r.collectionFactor ?? 0),
      minimumSpent: moneyToString(r.minimumTotalSpent ?? doc.fyo.pesa(0)),
    })),
    pointValue: String(doc.conversionFactor ?? 1),
    expiryDays: Number(doc.expiryDuration ?? 0),
    expenseAccount: doc.expenseAccount as string,
    maximumUse: maximumUse || null,
    used: Number(doc.used ?? 0),
    asOf,
    earning: loyaltyProgramEarningStatus(doc, asOf),
  };
}

const tierSpec = s.object({
  name: s.string({ max: 100, description: 'Tier name, e.g. "Silver".' }),
  pointsPerUnit: s.quantity(
    'Points per unit of currency of the invoice total: 1 gives 100 points for 100.00; 0.5 gives 50.'
  ),
  minimumSpent: s.money({
    description:
      'The invoice total from which this tier applies; "0.00" for the base tier.',
  }),
});

const createInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'Program name.' }),
  fromDate: s.date('First day invoices earn.'),
  toDate: s.date('Last day invoices earn.'),
  tiers: s.array(tierSpec, { min: 1, max: 20 }),
  pointValue: s.quantity(
    'What one point is worth when redeemed, in company currency, > 0: 0.01 makes 100 points worth 1.00.'
  ),
  expiryDays: s.int({
    min: 0,
    max: 36500,
    description: 'Days after earning that points expire.',
  }),
  expenseAccount: s.string({
    max: 200,
    description: 'A leaf Expense account redeemed value is debited to.',
  }),
  maximumUse: s.optional(
    s.int({ min: 0, max: 100000000, description: '0 or omitted: no limit.' })
  ),
});

async function programIssues(
  fyo: Fyo,
  input: {
    fromDate?: string;
    toDate?: string;
    tiers?: { name: string }[];
    expenseAccount?: string;
  }
): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  if (input.fromDate && input.toDate && input.fromDate > input.toDate) {
    issues.push({ field: 'fromDate', message: 'must not be after toDate' });
  }
  const names = new Set<string>();
  for (const [i, tier] of (input.tiers ?? []).entries()) {
    if (names.has(tier.name)) {
      issues.push({
        field: `tiers[${i}].name`,
        message: `Tier "${tier.name}" appears twice`,
      });
    }
    names.add(tier.name);
  }
  if (input.expenseAccount) {
    const account = await loadRaw(fyo, 'Account', input.expenseAccount);
    if (!account) {
      issues.push({
        field: 'expenseAccount',
        message: `Account "${input.expenseAccount}" does not exist`,
      });
    } else if (account.isGroup || account.rootType !== 'Expense') {
      issues.push({
        field: 'expenseAccount',
        message: `Account "${input.expenseAccount}" must be a non-group Expense account`,
      });
    } else if (account.disabled) {
      issues.push({
        field: 'expenseAccount',
        message: disabledAccountMessage(input.expenseAccount),
      });
    }
  }
  return issues;
}

export const createLoyaltyProgramTool: WriteTool = {
  name: 'create_loyalty_program',
  kind: 'write',
  description:
    "Create a loyalty program: its dates, tiers (points per unit of an invoice total from a minimum spent), a point's value when redeemed, how long points last, and the Expense account redemptions are debited to. Master data: posts nothing. Enrol customers with set_customer_loyalty_program.",
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference &&
      (await loadRaw(fyo, LOYALTY_PROGRAM, call.reference.name))
    ) {
      return {
        result: serializeProgram(
          await loadDoc(fyo, LOYALTY_PROGRAM, call.reference.name, 'name')
        ),
        reference: call.reference,
      };
    }
    if (await fyo.db.exists(LOYALTY_PROGRAM, input.name)) {
      throw conflict(`Loyalty program "${input.name}" already exists`, {
        field: 'name',
      });
    }
    const issues = await programIssues(fyo, input);
    if (issues.length) throw validationError(issues);
    const doc = fyo.doc.getNewDoc(LOYALTY_PROGRAM, {
      name: input.name,
      isEnabled: true,
      fromDate: dateFromISO(input.fromDate),
      toDate: dateFromISO(input.toDate),
      conversionFactor: input.pointValue,
      expiryDuration: input.expiryDays,
      expenseAccount: input.expenseAccount,
      maximumUse: input.maximumUse ?? 0,
      used: 0,
    });
    for (const tier of input.tiers) {
      await doc.append('collectionRules', {
        tierName: tier.name,
        collectionFactor: tier.pointsPerUnit,
        minimumTotalSpent: fyo.pesa(tier.minimumSpent),
      });
    }
    await call.attach(LOYALTY_PROGRAM, input.name);
    await doc.sync();
    return {
      result: serializeProgram(
        await loadDoc(fyo, LOYALTY_PROGRAM, input.name, 'name')
      ),
      reference: { schemaName: LOYALTY_PROGRAM, name: input.name },
    };
  },
};

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'Program name.' }),
  enabled: s.optional(s.boolean('false: invoices no longer earn on it.')),
  toDate: s.optional(s.date('A new last day.')),
  maximumUse: s.optional(
    s.int({ min: 0, max: 100000000, description: '0: no limit.' })
  ),
});

export const updateLoyaltyProgramTool: WriteTool = {
  name: 'update_loyalty_program',
  kind: 'write',
  description:
    'Enable or disable a loyalty program, move its last day, or change its use limit. Points already earned stay. Returns it before and after.',
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, LOYALTY_PROGRAM, input.name, 'name');
    const before = serializeProgram(doc);
    if (input.toDate && before.fromDate && input.toDate < before.fromDate) {
      throw validationError([
        {
          field: 'toDate',
          message: `must not be before fromDate (${before.fromDate})`,
        },
      ]);
    }
    if (input.enabled !== undefined) await doc.set('isEnabled', input.enabled);
    if (input.toDate) await doc.set('toDate', dateFromISO(input.toDate));
    if (input.maximumUse !== undefined)
      await doc.set('maximumUse', input.maximumUse);
    await call.attach(LOYALTY_PROGRAM, input.name);
    await doc.sync();
    const after = serializeProgram(
      await loadDoc(fyo, LOYALTY_PROGRAM, input.name, 'name')
    );
    return {
      result: { ...after, before },
      reference: { schemaName: LOYALTY_PROGRAM, name: input.name },
    };
  },
};

export const getLoyaltyProgramTool: ReadTool = {
  name: 'get_loyalty_program',
  kind: 'read',
  description:
    'One loyalty program, its enrolled customers, and whether invoices dated asOf earn: earning gives eligibility, a reason code and an explanation. Default asOf: today.',
  input: s.object({
    name: s.string({ max: 140, description: 'Program name.' }),
    asOf: s.optional(
      s.date('Invoice date for earning eligibility. Default today.')
    ),
  }),
  async run(ctx, input: { name: string; asOf?: string }) {
    const program = serializeProgram(
      await loadDoc(ctx.fyo, LOYALTY_PROGRAM, input.name, 'name'),
      input.asOf
    );
    const customers = (await ctx.fyo.db.getAllRaw('Party', {
      fields: ['name'],
      filters: { loyaltyProgram: input.name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    return { ...program, customers: customers.map((c) => c.name) };
  },
};

export const listLoyaltyProgramsTool: ReadTool = {
  name: 'list_loyalty_programs',
  kind: 'read',
  description:
    'The loyalty programs by name, customer counts and earning eligibility with a reason code and explanation as at asOf (default today). includeDisabled to see disabled ones.',
  input: s.object({
    includeDisabled: s.optional(
      s.boolean(
        'Default false. Include programs switched off by the owner or by their use limit.'
      )
    ),
    asOf: s.optional(
      s.date('Invoice date for earning eligibility. Default today.')
    ),
  }),
  async run(ctx, input: { includeDisabled?: boolean; asOf?: string }) {
    const rows = (await ctx.fyo.db.getAllRaw(LOYALTY_PROGRAM, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    const programs = [];
    for (const r of rows) {
      const p = serializeProgram(
        await loadDoc(ctx.fyo, LOYALTY_PROGRAM, r.name, 'name'),
        input.asOf
      );
      if (!p.enabled && !input.includeDisabled) continue;
      const customers = (await ctx.fyo.db.getAllRaw('Party', {
        fields: ['name'],
        filters: { loyaltyProgram: r.name },
      })) as unknown[];
      programs.push({ ...p, customers: customers.length });
    }
    return { count: programs.length, loyaltyPrograms: programs };
  },
};

const enrolInput = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description: 'A customer (role Customer or Both).',
  }),
  program: s.nullable(
    s.string({ max: 140 }),
    'The program, or null to take the customer out of any.'
  ),
});

export const setCustomerLoyaltyProgramTool: WriteTool = {
  name: 'set_customer_loyalty_program',
  kind: 'write',
  description:
    "Enrol a customer in a loyalty program (its invoices then earn points when they post), or take it out with null. Drafts made before keep the program they were made with. Master data: posts nothing. Returns the customer's program before and after.",
  input: enrolInput,
  async run(ctx, input: InferShape<typeof enrolInput.shape>, call) {
    const { fyo } = ctx;
    const party = await loadDoc(fyo, 'Party', input.party, 'party');
    const issues: FieldIssue[] = [];
    if (party.role !== 'Customer' && party.role !== 'Both') {
      issues.push({
        field: 'party',
        message: `Party "${input.party}" has role ${String(
          party.role
        )}; only a customer earns points`,
      });
    }
    if (input.program) {
      const program = await loadRaw(fyo, LOYALTY_PROGRAM, input.program);
      if (!program)
        issues.push({
          field: 'program',
          message: `Loyalty program "${input.program}" does not exist`,
        });
      else if (!program.isEnabled)
        issues.push({
          field: 'program',
          message: `Loyalty program "${input.program}" is disabled`,
        });
    }
    if (issues.length) throw validationError(issues);
    const before = (party.loyaltyProgram as string) || null;
    await party.set('loyaltyProgram', input.program ?? '');
    await call.attach('Party', input.party);
    await party.sync();
    return {
      result: { party: input.party, program: input.program, before },
      reference: { schemaName: 'Party', name: input.party },
    };
  },
};

export const getCustomerLoyaltyTool: ReadTool = {
  name: 'get_customer_loyalty',
  kind: 'read',
  description:
    "A customer's loyalty program and points: `earning` explains whether the program allows earning as at `asOf`, with a reason code; `redeemable` counts points redeemable then (expired points left out; the balance redemption checks use); `points` is the entries' sum, expired points kept (agent r195: no longer Party.loyaltyPoints, which upstream sets to 0 once the program has ended); `programEnded` says the program has ended or reached its use limit, with a note. Lists each entry (invoice, date, points earned or redeemed, tier, expiry, invoiceTotal: the invoice's grand total; for a redemption, redeemedValue: what the points took off the invoice when it posted, whatever the program's point value is now; null for points earned). An entry with `returnOf` is a return of a sale partly paid with points, against that sale: it gave the points back (positive, on the return's date; redeemedValue is negative), and a later negative one took them back when the return was cancelled.",
  input: s.object({
    party: s.string({ max: 200, description: 'The customer.' }),
    asOf: s.optional(
      s.date(
        'The day the redeemable balance is counted at, YYYY-MM-DD: give the invoice date. Default: today on this machine.'
      )
    ),
  }),
  async run(ctx, input: { party: string; asOf?: string }) {
    const { fyo } = ctx;
    const party = await loadDoc(fyo, 'Party', input.party, 'party');
    const asOf = input.asOf ?? (dateToISO(new Date()) as string);
    const entries = (await fyo.db.getAllRaw('LoyaltyPointEntry', {
      fields: [
        'invoice',
        'postingDate',
        'loyaltyPoints',
        'loyaltyProgram',
        'loyaltyProgramTier',
        'expiryDate',
        'purchaseAmount',
      ],
      filters: { customer: input.party },
      orderBy: 'postingDate',
      order: 'asc',
    })) as Record<string, unknown>[];
    // Milestone v0.4.9 S3-1 (agent r195): upstream's Party.loyaltyPoints
    // is 0 once the program has ended or reached its use limit (by today),
    // though points earned while it ran stay redeemable. `points` is the
    // entries' sum, by upstream's own rule (an entry counts when its expiry
    // is not before its posting date: expired points kept).
    const factors = new Map<string, Promise<number>>();
    const factorOf = (program: string) => {
      if (!factors.has(program))
        factors.set(
          program,
          fyo
            .getValue(LOYALTY_PROGRAM, program, 'conversionFactor')
            .then((v) => Number(v ?? 0))
        );
      return factors.get(program)!;
    };
    const day = (v: unknown) => dateToISO(v as Date | string) ?? '';
    const points = entries.reduce(
      (total, e) =>
        day(e.expiryDate) >= day(e.postingDate)
          ? total + Number(e.loyaltyPoints ?? 0)
          : total,
      0
    );
    const programName = (party.loyaltyProgram as string) || null;
    const programEnded = programName
      ? await isLoyaltyProgramExpiredAndMaxed(fyo, programName)
      : false;
    // Task ly1 (Refs #176): what each redemption's points were worth when the
    // sale posted (Invoice.postedLoyaltyValue); today's point value only
    // where that isn't known.
    const redeemedOn = [...new Set(entries.map((e) => e.invoice as string))];
    const postedValues = new Map<string, Money>();
    // Issue 201: a return of such a sale gives points back.
    const returnOf = new Map<string, string>();
    for (let i = 0; i < redeemedOn.length; i += 500) {
      for (const row of (await fyo.db.getAllRaw('SalesInvoice', {
        fields: [
          'name',
          'redeemLoyaltyPoints',
          'postedLoyaltyValue',
          'returnAgainst',
        ],
        filters: { name: ['in', redeemedOn.slice(i, i + 500)] },
      })) as Record<string, unknown>[]) {
        const value = row.redeemLoyaltyPoints
          ? postedLoyaltyValueOf(fyo, row.postedLoyaltyValue)
          : undefined;
        if (value) postedValues.set(row.name as string, value);
        if (row.redeemLoyaltyPoints && row.returnAgainst)
          returnOf.set(row.name as string, row.returnAgainst as string);
      }
    }
    return {
      party: input.party,
      program: programName,
      points,
      programEnded,
      ...(programEnded
        ? {
            programEndedNote:
              'The program has ended (its toDate is past) or reached its use limit: no new points. Points earned while it ran still count in `points` and, until they expire, in `redeemable`.',
          }
        : {}),
      asOf,
      earning: party.loyaltyProgram
        ? loyaltyProgramEarningStatus(
            await loadDoc(
              fyo,
              LOYALTY_PROGRAM,
              party.loyaltyProgram as string,
              'program'
            ),
            asOf
          )
        : {
            eligible: false,
            reason: 'NOT_ENROLLED',
            message:
              'This customer is not enrolled in a loyalty program; invoices earn no points.',
          },
      redeemable: party.loyaltyProgram
        ? await redeemableLoyaltyPoints(fyo, input.party, asOf)
        : 0,
      entries: await Promise.all(
        entries.map(async (e) => {
          const entryPoints = Number(e.loyaltyPoints ?? 0);
          const sale = returnOf.get(e.invoice as string);
          const given = postedValues.get(e.invoice as string)?.abs();
          return {
            invoice: e.invoice as string,
            ...(sale ? { returnOf: sale } : {}),
            date: dateToISO(e.postingDate),
            points: entryPoints,
            program: e.loyaltyProgram as string,
            tier: (e.loyaltyProgramTier as string) || null,
            expiryDate: dateToISO(e.expiryDate),
            invoiceTotal: moneyToString(fyo.pesa(e.purchaseAmount as string)),
            // agent r214 (core2 r168 sweep): what a redemption took off the
            // invoice, as it posted; null for points earned.
            redeemedValue: sale
              ? given
                ? moneyToString(entryPoints < 0 ? given : given.neg())
                : null
              : entryPoints < 0
              ? moneyToString(
                  postedValues.get(e.invoice as string) ??
                    loyaltyAmountOf(
                      fyo,
                      -entryPoints,
                      await factorOf(e.loyaltyProgram as string)
                    )
                )
              : null,
          };
        })
      ),
    };
  },
};
