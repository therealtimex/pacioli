/**
 * Pacioli (#258, task vt1): the end of Vietnam's 8 % VAT rate, on the tools'
 * and the approvals' side. The rule is the core's
 * (models/regionalModels/vn/vatCut.ts); here are its words and what each path
 * does with it:
 *
 * - a new sales draft on the 8 % template after the cut is refused
 *   (`assertSaleInCut`, VAT_CUT_ENDED), called on the saved draft inside its
 *   transaction, so nothing is kept. Never from validateContent: the cash
 *   forecast previews 2027 periods through it;
 * - a bill is kept as the supplier issued it, with a note;
 * - `vatCutNote` is that note, on a draft's answer and on the approval. It is
 *   display only: not hashed, not signed, and approving is still possible.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  VatCutLine,
  VatCutReading,
  shipmentDay,
  unitsLeftAtCut,
  usualTemplate,
  vatCutDay,
  vatCutReading,
  vatCutSpans,
  vatInvoiceDate,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { VN_VAT_CUT_CATEGORY } from 'regional/vnVatCut';
import { AgentToolError, FieldIssue, validationError } from './errors';
import { s } from './spec';

export const VAT_CUT_ENDED = 'VAT_CUT_ENDED';
const VAT_CUT_OUT = 'VAT-8-OUT';

export const deliveredOnInput = {
  deliveredOn: s.optional(
    s.date(
      "Issue 258, a company in Vietnam: the day the goods were delivered or the service completed, YYYY-MM-DD, never the day money was received, for a sale invoiced after the 8% VAT rate ended but delivered while it ran. Give it only when the Human or a document says so; never to get past a refusal. It is written into the 8% lines' descriptions, which the approver signs and the buyer sees. Not after the invoice's date. When the goods left on a posted shipment, its date is used and another is refused. It is recorded only where it decides, and it only keeps a line that is on VAT-8-OUT: if the item has already moved to another rate, give that line's tax as VAT-8-OUT too (items[].tax, or lineTaxes). On update_draft_invoice give it again to keep it."
    )
  ),
};

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** What is wrong with a stated delivery day, before anything is built. */
export async function deliveredOnIssues(
  fyo: Fyo,
  input: { schemaName: string; date?: string; deliveredOn?: string }
): Promise<FieldIssue[]> {
  const { deliveredOn, date } = input;
  if (deliveredOn === undefined) return [];
  const issue = (message: string) => [{ field: 'deliveredOn', message }];
  if (!isVietnamCompany(fyo))
    return issue(
      "is for a company in Vietnam, and this one isn't. Leave it out"
    );
  if (input.schemaName !== ModelNameEnum.SalesInvoice)
    return issue(
      "is for sales. A supplier's bill goes by its own invoice date: give invoiceDate"
    );
  if (date && deliveredOn > date)
    return issue(`${deliveredOn} is after the invoice date ${date}`);
  const [first] = await vatCutSpans(fyo);
  if (deliveredOn < first.from)
    return issue(
      `${deliveredOn} is before the 8% rate began on ${first.from} (${first.basis})`
    );
  return [];
}

/** The refusal's sentence for one line, in the agent's words. */
function refusalOf(
  r: VatCutReading,
  l: VatCutLine,
  options: { mayState: boolean; ofOrder: boolean }
): string {
  const head = `line ${l.line}, ${l.item}: the 8% VAT rate ended on ${l.through} (${l.basis}), and`;
  // An order's line can have left on several days, and `day` is the last:
  // the part that left in time still takes 8 %, invoiced by itself.
  if (l.of === 'shipment' && options.ofOrder) {
    const rest = l.usual
      ? `${l.usual}, the usual rate, or another template`
      : 'another template (get_company_context.taxTemplates)';
    return `${head} the last of its goods were shipped on ${l.day}. If part of the line left by ${r.cut.through}, invoice that quantity first, on its own invoice, at 8%; then the rest with ${rest}. If none of it did, use that tax for the whole line.`;
  }
  const day =
    l.of === 'shipment'
      ? `its goods were shipped on ${l.day}`
      : l.of === 'stated'
      ? `deliveredOn is ${l.day}`
      : `this sale is dated ${l.day}`;
  const use = l.usual
    ? `Use ${l.usual}, the usual rate, or another template.`
    : 'Use another template (get_company_context.taxTemplates).';
  const state =
    options.mayState && l.of === 'invoice'
      ? ` If the goods were delivered or the service completed by ${r.cut.through}, give deliveredOn (never the day money was received); for an invoice that replaces one of that time, the original's delivery day.`
      : '';
  return `${head} ${day}. ${use}${state}`;
}

/**
 * Refuses a sales draft with a line on the 8 % template after the cut, or a
 * stated delivery day that isn't its shipment's. Call it on the saved draft,
 * inside the transaction that made it.
 */
export async function assertSaleInCut(
  doc: Doc,
  options: {
    /** The input a line's tax is changed on. */
    field: (line: number) => string;
    deliveredOn?: string;
    /** Whether the tool takes deliveredOn. */
    mayState?: boolean;
    /** What the refusal left as it was. */
    kept?: string;
  }
): Promise<void> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return;
  const reading = await vatCutReading(doc);
  if (!reading) return;
  const { deliveredOn, mayState = true, kept = 'Nothing was saved.' } = options;
  const other = reading.lines.find(
    (l) => deliveredOn && l.of === 'shipment' && l.day !== deliveredOn
  );
  if (other)
    throw validationError([
      {
        field: 'deliveredOn',
        message: `line ${other.line}, ${
          other.item
        }: its goods left on a posted shipment dated ${
          other.day
        }, so that day is used, not ${String(
          deliveredOn
        )}. Leave deliveredOn out. ${kept}`,
      },
    ]);
  const ended = reading.lines.filter((l) => l.ended);
  if (!ended.length) return assertUnitsLeft(doc, reading, options.field, kept);
  const issues: FieldIssue[] = ended.map((l, i) => ({
    field: options.field(l.line),
    message: `${refusalOf(reading, l, {
      mayState,
      ofOrder: !doc.backReference,
    })}${i === ended.length - 1 ? ` ${kept}` : ''}`,
    code: VAT_CUT_ENDED,
    params: {
      line: l.line,
      item: l.item,
      tax: l.tax,
      usual: l.usual,
      through: l.through,
      basis: l.basis,
      day: l.day,
      of: l.of,
    },
  }));
  throw cutEnded(issues);
}

function cutEnded(issues: FieldIssue[]) {
  const err = validationError(issues);
  return new AgentToolError(err.code, err.message, {
    ...err.details,
    reason: VAT_CUT_ENDED,
    draftCode: VAT_CUT_ENDED,
  });
}

/**
 * Issue 264: each unit that left in time is billed at 8 % once. The day read
 * for a draft leaves out the drafts made after it, so what those already have
 * at 8 % is counted here, when it is saved.
 */
async function assertUnitsLeft(
  doc: Doc,
  reading: VatCutReading,
  field: (line: number) => string,
  kept: string
): Promise<void> {
  const rows = (doc.items ?? []) as Doc[];
  const spans = await vatCutSpans(doc.fyo);
  const asked = new Map<string, { line: VatCutLine; quantity: number }>();
  for (const line of reading.lines) {
    const row = rows[line.line - 1];
    if (line.of !== 'shipment' || !row.orderItem) continue;
    const key = String(row.orderItem);
    const quantity = Number(row.quantity) + (asked.get(key)?.quantity ?? 0);
    asked.set(key, { line: asked.get(key)?.line ?? line, quantity });
  }
  const issues: FieldIssue[] = [];
  for (const [orderItem, { line: l, quantity }] of asked) {
    const { through } = reading.cut;
    const left = await unitsLeftAtCut(doc, orderItem, through, spans);
    if (quantity <= left.units + 1e-6) continue;
    const rest = l.usual ?? 'another template';
    const { uncredited } = left;
    // Goods that left in time aren't sent to 10 % when a credit note is due.
    const enough = uncredited.units > 0 && quantity <= uncredited.after + 1e-6;
    const credit = uncredited.units
      ? ` Goods of this order line came back and have no credit note yet. If they are billed on ${uncredited.on.join(
          ', '
        )}, post the credit note for them there first (or lower it, while it is a draft)${
          enough
            ? ', then save this draft again at 8%.'
            : `: this draft can then have ${uncredited.after} at 8%.`
        }`
      : '';
    const later = enough
      ? ` Don't move units that left by ${through} to ${rest}.`
      : ` Units that left later go on an invoice of their own with ${rest}; units that came back aren't billed.`;
    issues.push({
      field: field(l.line),
      message: `line ${l.line}, ${l.item}: ${
        left.shipped
      } units of this order line left by ${through}, the last day of the 8% rate, and didn't come back.${
        left.others.length
          ? ` Already billed at 8%, in whole or in part: ${left.others.join(
              ', '
            )}.`
          : ''
      } So this draft can have ${
        left.units
      } at 8%, not ${quantity}.${credit}${later} ${kept}`,
      code: VAT_CUT_ENDED,
      params: {
        line: l.line,
        item: l.item,
        tax: l.tax,
        usual: l.usual,
        through,
        units: left.units,
        others: left.others.join(', '),
        uncredited: uncredited.units,
        afterCredit: uncredited.after,
        creditFirst: uncredited.units ? uncredited.on.join(', ') : '',
      },
    });
  }
  if (issues.length) throw cutEnded(issues);
}

/**
 * The same refusal of a recurring document's draft: no delivery day can be
 * given there, and its period stays due. Null for another error.
 */
export function recurringCutRefusal(err: unknown): AgentToolError | null {
  if (!(err instanceof AgentToolError)) return null;
  if (err.details?.draftCode !== VAT_CUT_ENDED) return null;
  const issues = (err.details.issues ?? []) as FieldIssue[];
  const p = (issues[0]?.params ?? {}) as Record<string, string | null>;
  const lines = issues
    .map((i) => {
      const at = i.params as { line: number; item: string };
      return `line ${at.line}, ${at.item}`;
    })
    .join('; ');
  return new AgentToolError(
    err.code,
    `${lines}: the 8% VAT rate ended on ${String(p.through)} (${String(
      p.basis
    )}), and this document is dated ${String(
      p.day
    )}. The period stays due until it is drafted. Draft the periods up to ${String(
      p.through
    )} first, since a changed template changes them too; then change the body's tax ${
      p.usual ? `to ${p.usual}, the usual rate, or another template,` : ''
    } with update_recurring_template and call draft_due_recurring again. If the Human says this period's goods or service were delivered by ${String(
      p.through
    )}, draft it by hand with create_draft_sales_invoice and deliveredOn. The period still stays due: when draft_due_recurring drafts it after the change, discard that second draft (discard_draft), which closes the period.`.replace(
      'tax  with',
      'tax with'
    ),
    err.details
  );
}

/** An 8 % line of an invoice dated after the cut, with the owner's sentence. */
export interface VatCutNoteLine {
  line: number;
  item: string;
  tax: string;
  usual: string | null;
  /** The day that decides, and what it is the date of. */
  day: string;
  of: VatCutLine['of'];
  /** After the cut's last day; false: delivered while it ran. */
  ended: boolean;
  words: Words;
}

export interface VatCutNote {
  side: 'sales' | 'purchase';
  invoiceDate: string;
  through: string;
  basis: string;
  /** Whether any line's day is after the cut. */
  ended: boolean;
  lines: VatCutNoteLine[];
  /** For the agent: every sentence, in English. */
  message: string;
}

function wordsOf(r: VatCutReading, l: VatCutLine, printed: boolean): Words {
  const at = dmy(l.day);
  const last = dmy(r.cut.through);
  const en = `Line ${l.line}, ${l.item}`;
  const vi = `Dòng ${l.line}, ${l.item}`;
  const pl = `Wiersz ${l.line}, ${l.item}`;
  const basis = r.cut.basis;
  if (r.side === 'purchase')
    return printed
      ? {
          en: `${en}: the supplier’s invoice is dated ${at} and charges 8%, which ended on ${last} (${basis}). Pacioli kept it as issued. 8% can still be right if the goods or service were delivered by ${last}. If they were delivered later, ask the supplier to correct it. Ask your accountant whether the input VAT can be deducted.`,
          vi: `${vi}: hóa đơn của nhà cung cấp ghi ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Pacioli giữ nguyên như hóa đơn. Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}. Nếu giao sau ngày đó, hãy đề nghị nhà cung cấp điều chỉnh hoặc thay thế hóa đơn. Hãy hỏi kế toán về việc khấu trừ thuế đầu vào.`,
          pl: `${pl}: faktura dostawcy ma datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Pacioli zostawiło ją tak, jak ją wystawiono. 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}. Jeśli później, poproś dostawcę o korektę. Zapytaj księgowego, czy VAT naliczony można odliczyć.`,
        }
      : {
          en: `${en}: this bill is dated ${at} in the books and charges 8%, which ended on ${last} (${basis}). Check the date printed on the supplier’s invoice. If it is ${last} or earlier, 8% is right: ask your agent to add that date. If it is later, 8% can still be right if the goods or service were delivered by ${last}; if not, ask the supplier to correct it. Ask your accountant whether the input VAT can be deducted.`,
          vi: `${vi}: hóa đơn mua này ghi sổ ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Hãy xem ngày in trên hóa đơn của nhà cung cấp. Nếu là ngày ${last} hoặc sớm hơn thì 8% là đúng: hãy bảo trợ lý thêm ngày đó. Nếu muộn hơn, 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}; nếu không, hãy đề nghị nhà cung cấp điều chỉnh hoặc thay thế hóa đơn. Hãy hỏi kế toán về việc khấu trừ thuế đầu vào.`,
          pl: `${pl}: ta faktura zakupu ma w księgach datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Sprawdź datę na fakturze dostawcy. Jeśli to ${last} lub wcześniej, 8% jest poprawne: poproś agenta o dodanie tej daty. Jeśli później, 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}; jeśli nie, poproś dostawcę o korektę. Zapytaj księgowego, czy VAT naliczony można odliczyć.`,
        };
  if (!l.ended)
    return l.of === 'shipment'
      ? {
          en: `${en}: 8% is kept, because the goods left on ${at} (the posted shipment), while the rate still applied. The invoice is dated later; it should have been issued on delivery, and a late one can be fined. This reading isn’t checked by an accountant yet.`,
          vi: `${vi}: giữ 8% vì hàng đã xuất ngày ${at} (theo phiếu giao hàng đã ghi sổ), khi thuế suất này còn hiệu lực. Hóa đơn ghi ngày sau đó; đúng ra phải lập khi giao hàng, và lập muộn có thể bị phạt. Cách hiểu này chưa được kế toán xác nhận.`,
          pl: `${pl}: zostaje 8%, bo towar wydano ${at} (zaksięgowane wydanie), gdy stawka jeszcze obowiązywała. Faktura ma późniejszą datę; należało ją wystawić przy wydaniu, a za spóźnioną grozi kara. Księgowy jeszcze tego nie sprawdził.`,
        }
      : {
          en: `${en}: 8% is kept, because whoever drafted this says the goods or service were delivered on ${at}. No shipment in the books shows it: check that date before you approve, and keep the delivery note or acceptance record. The day money was received doesn’t count. If this is a service billed after monthly reconciliation, ask your accountant: 10% may apply. An invoice issued after delivery can be fined as late. This reading isn’t checked by an accountant yet.`,
          vi: `${vi}: giữ 8% vì người lập hóa đơn khai rằng đã giao hàng hoặc hoàn thành dịch vụ ngày ${at}. Không có phiếu giao hàng nào trên sổ thể hiện việc này: hãy kiểm tra ngày đó trước khi duyệt, và lưu phiếu giao hàng hoặc biên bản nghiệm thu. Ngày nhận tiền không được tính. Nếu là dịch vụ lập hóa đơn sau khi đối soát hằng tháng, hãy hỏi kế toán: có thể phải áp dụng 10%. Hóa đơn lập sau khi giao có thể bị phạt vì lập muộn. Cách hiểu này chưa được kế toán xác nhận.`,
          pl: `${pl}: zostaje 8%, bo osoba, która to przygotowała, podaje, że towar lub usługę dostarczono ${at}. Żadne wydanie w księgach tego nie pokazuje: sprawdź tę datę przed zatwierdzeniem i zachowaj dowód wydania lub protokół odbioru. Dzień otrzymania pieniędzy się nie liczy. Jeśli to usługa rozliczana po miesięcznym uzgodnieniu, zapytaj księgowego: może obowiązywać 10%. Za fakturę wystawioną po dostawie może grozić kara. Księgowy jeszcze tego nie sprawdził.`,
        };
  // Issued already (an imported e-invoice): the books keep what it says.
  if (printed)
    return {
      en: `${en}: the VAT invoice already issued to the customer is dated ${at} and charges 8%, which ended on ${last} (${basis}). Pacioli kept it as issued. 8% can still be right if the goods or service were delivered by ${last}. If they were delivered later, the issued invoice itself must be corrected, and the company owes the difference. Ask your accountant.`,
      vi: `${vi}: hóa đơn GTGT đã lập cho khách ghi ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Pacioli giữ nguyên như hóa đơn. Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}. Nếu giao sau ngày đó, phải lập hóa đơn điều chỉnh hoặc thay thế cho chính hóa đơn đã lập, và công ty phải nộp phần chênh lệch. Hãy hỏi kế toán.`,
      pl: `${pl}: faktura VAT wystawiona już klientowi ma datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Pacioli zostawiło ją tak, jak ją wystawiono. 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}. Jeśli później, trzeba skorygować samą fakturę, a firma dopłaca różnicę. Zapytaj księgowego.`,
    };
  const usual = l.usual ? ` (${l.usual})` : '';
  return {
    en: `${en}: this sale charges 8% VAT, but that rate ended on ${last} (${basis}) and the day that counts is ${at}. The usual rate is 10%${usual}. If 8% is wrong, the company owes the difference: don’t approve it, and ask your agent to correct it.`,
    vi: `${vi}: hóa đơn bán này tính thuế GTGT 8%, nhưng thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}), còn ngày tính thuế là ${at}. Thuế suất thông thường là 10%${usual}. Nếu 8% là sai, công ty phải nộp phần chênh lệch: đừng duyệt, và hãy bảo trợ lý sửa lại.`,
    pl: `${pl}: ta sprzedaż ma VAT 8%, ale ta stawka skończyła się ${last} (${basis}), a liczy się dzień ${at}. Zwykła stawka to 10%${usual}. Jeśli 8% jest błędne, firma dopłaca różnicę: nie zatwierdzaj i poproś agenta o poprawkę.`,
  };
}

/** The note on an invoice dated after the cut with 8 % lines; else null. */
export async function vatCutNote(doc: Doc): Promise<VatCutNote | null> {
  const r = await vatCutReading(doc);
  if (!r) return null;
  const printed = Boolean(
    r.side === 'purchase' ? doc.invoiceDate : doc.invoiceNumber
  );
  const lines = r.lines.map((l) => ({
    line: l.line,
    item: l.item,
    tax: l.tax,
    usual: l.usual,
    day: l.day,
    of: l.of,
    ended: l.ended,
    words: wordsOf(r, l, printed),
  }));
  return {
    side: r.side,
    invoiceDate: r.invoiceDate,
    through: r.cut.through,
    basis: r.cut.basis,
    ended: lines.some((l) => l.ended),
    lines,
    message: lines.map((l) => l.words.en).join(' '),
  };
}

/** `{ vatCut }` for an answer, only when there is something to say. */
export async function vatCutField(doc: Doc): Promise<{ vatCut?: VatCutNote }> {
  const note = await vatCutNote(doc);
  return note ? { vatCut: note } : {};
}

/**
 * An invoice made from a shipment that left while 8 % applied, dated after
 * it ended, whose lines take the usual rate because their items have moved
 * to it: nothing refuses that, so the answer says it. Lines whose tax the
 * caller stated are left alone. Some goods always took the usual rate, so it
 * only asks.
 */
export async function vatCutShipped(
  doc: Doc,
  stated: readonly { line: number }[] = []
): Promise<{
  vatCutShipped?: { shippedOn: string; lines: number[]; message: string };
}> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || !doc.backReference)
    return {};
  if (!isVietnamCompany(fyo) || doc.isReturn) return {};
  const spans = await vatCutSpans(fyo);
  if (!vatCutDay(spans, vatInvoiceDate(doc)).ended) return {};
  const usual = usualTemplate(VAT_CUT_OUT);
  const rows = ((doc.items ?? []) as Doc[])
    .map((row, i) => ({ row, line: i + 1 }))
    .filter(
      ({ row, line }) =>
        row.tax === usual && !stated.some((x) => x.line === line)
    );
  if (!rows.length || !(await fyo.db.exists(ModelNameEnum.Tax, VAT_CUT_OUT)))
    return {};
  const shippedOn = await shipmentDay(fyo, doc, rows[0].row);
  const cut = shippedOn && vatCutDay(spans, shippedOn);
  if (!cut || !cut.inForce) return {};
  const lines = rows.map((r) => r.line);
  const again = lines
    .map((line) => `{ line: ${line}, tax: "${VAT_CUT_OUT}" }`)
    .join(', ');
  return {
    vatCutShipped: {
      shippedOn,
      lines,
      message: `${rows
        .map((r) => `line ${r.line}, ${String(r.row.item ?? '')}`)
        .join(
          '; '
        )}: the goods left on ${shippedOn}, while the 8% VAT rate applied (to ${
        cut.through
      }), but take ${String(
        usual
      )} now. If they were at 8% then, discard this draft and draft it again with lineTaxes [${again}]. Goods that already took ${String(
        usual
      )} then stay as they are. If you don't know, ask the Human.`,
    },
  };
}

/**
 * At the till, with the price: the items still at 8 % after that rate ended.
 * The till goes on selling (its tax is the item's, which a cashier can't
 * change); the page tells the cashier to tell the owner.
 */
export async function vatCutAtTill(
  sale: Doc
): Promise<{ vatCut?: { through: string; items: string[] } }> {
  const r = await vatCutReading(sale);
  const items = [
    ...new Set((r?.lines ?? []).filter((l) => l.ended).map((l) => l.item)),
  ];
  return items.length ? { vatCut: { through: r!.cut.through, items } } : {};
}

/** A posted 8 % invoice of a VAT list, dated after the rate ended. */
export interface VatCutListed {
  schemaName: 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  party: string;
  invoiceDate: string;
  /** Whether 8 % ended before the day that decides, for any of its lines. */
  ended: boolean;
  lines: { line: number; day: string; of: VatCutLine['of']; ended: boolean }[];
}

/**
 * The invoices of a VAT list at 8 % that are dated after the rate ended:
 * those to check before the return is filed. They are only named; every
 * figure stays as posted. Credit notes keep the original's rate and aren't.
 */
export async function vatCutListed(
  fyo: Fyo,
  kind: 'sales' | 'purchase',
  rows: { invoice: string; party: string; rate: string; isReturn: boolean }[]
): Promise<VatCutListed[]> {
  const schemaName = kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice';
  const out: VatCutListed[] = [];
  for (const row of rows) {
    if (row.rate !== VN_VAT_CUT_CATEGORY || row.isReturn) continue;
    // Two rows at 8% (issue 289: one on the company's own template).
    if (out.some((d) => d.name === row.invoice)) continue;
    const r = await vatCutReading(
      await fyo.doc.getDoc(schemaName, row.invoice)
    );
    if (r)
      out.push({
        schemaName,
        name: row.invoice,
        party: row.party,
        invoiceDate: r.invoiceDate,
        ended: r.lines.some((l) => l.ended),
        lines: r.lines.map(({ line, day, of, ended }) => ({
          line,
          day,
          of,
          ended,
        })),
      });
  }
  return out;
}

export const VAT_CUT_LISTED_NOTE =
  "Posted at 8% and dated after the rate's last day. `ended`: 8% had ended by the day that decides (a bill goes by its own date); 8% can still be right if the goods or service were delivered by the last day, so ask the accountant before the return is filed. false: a sale delivered while the rate applied; the return counts it by its posting date, so ask the accountant whether its VAT belongs in the return for the period of delivery. No figure is changed here.";
