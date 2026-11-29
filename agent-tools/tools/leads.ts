/**
 * Leads (#13, v0.3).
 *
 * A lead is a prospect: a name, an email, a mobile, a status (Open, Replied,
 * Interested, Opportunity, Quotation, Do not Contact, Converted). It is
 * master data, like a party: nothing here posts, and nothing needs an
 * approval; each change is an agent write with its reason.
 *
 * Converting a lead makes a customer Party with the lead's name, email,
 * mobile (as phone) and address, and `fromLead` set to the lead: Frappe
 * Books' Lead.createCustomer. The core then marks the lead Converted
 * (Party.afterSync). The link stays both ways: the party's `fromLead`, and
 * `customer` in get_lead and list_leads.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  validateEmail,
  validatePhoneNumber,
} from 'fyo/model/validationFunction';
import { FieldIssue, fieldError, validationError } from '../errors';
import { assertCompanyCurrency, conflict, loadDoc, loadRaw } from '../helpers';
import { nameTakenMessage, partyNameTakenBy } from '../partyNames';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

export const LEAD = 'Lead';

/** The statuses an agent may set; Converted is set by converting. */
export const LEAD_STATUSES = [
  'Open',
  'Replied',
  'Interested',
  'Opportunity',
  'Quotation',
  'DonotContact',
] as const;

/** The customer made from `lead`, if any. */
async function customerFrom(fyo: Fyo, lead: string): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name'],
    filters: { fromLead: lead },
  })) as { name: string }[];
  return rows[0]?.name ?? null;
}

async function serializeLead(fyo: Fyo, doc: Doc | Record<string, unknown>) {
  const name = doc.name as string;
  return {
    schemaName: LEAD,
    name,
    status: (doc.status as string) || 'Open',
    email: (doc.email as string) || null,
    mobile: (doc.mobile as string) || null,
    address: (doc.address as string) || null,
    customer: await customerFrom(fyo, name),
  };
}

/** The core's own email and phone rules, as field issues. */
function contactIssues(input: { email?: string; mobile?: string }) {
  const issues: FieldIssue[] = [];
  const check = (field: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      issues.push({ field, message: (error as Error).message });
    }
  };
  if (input.email) check('email', () => validateEmail(input.email));
  if (input.mobile) check('mobile', () => validatePhoneNumber(input.mobile));
  return issues;
}

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'Full name of the person or company.',
  }),
  email: s.optional(s.string({ max: 200 })),
  mobile: s.optional(s.string({ max: 50 })),
  status: s.optional(
    s.enum(
      LEAD_STATUSES,
      'Default Open. Converted is set by convert_lead_to_customer.'
    )
  ),
});

export const createLeadTool: WriteTool = {
  name: 'create_lead',
  kind: 'write',
  description:
    'Create a lead: a prospect with a name, email, mobile and status (default Open). Master data: posts nothing. Refused (CONFLICT) if a lead or a party of that name exists, since converting makes a customer of the same name. Turn it into a customer with convert_lead_to_customer.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference && (await loadRaw(fyo, LEAD, call.reference.name))) {
      const doc = await loadDoc(fyo, LEAD, call.reference.name, 'name');
      return {
        result: await serializeLead(fyo, doc),
        reference: call.reference,
      };
    }
    // #13: a lead's name may not equal a party's or another open lead's,
    // ignoring letter case, spaces and compatibility forms (partyNames.ts):
    // converting makes a party of the same name.
    const holder = await partyNameTakenBy(fyo, input.name);
    if (holder) {
      throw conflict(nameTakenMessage(input.name, holder), {
        field: 'name',
        existing: holder,
      });
    }
    const issues = contactIssues(input);
    if (issues.length) throw validationError(issues);

    const doc = fyo.doc.getNewDoc(LEAD, {
      name: input.name,
      status: input.status ?? 'Open',
      ...(input.email ? { email: input.email } : {}),
      ...(input.mobile ? { mobile: input.mobile } : {}),
    });
    await call.attach(LEAD, input.name);
    await doc.sync();
    return {
      result: await serializeLead(
        fyo,
        await loadDoc(fyo, LEAD, input.name, 'name')
      ),
      reference: { schemaName: LEAD, name: input.name },
    };
  },
};

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'Lead name.' }),
  status: s.optional(s.enum(LEAD_STATUSES)),
  email: s.optional(s.nullable(s.string({ max: 200 }), 'null clears it.')),
  mobile: s.optional(s.nullable(s.string({ max: 50 }), 'null clears it.')),
});

export const updateLeadTool: WriteTool = {
  name: 'update_lead',
  kind: 'write',
  description:
    "Change a lead's status, email or mobile (null clears one). A converted lead cannot be changed: its customer carries on. Returns the lead before and after.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, LEAD, input.name, 'name');
    const before = await serializeLead(fyo, doc);
    if (before.status === 'Converted' || before.customer) {
      throw conflict(
        `Lead "${input.name}" was converted to customer "${
          before.customer ?? input.name
        }"; change the customer instead`,
        { field: 'name', customer: before.customer }
      );
    }
    const issues = contactIssues({
      email: input.email ?? undefined,
      mobile: input.mobile ?? undefined,
    });
    if (issues.length) throw validationError(issues);

    if (input.status) await doc.set('status', input.status);
    if (input.email !== undefined) await doc.set('email', input.email ?? null);
    if (input.mobile !== undefined)
      await doc.set('mobile', input.mobile ?? null);
    await call.attach(LEAD, input.name);
    await doc.sync();
    const after = await serializeLead(
      fyo,
      await loadDoc(fyo, LEAD, input.name, 'name')
    );
    return {
      result: { ...after, before },
      reference: { schemaName: LEAD, name: input.name },
    };
  },
};

const convertInput = s.object({
  ...writeFields,
  lead: s.string({ max: 140, description: 'Lead name.' }),
  role: s.optional(
    s.enum(['Customer', 'Both'] as const, 'The party role. Default Customer.')
  ),
});

export const convertLeadToCustomerTool: WriteTool = {
  name: 'convert_lead_to_customer',
  kind: 'write',
  description:
    "Make a customer Party from a lead: the lead's name, email, mobile (as phone) and address, with `fromLead` linking back. The core marks the lead Converted. Posts nothing. Refused (CONFLICT) if the lead was converted already, or a party of that name exists.",
  input: convertInput,
  async run(ctx, input: InferShape<typeof convertInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference && (await loadRaw(fyo, 'Party', call.reference.name))) {
      return {
        result: await convertResult(fyo, input.lead, call.reference.name),
        reference: call.reference,
      };
    }
    const lead = (await loadDoc(fyo, LEAD, input.lead, 'lead')) as Doc & {
      createCustomer(): Doc;
    };
    const customer = await customerFrom(fyo, input.lead);
    if (customer) {
      throw conflict(
        `Lead "${input.lead}" was converted already, to customer "${customer}"`,
        { field: 'lead', customer }
      );
    }
    // #13: the customer takes the lead's name, which may not equal a party's
    // or another open lead's ignoring letter case and spaces (partyNames.ts).
    const holder = await partyNameTakenBy(fyo, input.lead, {
      exceptLead: input.lead,
    });
    if (holder) {
      throw conflict(
        `${nameTakenMessage(
          input.lead,
          holder
        )}; the customer made from lead "${
          input.lead
        }" would take that name. Rename one of them first`,
        { field: 'lead', existing: holder }
      );
    }

    // The core's own conversion (Lead.createCustomer).
    const party = lead.createCustomer();
    // createCustomer spreads the lead's own values, its meta fields included:
    // the customer gets its own `created` and `createdBy` (verifier-2 r24
    // note 1). fyo sets both at sync when they are unset.
    for (const meta of ['created', 'createdBy', 'modified', 'modifiedBy']) {
      party[meta] = undefined;
    }
    if (input.role) await party.set('role', input.role);
    assertCompanyCurrency(fyo, party.currency, 'lead');
    if (party.name !== input.lead || party.fromLead !== input.lead) {
      throw fieldError(
        'lead',
        `The core made party "${String(party.name)}" from lead "${
          input.lead
        }"; nothing was saved`,
        'BUSINESS_RULE_VIOLATION'
      );
    }
    await call.attach('Party', input.lead);
    await party.sync();
    return {
      result: await convertResult(fyo, input.lead, input.lead),
      reference: { schemaName: 'Party', name: input.lead },
    };
  },
};

async function convertResult(fyo: Fyo, lead: string, party: string) {
  const p = await loadDoc(fyo, 'Party', party, 'lead');
  return {
    customer: {
      schemaName: 'Party',
      name: p.name as string,
      role: p.role as string,
      fromLead: (p.fromLead as string) || null,
      email: (p.email as string) || null,
      phone: (p.phone as string) || null,
      address: (p.address as string) || null,
      defaultAccount: (p.defaultAccount as string) || null,
    },
    lead: await serializeLead(fyo, await loadDoc(fyo, LEAD, lead, 'lead')),
  };
}

const getInput = s.object({
  name: s.string({ max: 140, description: 'Lead name.' }),
});

export const getLeadTool: ReadTool = {
  name: 'get_lead',
  kind: 'read',
  description:
    'One lead: status, email, mobile, address, and the customer made from it (or null).',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return serializeLead(
      ctx.fyo,
      await loadDoc(ctx.fyo, LEAD, input.name, 'name')
    );
  },
};

const listInput = s.object({
  status: s.optional(s.enum([...LEAD_STATUSES, 'Converted'] as const)),
  limit: s.optional(s.int({ min: 1, max: 500, description: 'Default 100.' })),
});

export const listLeadsTool: ReadTool = {
  name: 'list_leads',
  kind: 'read',
  description:
    'Leads by name: status, email, mobile and the customer made from each. Filter by status.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const rows = (await ctx.fyo.db.getAllRaw(LEAD, {
      fields: ['name', 'status', 'email', 'mobile', 'address'],
      filters: input.status ? { status: input.status } : {},
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
    const limit = input.limit ?? 100;
    const leads = [];
    for (const r of rows.slice(0, limit))
      leads.push(await serializeLead(ctx.fyo, r));
    return { count: rows.length, truncated: rows.length > limit, leads };
  },
};
