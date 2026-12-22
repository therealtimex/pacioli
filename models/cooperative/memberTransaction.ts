/**
 * Pacioli (#113 C2, core2 r186): a cooperative's business with members kept
 * apart from business with others (Law 17/2023 Art. 4.1, 4.22, 85.1;
 * plan-113 C2; Product/UX W4 in PRODUCTUX-words-113.md).
 *
 * A Vietnamese sales or purchase invoice takes `memberTransaction`:
 * `internal` (with a member) or `external` (with others).
 * - On a draft of a company that is a cooperative on the invoice's date,
 *   an empty mark is set: internal when the party is an official member
 *   that day, external otherwise. It is set again when a later edit
 *   changes the draft's party or date without sending the mark, if the
 *   mark is the one computed for the old party and date (an official
 *   member's "With others" stays). A posted invoice's mark is never
 *   recomputed. It is part of the approved content when set
 *   (postingContent, shape 7), so changing it after approval makes the
 *   approval stale.
 * - `internal` for a party who isn't an official member that day is refused
 *   (Art. 4.1: official members only). An official member's invoice may be
 *   marked external (business outside a written agreement).
 * - memberBusiness(from, to): posted invoices' revenue and costs, internal
 *   and external, the internal ratio against the charter's lowest (listed,
 *   never refused), and invoices with no mark, counted as external
 *   (Art. 85.1). The ratio is of the side the charter in force on `to`
 *   measures use by (task d113, Product/UX k113 Q5): costs when it is
 *   purchases from members, revenue otherwise (and with no charter).
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  charterChanges,
  charterOn,
  COOPERATIVE,
  memberRows,
  memberStatusOn,
  percentWords,
} from 'models/cooperative/cooperative';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

export const MEMBER_TRANSACTION = 'memberTransaction';
export type MemberTransaction = 'internal' | 'external';

export class MemberTransactionError extends ValidationError {
  code: string;
  constructor(
    code: string,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'MemberTransactionError';
    this.code = code;
    this.more = { code, field: MEMBER_TRANSACTION, ...more };
  }
}

const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];
const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** Invoice.validate: set an empty mark, refuse internal for a non-member. */
export async function applyMemberTransaction(doc: Doc): Promise<void> {
  if (!INVOICES.includes(doc.schemaName)) return;
  if (!doc.fyo.getField(doc.schemaName, MEMBER_TRANSACTION)) return;
  if (doc.submitted || doc.cancelled) return;
  const date = day(doc.get('date'));
  const party = String(doc.get('party') ?? '');
  if (!date || !party) return;
  if ((await organizationTypeOn(doc.fyo, date)) !== COOPERATIVE) return;

  const rows = await memberRows(doc.fyo);
  const isOfficial = (p: string, d: string) => {
    const st = memberStatusOn(rows, p, d);
    return !!st && 'kind' in st && st.kind === 'official';
  };
  const status = memberStatusOn(rows, party, date);
  const official = isOfficial(party, date);
  let mark = String(doc.get(MEMBER_TRANSACTION) ?? '');
  // A saved draft whose party or date changed while its mark didn't, and
  // whose mark is what Pacioli computes for the old party and date: it
  // follows the new ones (verifier-2 r186 S3-1). A mark sent with the
  // change, or an official member's "With others", is the owner's.
  if (mark && doc.inserted) {
    const stored = (
      (await doc.fyo.db.getAllRaw(doc.schemaName, {
        fields: ['party', 'date', MEMBER_TRANSACTION],
        filters: { name: String(doc.name) },
      })) as Record<string, unknown>[]
    )[0];
    if (
      stored &&
      String(stored[MEMBER_TRANSACTION] ?? '') === mark &&
      (String(stored.party ?? '') !== party || day(stored.date) !== date)
    ) {
      // Only a mark Pacioli would have set for the stored party and date
      // follows the change; the owner's own choice stays (task c113 v1 S2).
      const was = isOfficial(String(stored.party ?? ''), day(stored.date));
      if (mark === (was ? 'internal' : 'external')) mark = '';
    }
  }
  if (!mark) {
    await doc.set(MEMBER_TRANSACTION, official ? 'internal' : 'external');
    return;
  }
  if (mark === 'internal' && !official) {
    const what =
      status && 'kind' in status ? 'an associate member' : 'not a member';
    throw new MemberTransactionError(
      'MEMBER_TRANSACTION_NOT_MEMBER',
      `Only business with an official member under the cooperative's agreement is business with members (Art. 4). ${party} is ${what} on ${date}, so this invoice is with others. Mark it With others, or record ${party} as an official member from ${date} first. Nothing was saved.`,
      {
        party,
        date,
        memberKind: status && 'kind' in status ? status.kind : null,
      }
    );
  }
}

/** A calendar day `n` days from `d` (YYYY-MM-DD), in UTC arithmetic. */
function shiftDay(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00.000Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** "1,000,000": whole đồng, as the cooperative's words write amounts. */
const dong = (v: number) =>
  Math.round(v)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export interface MemberBusinessSide {
  internal: string;
  external: string;
  /** Of `external`: invoices with no mark (before the mark existed). */
  unmarked: string;
  total: string;
}

export interface MemberBusiness {
  from: string;
  to: string;
  revenue: MemberBusinessSide;
  costs: MemberBusinessSide;
  /**
   * task d113: the side the ratio is of, as the charter on `to` measures
   * use: `costs` for purchases from members, else `revenue`.
   */
  ratioSide: 'revenue' | 'costs';
  /** That side's internal over its total, in hundredths of a percent. */
  internalRatio: number | null;
  /** The charter's lowest on `to`, hundredths; null when it sets none. */
  minInternalRatio: number | null;
  below: boolean;
  /** Invoices with no mark, counted as external (Art. 85.1). */
  unmarkedInvoices: MemberBusinessInvoice[];
  words: string[];
}

/**
 * An invoice counted as external for want of a mark: its party, calendar
 * day and amount before tax in the company's currency (task k113,
 * Product/UX S3-3: the owner judges each without opening it).
 */
export interface MemberBusinessInvoice {
  schemaName: string;
  name: string;
  party: string;
  date: string;
  netTotal: string;
}

export async function memberBusiness(
  fyo: Fyo,
  from: string,
  to: string
): Promise<MemberBusiness> {
  const marked = !!fyo.getField(ModelNameEnum.SalesInvoice, MEMBER_TRANSACTION);
  const unmarkedInvoices: MemberBusinessInvoice[] = [];
  const side = async (schemaName: string) => {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'party',
        'date',
        'netTotal',
        'exchangeRate',
        'submitted',
        'cancelled',
        ...(marked ? [MEMBER_TRANSACTION] : []),
      ],
      // task m113 (c113 follow-up 2): the period is filtered in the query.
      // A day's margin each side, since a till sale's date is an instant
      // whose calendar day is local; the exact day is checked below.
      filters: {
        submitted: true,
        cancelled: false,
        date: ['>=', shiftDay(from, -1), '<', shiftDay(to, 2)],
      },
    })) as Record<string, unknown>[];
    let internal = 0;
    let external = 0;
    let unmarked = 0;
    for (const r of rows) {
      const d = day(r.date);
      if (d < from || d > to) continue;
      // netTotal is in the invoice's currency; the ratio is in the
      // company's, as baseGrandTotal (netTotal x exchangeRate).
      const rate = Number(r.exchangeRate) || 1;
      const net = inBooks(fyo.pesa(r.netTotal as string), rate).float;
      const mark = marked ? String(r[MEMBER_TRANSACTION] ?? '') : '';
      if (mark === 'internal') internal += net;
      else {
        external += net;
        if (!mark) {
          unmarked += net;
          unmarkedInvoices.push({
            schemaName,
            name: String(r.name),
            party: String(r.party ?? ''),
            date: d,
            netTotal: net.toFixed(2),
          });
        }
      }
    }
    return { internal, external, unmarked };
  };
  const s = await side(ModelNameEnum.SalesInvoice);
  const p = await side(ModelNameEnum.PurchaseInvoice);
  const fmt = (x: {
    internal: number;
    external: number;
    unmarked: number;
  }) => ({
    internal: x.internal.toFixed(2),
    external: x.external.toFixed(2),
    unmarked: x.unmarked.toFixed(2),
    total: (x.internal + x.external).toFixed(2),
  });
  const rules = charterOn(await charterChanges(fyo), to);
  // task d113: a purchasing cooperative's members are its suppliers, so its
  // business with members is measured on the costs side.
  const ratioSide = rules?.useMeasure === 'purchases' ? 'costs' : 'revenue';
  const measured = ratioSide === 'costs' ? p : s;
  const total = measured.internal + measured.external;
  const internalRatio =
    total > 0 ? Math.round((measured.internal / total) * 10000) : null;
  const min = rules?.minInternalRatio ?? null;
  const below = min !== null && internalRatio !== null && internalRatio < min;
  const words: string[] = [];
  if (internalRatio !== null)
    words.push(
      `Business with members: ${dong(measured.internal)} of ${dong(
        total
      )} ${ratioSide}, ${percentWords(internalRatio)}${
        min === null
          ? '.'
          : below
          ? `, below the charter's ${percentWords(min)}.`
          : `. The charter's lowest is ${percentWords(min)}.`
      }`
    );
  if (unmarkedInvoices.length)
    words.push(
      "Invoices from before the mark count as business with others, as the law has it when the two aren't kept apart (Art. 85)."
    );
  return {
    from,
    to,
    revenue: fmt(s),
    costs: fmt(p),
    ratioSide,
    internalRatio,
    minInternalRatio: min,
    below,
    unmarkedInvoices,
    words,
  };
}
