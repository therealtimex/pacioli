/**
 * Issue 407 (United States): a customer's mark as exempt from sales tax that
 * isn't what a draft sale has (models/regionalModels/us/taxExemption.ts).
 *
 * The approval page says so (`exemptionMoved`). And when the change came after
 * the request and could mean that tax is due, posting stops: after the
 * approval only the agent hears of it, and tax that wasn't charged is owed by
 * the company itself (finance-architect).
 *
 * How it is known: a request for an exempt sale keeps the customer's mark as
 * it was then, as an event (`customerExemption`), and this compares it with
 * the mark now. No times. Without such a note, or with one that can't be read,
 * the sale's own copy takes its place, as for an approval from before v0.4.73.
 *
 * The note isn't signed. It can make posting stop and never lets one through
 * that another check refuses, so nothing else may rely on it.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { companyTimeZoneSync, dateIn } from 'models/companyTimeZone';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { AGENT_APPROVAL_EVENT, recordApprovalEvent } from './approvalEvents';
import { documentContentOf } from './approvals';
import { configAuditsFor } from './auditLog';
import { AgentToolError } from './errors';
import { dateToISO } from './money';
import { dateWords } from './packs/lines';
import { inParts } from './salesAcrossPeriods';
import { markWords, StaleWhy, whyFields, whyWords } from './staleCause';
import { customerExemption, Exemption, taxesCharged } from './taxExemption';
import { leftOutRefusal, noteTaxesLeftOut } from './taxLeftOut';
import type { ExemptionMovedView } from './viewTypes';

const KIND = 'customerExemption';
type Content = Record<string, unknown>;
type Held = { certificate: string | null };
interface ExemptSale {
  name: string;
  customer: string;
  held: Held;
}
/** A request, alone or in a batch (`id`: the batch's), and what it signs. */
export interface AskedFor {
  id: string;
  status: string;
  action: string;
  name: string;
  snapshot: Content;
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const isSame = (a: Exemption, b: Exemption) =>
  !!a === !!b && (a?.certificate ?? null) === (b?.certificate ?? null);

/** Tax may be due: the mark is gone, or the sale's certificate isn't held. */
export const isRisk = (sale: Held, now: Exemption) =>
  !now || (!!sale.certificate && sale.certificate !== now.certificate);

/** An exempt sale by its content. A credit note keeps its invoice's copy. */
function exemptSale(name: string, snapshot: Content): ExemptSale | null {
  const c = documentContentOf(snapshot);
  if (c?.schemaName !== ModelNameEnum.SalesInvoice || c.returnAgainst)
    return null;
  const held = exemptionIn(c);
  return held && { name, customer: text(c.party), held };
}

async function marksNow(fyo: Fyo, customers: string[]) {
  const rows = await inParts(
    fyo,
    ModelNameEnum.Party,
    ['name', 'salesTaxExempt', 'exemptionCertificate'],
    'name',
    customers
  );
  return new Map(
    rows.map((r): [string, Exemption] => [
      text(r.name),
      exemptionIn({
        customerTaxExempt: Number(r.salesTaxExempt ?? 0),
        exemptionCertificate: r.exemptionCertificate,
      }),
    ])
  );
}

/**
 * Keeps the customers' marks with a request, when it is made. Never with one
 * that is decided: today's marks would then pass for what was approved.
 */
export async function noteExemptions(
  fyo: Fyo,
  id: string,
  documents: { name: string; snapshot: Content }[]
): Promise<void> {
  const sales = documents.flatMap((d) => exemptSale(d.name, d.snapshot) ?? []);
  if (!sales.length) return;
  const [request] = (await fyo.db.getAllRaw(
    id.startsWith('APB-') ? 'AgentApprovalBatch' : 'AgentApproval',
    { fields: ['status'], filters: { name: id } }
  )) as { status?: string }[];
  if (request?.status !== 'pending') return;
  await noteTaxesLeftOut(fyo, id, documents);
  const has = await fyo.db.getAllRaw(AGENT_APPROVAL_EVENT, {
    fields: ['name'],
    filters: { approval: id, kind: KIND },
  });
  if (has.length) return;
  const marks = await marksNow(
    fyo,
    sales.map((s) => s.customer)
  );
  await recordApprovalEvent(fyo, {
    approval: id,
    kind: KIND,
    schemaName: ModelNameEnum.SalesInvoice,
    name: sales.length === 1 ? sales[0].name : id,
    code: null,
    message: JSON.stringify(
      Object.fromEntries(
        sales.map((s) => [s.name, marks.get(s.customer) ?? null])
      )
    ),
    agentId: null,
    callKey: null,
  });
}

/** The marks an event kept; none of a value that isn't one. */
function marksIn(message: unknown): Map<string, Exemption> {
  const out = new Map<string, Exemption>();
  let kept: unknown;
  try {
    kept = JSON.parse(text(message));
  } catch {
    return out;
  }
  if (!kept || typeof kept !== 'object') return out;
  for (const [name, m] of Object.entries(kept as Content)) {
    if (m === null) out.set(name, null);
    else if (m && typeof m === 'object' && 'certificate' in m) {
      const { certificate } = m as Held;
      if (certificate === null || typeof certificate === 'string')
        out.set(name, { certificate });
    }
  }
  return out;
}

interface Kept {
  id: string;
  /** Its place among all events. */
  at: number;
  marks: Map<string, Exemption>;
}

/** Every request for one of `names` that kept a mark. */
async function keptFor(fyo: Fyo, names: string[]): Promise<Kept[]> {
  const of = { referenceType: ModelNameEnum.SalesInvoice };
  const ids = new Set<string>();
  for (const [schemaName, field] of [
    ['AgentApproval', 'name'],
    ['AgentApprovalBatchItem', 'batch'],
  ] as const)
    for (const r of await inParts(
      fyo,
      schemaName,
      [field, 'referenceType'],
      'referenceName',
      names
    ))
      if (r.referenceType === of.referenceType) ids.add(text(r[field]));
  const rows = await inParts(
    fyo,
    AGENT_APPROVAL_EVENT,
    ['name', 'approval', 'kind', 'message'],
    'approval',
    ids
  );
  return rows
    .filter((r) => r.kind === KIND)
    .map((r) => ({
      id: text(r.approval),
      at: Number(/(\d+)$/.exec(text(r.name))?.[1] ?? 0),
      marks: marksIn(r.message),
    }));
}

/**
 * Why requests no longer stand though their contents do, by document. Of those
 * that wait or are approved: a mark that changed since, when tax may be due
 * (`isRisk`). One that waits also when the approver would see less than was
 * noted, so that nobody approves without having seen it. And one that was
 * asked for again with another mark noted: the older must not come back beside
 * the newer when the mark does.
 */
export async function exemptionStops(
  fyo: Fyo,
  asked: AskedFor[],
  /** Whether it stands for a new request: then any other mark counts. */
  isForNew = false
): Promise<Map<string, StaleWhy>> {
  const out = new Map<string, StaleWhy>();
  const sales = asked.flatMap((a) => {
    const isOpen = ['pending', 'approved'].includes(a.status);
    const sale =
      isOpen && a.action === 'submit' ? exemptSale(a.name, a.snapshot) : null;
    return sale ? [{ ...a, ...sale }] : [];
  });
  if (!sales.length) return out;
  const marks = await marksNow(
    fyo,
    sales.map((s) => s.customer)
  );
  const kept = await keptFor(
    fyo,
    sales.map((s) => s.name)
  );
  for (const s of sales) {
    const now = marks.get(s.customer) ?? null;
    const own = kept.find((k) => k.id === s.id && k.marks.has(s.name));
    const before = own ? own.marks.get(s.name)! : s.held;
    const newer = kept
      .filter(
        (k) =>
          k.id !== s.id &&
          k.at > (own?.at ?? 0) &&
          k.marks.has(s.name) &&
          !isSame(k.marks.get(s.name)!, before)
      )
      .sort((a, b) => b.at - a.at)[0];
    const customer = {
      ...{ customer: s.customer, before, now, sale: s.held },
      ...(own ? {} : { unnoted: true as const }),
    };
    if (newer)
      out.set(s.name, {
        cause: 'EXEMPTION_ASKED_AGAIN',
        customer: { ...customer, newerRequest: newer.id },
      });
    else if (
      !isSame(before, now) &&
      (isForNew ||
        isRisk(s.held, now) ||
        (s.status === 'pending' && isRisk(s.held, before)))
    )
      out.set(s.name, { cause: 'CUSTOMER_EXEMPTION_CHANGED', customer });
  }
  return out;
}

/** The same for one. */
export const exemptionStop = async (
  fyo: Fyo,
  asked: AskedFor,
  isForNew = false
): Promise<StaleWhy | null> =>
  (await exemptionStops(fyo, [asked], isForNew)).get(asked.name) ?? null;

/**
 * Only a person approves while a sale has an exemption that its customer
 * doesn't: somebody has to have looked at the customer's paper. Asked at the
 * decision, of the books as they are then.
 */
export async function assertExemptionSeen(
  fyo: Fyo,
  /** The approval's or the batch's. */
  id: string,
  approverKind: string,
  documents: { name: string; snapshot: Content }[]
): Promise<void> {
  if (approverKind === 'human') return;
  const sales = documents.flatMap((d) => exemptSale(d.name, d.snapshot) ?? []);
  if (!sales.length) return;
  const unseen = await leftOutRefusal(fyo, id, approverKind, documents);
  if (unseen) throw unseen;
  const marks = await marksNow(
    fyo,
    sales.map((s) => s.customer)
  );
  const held = sales.filter((s) =>
    isRisk(s.held, marks.get(s.customer) ?? null)
  );
  if (!held.length) return;
  const named = held.slice(0, 5).map((s) => `${s.name} (${s.customer})`);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${
      id.startsWith('APB-') ? 'Approval batch' : 'Approval'
    } ${id}: only a person can approve it now. The customer no longer has the sales tax exemption that the sale has: ${named.join(
      ', '
    )}${
      held.length > 5 ? ', …' : ''
    }. Somebody has to look at the customer's certificate. Nothing was approved; a Delegate may reject it.`,
    {
      field: 'approverKind',
      reason: 'EXEMPTION_NEEDS_PERSON',
      documents: held.map((s) => ({
        schemaName: ModelNameEnum.SalesInvoice,
        name: s.name,
      })),
    }
  );
}

/** The posting's refusal; a decision's without `posting`. */
export function exemptionStopError(
  why: StaleWhy,
  of: { schemaName: string; name: string; status: string; snapshot: Content },
  /** "Approval APR-0001". */
  what: string,
  posting?: {
    by: 'agent' | 'person' | { till: string };
    details: Record<string, unknown>;
  }
): AgentToolError {
  const { customer, before, now, sale, newerRequest, unnoted } = why.customer!;
  const day = dateToISO(documentContentOf(of.snapshot)?.date);
  const then = `${day ? `${dateWords(day, 'en')}, ` : ''}the day of the sale`;
  const name = `${of.schemaName} ${of.name}`;
  const { by, details } = posting ?? { by: 'person', details: { field: 'id' } };
  const waysOn = () => {
    if (newerRequest)
      return by === 'agent'
        ? `Submit it again once ${newerRequest} is approved (${
            newerRequest.startsWith('APB')
              ? 'get_batch_approval'
              : 'get_approval'
          }). If that one was rejected or doesn't count any more either, tell the Human. Don't ask for approval of the sale again while it waits.`
        : `See ${newerRequest}.`;
    const which = now
      ? `which certificate held on ${then}`
      : `whether the customer was still exempt on ${then}`;
    if (!posting)
      return `The agent must ask for approval again; the new request shows both. Find out ${which}.`;
    if (by !== 'agent')
      return `Look at the customer's certificate, to see ${which}. If ${
        now ? "it is the sale's" : 'so'
      }, ${
        typeof by === 'object'
          ? `the cashier requests till session ${by.till}'s batch again (closing)`
          : 'ask for approval again; the page shows both'
      }. If not, the sale has to be changed first.`;
    const again = 'ask for approval again (request_approval)';
    const taxed =
      'ask the Human which tax the lines need, and give it in one full update_draft_invoice call, with everything the draft has: every line with its `account`, a discount and dueDate, as what is left out can be lost';
    return now
      ? `Ask the Human ${which}. If it is the sale's, ${again}. If it is the customer's of now, use update_draft_invoice with takeExemption: true and nothing else but schemaName and name, then ${again}. If neither did, ${taxed}. Then ${again}. Only a person can approve it while the sale has a certificate that the customer hasn't.`
      : `Ask the Human ${which}. If so, ${again}; only a person can approve it. If not, use update_draft_invoice with takeExemption: true and nothing else but schemaName and name. Then ${taxed}. Then ${again}.`;
  };
  const fact = newerRequest
    ? `${what} for ${name} doesn't count any more. ${whyWords(why)}.`
    : `${name}: ${customer}'s sales tax exemption changed after ${
        unnoted
          ? 'this sale was made'
          : of.status === 'approved'
          ? 'this sale was approved'
          : 'the request'
      } (${what}): from ${markWords(before)} to ${markWords(
        now
      )}. The sale has ${markWords(sale)}.`;
  return new AgentToolError(
    'APPROVAL_STALE',
    `${
      posting ? 'Nothing was posted.' : 'Nothing was approved.'
    } ${fact} ${waysOn()}`,
    { ...details, ...whyFields(why) }
  );
}

type Said = Record<'dated' | 'bare', HouseholdWords>;
/** finance-architect's words; `bare` when no record says since when. */
const WORDS: Record<ExemptionMovedView['kind'], Said> = {
  removed: {
    dated: {
      en: 'This sale counts as exempt from sales tax ({was}). On {day}, {customer}’s mark as exempt was taken away. Was the customer still exempt on {date}, the day of the sale? Look at the customer’s certificate. If so, you can approve the sale as it is. If not, reject it, and tell your agent which tax to charge. If tax is due and isn’t charged, your company may have to pay it itself.',
      vi: 'Đơn bán này được tính là miễn thuế bán hàng ({was}). Ngày {day}, dấu miễn thuế của {customer} đã bị bỏ. Vào ngày bán {date}, khách hàng còn được miễn thuế không? Hãy xem giấy chứng nhận của khách. Nếu còn, bạn có thể duyệt như hiện tại. Nếu không, hãy từ chối và cho agent biết cần tính thuế nào. Nếu phải thu thuế mà không thu, công ty có thể phải tự nộp.',
      pl: 'Ta sprzedaż liczy się jako zwolniona z podatku od sprzedaży ({was}). Dnia {day} usunięto oznaczenie zwolnienia klienta {customer}. Czy klient był jeszcze zwolniony {date}, w dniu sprzedaży? Sprawdź jego zaświadczenie. Jeśli tak, możesz zatwierdzić sprzedaż bez zmian. Jeśli nie, odrzuć ją i powiedz agentowi, jaki podatek naliczyć. Jeśli podatek się należy, a nie zostanie naliczony, firma może musieć zapłacić go sama.',
    },
    bare: {
      en: 'This sale counts as exempt from sales tax ({was}). {customer}’s mark as exempt was taken away since. Was the customer still exempt on {date}, the day of the sale? Look at the customer’s certificate. If so, you can approve the sale as it is. If not, reject it, and tell your agent which tax to charge. If tax is due and isn’t charged, your company may have to pay it itself.',
      vi: 'Đơn bán này được tính là miễn thuế bán hàng ({was}). Sau đó, dấu miễn thuế của {customer} đã bị bỏ. Vào ngày bán {date}, khách hàng còn được miễn thuế không? Hãy xem giấy chứng nhận của khách. Nếu còn, bạn có thể duyệt như hiện tại. Nếu không, hãy từ chối và cho agent biết cần tính thuế nào. Nếu phải thu thuế mà không thu, công ty có thể phải tự nộp.',
      pl: 'Ta sprzedaż liczy się jako zwolniona z podatku od sprzedaży ({was}). Oznaczenie zwolnienia klienta {customer} zostało później usunięte. Czy klient był jeszcze zwolniony {date}, w dniu sprzedaży? Sprawdź jego zaświadczenie. Jeśli tak, możesz zatwierdzić sprzedaż bez zmian. Jeśli nie, odrzuć ją i powiedz agentowi, jaki podatek naliczyć. Jeśli podatek się należy, a nie zostanie naliczony, firma może musieć zapłacić go sama.',
    },
  },
  changed: {
    dated: {
      en: 'This sale has another exemption certificate than {customer} has now. On the sale: {was}. Now, since {day}: {now}. Which one held on {date}, the day of the sale? If it is the one on the sale, you can approve it. If it is the new one, reject the sale and have your agent take it over. If neither held, reject it, and tell your agent which tax to charge.',
      vi: 'Giấy chứng nhận miễn thuế trên đơn bán này khác với giấy hiện nay của {customer}. Trên đơn bán: {was}. Hiện nay, từ ngày {day}: {now}. Vào ngày bán {date}, giấy nào có hiệu lực? Nếu là giấy trên đơn bán, bạn có thể duyệt. Nếu là giấy mới, hãy từ chối và yêu cầu agent lấy giấy mới vào đơn. Nếu không giấy nào có hiệu lực, hãy từ chối và cho agent biết cần tính thuế nào.',
      pl: 'Ta sprzedaż ma inne zaświadczenie o zwolnieniu niż {customer} ma teraz. Na sprzedaży: {was}. Teraz, od {day}: {now}. Które obowiązywało {date}, w dniu sprzedaży? Jeśli to ze sprzedaży, możesz ją zatwierdzić. Jeśli nowe, odrzuć ją i poleć agentowi je przejąć. Jeśli żadne, odrzuć ją i powiedz agentowi, jaki podatek naliczyć.',
    },
    bare: {
      en: 'This sale has another exemption certificate than {customer} has now. On the sale: {was}. Now: {now}. Which one held on {date}, the day of the sale? If it is the one on the sale, you can approve it. If it is the new one, reject the sale and have your agent take it over. If neither held, reject it, and tell your agent which tax to charge.',
      vi: 'Giấy chứng nhận miễn thuế trên đơn bán này khác với giấy hiện nay của {customer}. Trên đơn bán: {was}. Hiện nay: {now}. Vào ngày bán {date}, giấy nào có hiệu lực? Nếu là giấy trên đơn bán, bạn có thể duyệt. Nếu là giấy mới, hãy từ chối và yêu cầu agent lấy giấy mới vào đơn. Nếu không giấy nào có hiệu lực, hãy từ chối và cho agent biết cần tính thuế nào.',
      pl: 'Ta sprzedaż ma inne zaświadczenie o zwolnieniu niż {customer} ma teraz. Na sprzedaży: {was}. Teraz: {now}. Które obowiązywało {date}, w dniu sprzedaży? Jeśli to ze sprzedaży, możesz ją zatwierdzić. Jeśli nowe, odrzuć ją i poleć agentowi je przejąć. Jeśli żadne, odrzuć ją i powiedz agentowi, jaki podatek naliczyć.',
    },
  },
  nowExemptTaxed: {
    dated: {
      en: '{customer} has been marked as exempt from sales tax since {day}, and this sale charges {tax}. If the exemption covers this sale, reject it and have your agent take the tax off. If not, you can approve it.',
      vi: '{customer} được đánh dấu miễn thuế bán hàng từ ngày {day}, còn đơn bán này tính thuế {tax}. Nếu đơn này thuộc diện miễn thuế, hãy từ chối và yêu cầu agent bỏ thuế. Nếu không, bạn có thể duyệt.',
      pl: '{customer} ma od {day} oznaczenie zwolnienia z podatku od sprzedaży, a ta sprzedaż nalicza {tax}. Jeśli zwolnienie obejmuje tę sprzedaż, odrzuć ją i poleć agentowi usunąć podatek. Jeśli nie, możesz ją zatwierdzić.',
    },
    bare: {
      en: '{customer} is marked as exempt from sales tax now, and this sale charges {tax}. If the exemption covers this sale, reject it and have your agent take the tax off. If not, you can approve it.',
      vi: '{customer} hiện được đánh dấu miễn thuế bán hàng, còn đơn bán này tính thuế {tax}. Nếu đơn này thuộc diện miễn thuế, hãy từ chối và yêu cầu agent bỏ thuế. Nếu không, bạn có thể duyệt.',
      pl: '{customer} ma teraz oznaczenie zwolnienia z podatku od sprzedaży, a ta sprzedaż nalicza {tax}. Jeśli zwolnienie obejmuje tę sprzedaż, odrzuć ją i poleć agentowi usunąć podatek. Jeśli nie, możesz ją zatwierdzić.',
    },
  },
  nowExempt: {
    dated: {
      en: '{customer} has been marked as exempt from sales tax since {day}. This sale has no tax, but the sales tax report lists it as not taxed, not as exempt. If the exemption covers it, have your agent take over the mark before you approve it.',
      vi: '{customer} được đánh dấu miễn thuế bán hàng từ ngày {day}. Đơn bán này không có thuế, nhưng báo cáo thuế bán hàng xếp đơn vào mục không tính thuế, không phải miễn thuế. Nếu đơn này thuộc diện miễn thuế, hãy yêu cầu agent lấy dấu miễn thuế vào đơn trước khi bạn duyệt.',
      pl: '{customer} ma od {day} oznaczenie zwolnienia z podatku od sprzedaży. Ta sprzedaż nie ma podatku, ale raport podatku od sprzedaży podaje ją jako nieopodatkowaną, a nie jako zwolnioną. Jeśli zwolnienie ją obejmuje, poleć agentowi przejąć oznaczenie, zanim ją zatwierdzisz.',
    },
    bare: {
      en: '{customer} is marked as exempt from sales tax now. This sale has no tax, but the sales tax report lists it as not taxed, not as exempt. If the exemption covers it, have your agent take over the mark before you approve it.',
      vi: '{customer} hiện được đánh dấu miễn thuế bán hàng. Đơn bán này không có thuế, nhưng báo cáo thuế bán hàng xếp đơn vào mục không tính thuế, không phải miễn thuế. Nếu đơn này thuộc diện miễn thuế, hãy yêu cầu agent lấy dấu miễn thuế vào đơn trước khi bạn duyệt.',
      pl: '{customer} ma teraz oznaczenie zwolnienia z podatku od sprzedaży. Ta sprzedaż nie ma podatku, ale raport podatku od sprzedaży podaje ją jako nieopodatkowaną, a nie jako zwolnioną. Jeśli zwolnienie ją obejmuje, poleć agentowi przejąć oznaczenie, zanim ją zatwierdzisz.',
    },
  },
};
const NO_CERTIFICATE: HouseholdWords = {
  en: 'no certificate recorded',
  vi: 'chưa ghi giấy chứng nhận',
  pl: 'brak zapisanego zaświadczenia',
};
const paper = (e: Exemption) => e?.certificate || NO_CERTIFICATE;
const dayWords = (day: string): HouseholdWords => ({
  en: dateWords(day, 'en'),
  vi: dateWords(day, 'vi'),
  pl: day.split('-').reverse().join('.'),
});

/** The day the mark became what it is now, by its record; null without one. */
async function since(fyo: Fyo, customer: string, now: Exemption) {
  const last = (
    await configAuditsFor(fyo, ModelNameEnum.Party, customer, {
      withTime: true,
    })
  )
    .filter((r) => r.kind === 'PartySalesTaxExemptionChanged')
    .at(-1) as { at?: string | null; after?: unknown } | undefined;
  const after = last?.after as
    | { exempt?: boolean; certificate?: string | null }
    | undefined;
  if (
    !last?.at ||
    !after ||
    !isSame(
      after.exempt ? { certificate: after.certificate ?? null } : null,
      now
    )
  )
    return null;
  return dateIn(new Date(last.at), companyTimeZoneSync(fyo).timeZone);
}

/**
 * What the approver reads of a draft sale whose customer's mark is another
 * one now; null when they agree. Read live and shown only.
 */
export async function exemptionMovedNote(
  doc: Doc
): Promise<ExemptionMovedView | null> {
  if (!doc.fieldMap?.customerTaxExempt || doc.returnAgainst || !doc.party)
    return null;
  const customer = String(doc.party);
  const held = exemptionIn(doc as unknown as Content);
  const now = (await marksNow(doc.fyo, [customer])).get(customer) ?? null;
  if (isSame(held, now)) return null;
  const taxes = held ? [] : await taxesCharged(doc);
  const kind = held
    ? now
      ? 'changed'
      : 'removed'
    : taxes.length
    ? 'nowExemptTaxed'
    : 'nowExempt';
  const day = await since(doc.fyo, customer, now);
  return {
    kind,
    ...(held && isRisk(held, now) ? { needsPerson: true as const } : {}),
    words: fillReturnWords(WORDS[kind][day ? 'dated' : 'bare'], {
      was: paper(held),
      now: paper(now),
      day: day ? dayWords(day) : '',
      date: dayWords(dateToISO(doc.date) ?? ''),
      tax: taxes.join(', '),
      customer,
    }),
  };
}

/**
 * For the posting's answer: a sale that charged sales tax to a customer who is
 * marked as exempt. Once more, as the Human may have approved it unread.
 */
export async function customerExemptNow(doc: Doc): Promise<{
  customerExemptNow?: { taxes: string[]; message: string };
}> {
  if (!doc.fieldMap?.customerTaxExempt || doc.returnAgainst || !doc.party)
    return {};
  if (exemptionIn(doc as unknown as Content)) return {};
  const customer = String(doc.party);
  const now = await customerExemption(doc.fyo, customer);
  const taxes = now ? await taxesCharged(doc) : [];
  if (!taxes.length) return {};
  return {
    customerExemptNow: {
      taxes,
      message: `Tell the Human: ${customer} is marked as exempt from sales tax (${
        now?.certificate ?? NO_CERTIFICATE.en
      }), and ${String(doc.name)} charged ${taxes.join(
        ', '
      )}. If the exemption covers this sale, the customer is charged too much. Draft a credit note only when the Human says so. If it doesn't, nothing is to be done.`,
    },
  };
}
