/**
 * Issue 407 (United States): the lines of an exempt sale that have no tax,
 * though their item, or its group, has a default one (Invoice.leaveUntaxed).
 *
 * The approver reads them with the tax that was left out, and only a person
 * approves such a sale: the agent can mark the customer as exempt and say that
 * a line has no tax, so with a Delegate nobody would have looked
 * (finance-architect, the lead). Refused at the decision and, as a default can
 * come after it, at posting.
 *
 * A request keeps them as an event (`taxLeftOut`): the page goes on showing
 * what was left out then. The event isn't signed and decides nothing; that the
 * lines have no tax is signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { ModelNameEnum } from 'models/types';
import { AGENT_APPROVAL_EVENT, recordApprovalEvent } from './approvalEvents';
import { documentContentOf } from './approvals';
import { AgentToolError } from './errors';
import { inParts } from './salesAcrossPeriods';
import type { ExemptTaxedView, TaxLeftOutView } from './viewTypes';

const KIND = 'taxLeftOut';
type Content = Record<string, unknown>;
interface Sale {
  name: string;
  snapshot: Content;
}
export interface LeftOutLine {
  /** 1-based. */
  line: number;
  item: string;
  tax: string;
  /** The item got this default after the request. */
  since?: true;
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * The items' default taxes, their own or their group's. Not one whose every
 * rate is 0%: leaving it out loses no tax (finance-architect).
 */
async function defaultTaxes(fyo: Fyo, items: string[]) {
  const rows = await inParts(
    fyo,
    ModelNameEnum.Item,
    ['name', 'tax', 'itemGroup'],
    'name',
    items
  );
  const groups = await inParts(
    fyo,
    'ItemGroup',
    ['name', 'tax'],
    'name',
    new Set(rows.flatMap((r) => text(!r.tax && r.itemGroup) || []))
  );
  const ofGroup = new Map(groups.map((g) => [text(g.name), text(g.tax)]));
  const taxes = new Map(
    rows.map((r) => [
      text(r.name),
      text(r.tax) || (ofGroup.get(text(r.itemGroup)) ?? ''),
    ])
  );
  const charging = await chargingOf(fyo, taxes.values());
  return new Map([...taxes].filter(([, tax]) => charging.has(tax)));
}

/** Of these tax templates, those that charge something. */
export async function chargingOf(fyo: Fyo, taxes: Iterable<string>) {
  const details = await inParts(
    fyo,
    'TaxDetail',
    ['parent', 'rate'],
    'parent',
    taxes
  );
  return new Set(
    details.filter((d) => Number(d.rate) !== 0).map((d) => text(d.parent))
  );
}

/** The content of an exempt sale; null of any other, and of a credit note. */
function exemptContent({ snapshot }: Sale): Content | null {
  const c = documentContentOf(snapshot);
  return c?.schemaName === ModelNameEnum.SalesInvoice &&
    !c.returnAgainst &&
    exemptionIn(c)
    ? c
    : null;
}

/** By sale; none of one that isn't exempt, or of a credit note. */
export async function taxesLeftOut(
  fyo: Fyo,
  sales: Sale[]
): Promise<Map<string, LeftOutLine[]>> {
  const bare = sales.flatMap((sale) =>
    ((exemptContent(sale)?.items ?? []) as Content[]).flatMap((row, i) =>
      row.tax ? [] : [{ name: sale.name, line: i + 1, item: text(row.item) }]
    )
  );
  const out = new Map<string, LeftOutLine[]>();
  if (!bare.length) return out;
  const defaults = await defaultTaxes(fyo, [
    ...new Set(bare.map((b) => b.item)),
  ]);
  for (const { name, line, item } of bare) {
    const tax = defaults.get(item);
    if (tax) out.set(name, [...(out.get(name) ?? []), { line, item, tax }]);
  }
  return out;
}

/** Keeps them with a request, when it is made. */
export async function noteTaxesLeftOut(
  fyo: Fyo,
  id: string,
  sales: Sale[]
): Promise<void> {
  const left = await taxesLeftOut(fyo, sales);
  if (!left.size) return;
  const has = await fyo.db.getAllRaw(AGENT_APPROVAL_EVENT, {
    fields: ['name'],
    filters: { approval: id, kind: KIND },
  });
  if (has.length) return;
  await recordApprovalEvent(fyo, {
    approval: id,
    kind: KIND,
    schemaName: ModelNameEnum.SalesInvoice,
    name: left.size === 1 ? [...left.keys()][0] : id,
    code: null,
    message: JSON.stringify(Object.fromEntries(left)),
    agentId: null,
    callKey: null,
  });
}

/** What a request kept; none of a value that isn't one. */
async function kept(fyo: Fyo, id: string) {
  const out = new Map<string, LeftOutLine[]>();
  const [event] = (await fyo.db.getAllRaw(AGENT_APPROVAL_EVENT, {
    fields: ['message'],
    filters: { approval: id, kind: KIND },
  })) as { message?: unknown }[];
  let of: unknown;
  try {
    of = JSON.parse(text(event?.message) || 'null');
  } catch {
    return out;
  }
  if (!of || typeof of !== 'object') return out;
  for (const [name, lines] of Object.entries(of as Content))
    if (Array.isArray(lines))
      out.set(
        name,
        (lines as Content[]).map((l) => ({
          line: Number(l?.line),
          item: text(l?.item),
          tax: text(l?.tax),
        }))
      );
  return out;
}

/**
 * What the page shows. Decided: what the request kept. While it waits, also a
 * line whose item got its default since, as its approver has to see that too.
 * A line that was kept stays as it was.
 */
export async function shownTaxesLeftOut(
  fyo: Fyo,
  id: string,
  sales: Sale[],
  isWaiting = true
): Promise<Map<string, LeftOutLine[]>> {
  const names = new Set(
    sales.filter((s) => exemptContent(s)).map((s) => s.name)
  );
  if (!names.size) return new Map<string, LeftOutLine[]>();
  const now = await taxesLeftOut(fyo, sales);
  const then = await kept(fyo, id);
  const out = new Map<string, LeftOutLine[]>();
  for (const name of names) {
    const was = then.get(name) ?? [];
    const since = (now.get(name) ?? [])
      .filter((l) => !was.some((w) => w.line === l.line))
      .map((l) => ({ ...l, since: true as const }));
    const lines = isWaiting ? [...was, ...since] : was;
    if (lines.length)
      out.set(
        name,
        lines.sort((a, b) => a.line - b.line)
      );
  }
  return out;
}

/** The same for the page, each with its customer and certificate. */
export async function taxLeftOutViews(
  fyo: Fyo,
  id: string,
  sales: Sale[],
  isWaiting: boolean
): Promise<Map<string, TaxLeftOutView>> {
  const out = new Map<string, TaxLeftOutView>();
  const shown = await shownTaxesLeftOut(fyo, id, sales, isWaiting);
  for (const { name, snapshot } of sales) {
    const lines = shown.get(name);
    if (!lines?.length) continue;
    const c = documentContentOf(snapshot);
    out.set(name, {
      customer: text(c?.party),
      certificate: exemptionIn(c)?.certificate ?? null,
      lines,
    });
  }
  return out;
}

/**
 * The other way round: the lines of an exempt sale that do charge sales tax.
 * Right where the certificate doesn't cover the goods, too much where it does,
 * and only the agent was told. For the page while it waits, by sale; it
 * decides nothing. A Delegate can approve such a sale: the books have the tax
 * as owed, so nothing is declared too low, and a credit note puts it right.
 * Tax left out would be the company's own debt: there only a person may.
 */
export async function exemptTaxedViews(
  fyo: Fyo,
  sales: Sale[]
): Promise<Map<string, ExemptTaxedView>> {
  const taxed = sales.flatMap((sale) => {
    const c = exemptContent(sale);
    const lines = ((c?.items ?? []) as Content[]).flatMap((row, i) =>
      row.tax ? [{ line: i + 1, item: text(row.item), tax: text(row.tax) }] : []
    );
    return c && lines.length ? [{ name: sale.name, c, lines }] : [];
  });
  const out = new Map<string, ExemptTaxedView>();
  if (!taxed.length) return out;
  const charging = await chargingOf(
    fyo,
    new Set(taxed.flatMap(({ lines }) => lines.map((l) => l.tax)))
  );
  for (const { name, c, lines } of taxed) {
    const its = lines.filter((l) => charging.has(l.tax));
    if (its.length)
      out.set(name, {
        customer: text(c.party),
        certificate: exemptionIn(c)?.certificate ?? null,
        lines: its,
      });
  }
  return out;
}

/** "line 1, Bolts (FL 6%)" */
export const leftOutWords = (lines: LeftOutLine[]) =>
  lines.map((l) => `line ${l.line}, ${l.item} (${l.tax})`).join('; ');

/**
 * For the posting's answer: an item got its default tax after approval was
 * asked for, so nobody may have asked whether the certificate covers it
 * (finance-architect). `id` is the approval's or the batch's.
 */
export async function taxSetSince(
  doc: Doc,
  id: string
): Promise<{ usualTaxSince?: { lines: LeftOutLine[]; message: string } }> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return {};
  const name = text(doc.name);
  const snapshot = {
    schemaName: doc.schemaName,
    returnAgainst: doc.returnAgainst,
    customerTaxExempt: doc.customerTaxExempt,
    exemptionCertificate: doc.exemptionCertificate,
    items: ((doc.items ?? []) as Doc[]).map(({ item, tax }) => ({ item, tax })),
  };
  const shown = await shownTaxesLeftOut(doc.fyo, id, [{ name, snapshot }]);
  const lines = (shown.get(name) ?? []).filter((l) => l.since);
  if (!lines.length) return {};
  return {
    usualTaxSince: {
      lines,
      message: `${name} posted without tax on ${leftOutWords(
        lines
      )}, as approved. That usual tax was set after approval was asked for. Tell the Human, who should check that the customer's certificate covers these goods. If it doesn't, the sale has to be corrected.`,
    },
  };
}

/**
 * Only a person approves a sale that leaves a default tax out: what refuses a
 * Delegate's decision, and at posting what one approved before the item had
 * its default. By what the request kept or what is so now, whichever has one.
 */
export async function leftOutRefusal(
  fyo: Fyo,
  id: string,
  approverKind: string | null,
  sales: Sale[],
  isPosting = false
): Promise<AgentToolError | null> {
  if (approverKind === 'human') return null;
  const left = [...(await shownTaxesLeftOut(fyo, id, sales))];
  if (!left.length) return null;
  const what = `${id.startsWith('APB-') ? 'Approval batch' : 'Approval'} ${id}`;
  return new AgentToolError(
    isPosting ? 'APPROVAL_STALE' : 'BUSINESS_RULE_VIOLATION',
    `${isPosting ? 'Nothing was posted. ' : ''}${what}: only a person can ${
      isPosting ? 'have approved' : 'approve'
    } it${
      isPosting ? ', and a Delegate did' : ''
    }. It leaves out the usual sales tax because the customer is marked as exempt: ${left
      .slice(0, 5)
      .map(([name, lines]) => `${name}, ${leftOutWords(lines)}`)
      .join('; ')}${
      left.length > 5 ? '; …' : ''
    }. A person has to check that the exemption covers these goods. ${
      isPosting
        ? `Ask for approval again (${
            id.startsWith('APB-')
              ? 'request_batch_approval, or each by itself with request_approval'
              : 'request_approval'
          }), and tell the Human that they have to decide it themselves.`
        : 'Nothing was approved; a Delegate may reject it.'
    }`,
    {
      ...(isPosting ? { id } : { field: 'approverKind' }),
      reason: 'TAX_LEFT_OUT_NEEDS_PERSON',
      documents: left.map(([name]) => ({
        schemaName: ModelNameEnum.SalesInvoice,
        name,
      })),
    }
  );
}
