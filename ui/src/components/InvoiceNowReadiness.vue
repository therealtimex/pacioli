<script setup lang="ts">
/**
 * Issue 120, InvoiceNow slice 1 (its screen): "InvoiceNow data", the
 * section at the end of the GST F5 page (GstF5Sheet), after "To look at",
 * from the view's `invoiceNow` (check_invoicenow_readiness for the
 * return's period), laid out as the lane's brief and Product/UX's sketch:
 * - shown only when not ready (the sheet decides: invoiceNowStatus);
 *   never printed and never in the CSV (`gst-f5-no-print`), not one of
 *   the things to look at;
 * - the h2 the status line's link scrolls to and focuses (tabindex -1);
 * - the lead: Pacioli only checks the data (Issue 120 in1c: the clause
 *   that it can't record everything yet went, as it records the UEN, the
 *   Peppol ID, the UUID and unit codes now);
 * - "Your company": each company lack, and its way out (the owner: the
 *   UEN in Settings, the address and (in1c) the Peppol ID through the
 *   agent, since Settings has neither; a viewer reads who acts: the owner
 *   adds the UEN, the owner asks the agent for the rest), then how many
 *   documents wait only on these;
 * - the documents with lacks of their own, by group (lib/gstF5:
 *   invoiceNowGroups): "Need a correction", "Check the customer" (the
 *   lane's S2-2: a sale lacking only its customer's address as posted),
 *   "Need details added" and (in1c) "Confirm older UENs", each heading
 *   with its count, one way-out line
 *   (the owner's or a viewer's words), then the rows by date: the
 *   document's name linked to its page, its date, its party, and each lack
 *   on its own line, worded from its code (S2-1: never the check's
 *   English); a note in a group to correct says to ask the accountant. Ten
 *   rows, then "Show all" (aria-expanded; focus stays on it). In1c: an
 *   older document whose UEN only the owner can confirm (no agent tool)
 *   is in "Confirm older UENs" when that is its only lack (Product/UX's
 *   as-built S3-1: one row per party and side, laid out as "Check the
 *   customer", the group's line the owner's), else it gets its own muted
 *   line saying so, in "Need details added" and "Check the customer".
 *   Issue 120
 *   sweep-3a2 (Product/UX S4-3): "Check the customer" is one row per
 *   customer (the owner's check is whether it is a business or a private
 *   person): the party, then its sales linked inline by date, joined by
 *   ", " as the page's other lists are, a credit note marked with its type
 *   in words; each reason once; its count still the documents'. The groups
 *   are 24 px apart and from the block above (their own space-y-6 and
 *   pt-3 under the section's 12 px), the rows 12 px (Product/UX S4-1);
 * - how many more the view didn't list, then, muted: the documents whose
 *   scope isn't known (to the page's own uncoded lines), those out of
 *   scope by reason, and the drafts and cancelled ones not checked.
 * Issue 120 L20 (readiness alignment, the lead 12-14):
 * - a Peppol ID not in IMDA's form in "Your company", its way out to set
 *   it again; a line posted at another GST rate in "Need a correction",
 *   the group's line then saying so (alone, or beside data missing); an
 *   SRCA-S document posted without its customer's GST number in "Need
 *   details added", its row with its own muted line and no link of its
 *   own (the owner confirms the number with the UEN, on the same page,
 *   where the document waits on both; otherwise nothing reaches it), the
 *   group's line saying the agent can't add it when it can add nothing;
 * - the owner's confirm page (`invoicenow-confirm`, its party's id): for
 *   the owner only, a link on each "Confirm older UENs" row, and on the
 *   owner's line of a "Need details added" or "Check the customer" row
 *   whose UEN only the owner confirms. Its words say what the page does;
 *   its accessible name adds the party. A viewer gets no link, and keeps
 *   the words saying the owner confirms it.
 * Issue 120 L24: a period starting before 1 November 2025 (2025-Q4) is
 * read from that day, while the return's boxes cover the whole period;
 * the view's `readFrom` then says so, one muted line under the lead, its
 * date as the page writes dates. None without it.
 * Issue 120 L25 (the lead's ui grant, 12-14):
 * - a credit note's (or debit note's) rate line in "Need a correction"
 *   says the fact only: its note's own line asks the accountant, once
 *   (Product/UX S4-1, the verifier's S4-D1); an invoice's keeps the
 *   accountant's words;
 * - a credit or debit note listed by document carries its mark, as the
 *   rows by party do (Product/UX S4-3);
 * - "Need a correction"'s line opens "Posted without it" only where every
 *   row was posted without data or at another GST rate: a row that lacks
 *   nothing (a negative price or quantity on an invoice) gets the plain
 *   "Already posted" (the verifier's S4-E1).
 * Issue 120, reversed invoices (Product/UX's sketch, the view's flag):
 * - shown also when the period is ready but has reversed documents (the
 *   sheet decides): then only the title, the lead, the read-from line and
 *   the tail;
 * - a reversed document is in no group (every group is something to do);
 *   the tail's first item names them: the count line, which says once
 *   that they get no InvoiceNow file, then one line per invoice, its notes
 *   after it ("credit notes" or "debit notes"), every name a link for the
 *   owner and a viewer alike, ten then Show all. A note that leaves with
 *   its invoice gets one more muted line there, naming its own lack;
 * - an invoice its notes credit in part gets one muted line after its
 *   lacks: what isn't credited yet, of the total, and the notes so far.
 *   Only where a credit note is the way out (Product/UX): on its own row
 *   in "Need a correction", and under its customer's row in "Check the
 *   customer", led there by its name; not in "Need details added" or
 *   "Confirm older UENs".
 */
import { computed, inject, reactive, ref } from 'vue';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { listNames } from '../lib/companies';
import { pack } from '../locales';
import {
  GST_F5_KEPT_OPEN,
  INVOICENOW_GROUPS,
  INVOICENOW_ROWS_SHOWN,
  invoiceNowGroups,
  invoiceNowLackKey,
  invoiceNowReasonKey,
  invoiceNowReversed,
  nothingAgentAdds,
  notSigned,
  onlySupplierGst,
  ownerConfirms,
  toCorrectOf,
  type GstF5InvoiceNow,
  type GstF5InvoiceNowDocument,
  type GstF5InvoiceNowGroup,
  type GstF5InvoiceNowLack,
} from '../lib/gstF5';

const props = defineProps<{
  /**
   * Issue 120 L24: with the view's `readFrom` (YYYY-MM-DD), only for a
   * period starting before 1 November 2025.
   */
  data: GstF5InvoiceNow & { readFrom?: string };
  /** The page lists the uncoded lines, for "See the lines" to go to. */
  uncodedListed: boolean;
}>();
const emit = defineEmits<{ (e: 'uncoded'): void }>();

const owner = computed(() => isOwnerSignIn());
/** Issue 120 L24: the day the section was read from, in the page's way. */
const readFrom = computed(() =>
  typeof props.data.readFrom === 'string' && props.data.readFrom
    ? day(props.data.readFrom)
    : ''
);
const groups = computed(() => invoiceNowGroups(props.data));
const shown = computed(() =>
  INVOICENOW_GROUPS.filter((g) => groups.value[g].length > 0)
);
/**
 * The groups opened past their first ten rows. Issue 120 sweep-3a2: under
 * the page, kept with its place (gstF5Kept, which the page provides), so
 * Back from a document finds them open; the page closes them on a fresh
 * visit or another period. Drawn with no page above it, its own, closed.
 */
const open = inject(
  GST_F5_KEPT_OPEN,
  () =>
    reactive<Record<GstF5InvoiceNowGroup, boolean>>({
      correction: false,
      customer: false,
      details: false,
      confirm: false,
    }),
  true
);
const rowsOf = (g: GstF5InvoiceNowGroup) =>
  open[g] ? groups.value[g] : groups.value[g].slice(0, INVOICENOW_ROWS_SHOWN);

/** The rate's words, which ask the accountant which template to use. */
const RATE_KEY = 'gstF5.invoiceNowData.lack.lineRateMismatch';

/**
 * A lack in the page's words (S2-1), never the check's. Issue 120 L25
 * (`factOnly`): on a row whose note line asks the accountant, the rate's
 * fact alone, so the row asks once.
 */
function lackWords(
  l: GstF5InvoiceNowLack,
  side: GstF5InvoiceNowDocument['side'] | null,
  factOnly = false
): string {
  const found = invoiceNowLackKey(l, side);
  const plural = found.plural;
  const key =
    factOnly && found.key === RATE_KEY ? `${RATE_KEY}Fact` : found.key;
  if (!plural) return t(key);
  return tn(key, l.lines.length, {
    lines: listNames(l.lines.map(String), pack(session.lang).locale),
  });
}

/** A company lack (the company as it stands now), in the present tense. */
const companyLackWords = (code: string) =>
  lackWords({ code, level: 'company', lines: [], fixed: false }, null);

/** The company lack's way out, for the owner: the UEN has its link. */
const inSettings = (code: string) => code === 'COMPANY_NO_UEN';

/**
 * The company lack's way out in words, the owner's or a viewer's: the UEN
 * the owner adds; the rest the agent adds (Settings has no field for
 * them). Issue 120 in1c (the lead's words): the Peppol ID says what it is,
 * the ID the company's Access Point registers, IMDA's 0195:SGUEN<UEN>.
 */
function companyWay(code: string): string {
  const C = 'gstF5.invoiceNowData.company';
  if (code === 'COMPANY_NO_PEPPOL_ID')
    return t(`${C}.${owner.value ? 'peppolWay' : 'peppolWayViewer'}`);
  // L20: an ID set but not in IMDA's form is set again, not added.
  if (code === 'COMPANY_PEPPOL_ID_FORM')
    return t(`${C}.${owner.value ? 'peppolFormWay' : 'peppolFormWayViewer'}`);
  if (owner.value) return t(`${C}.askAgent`);
  return t(inSettings(code) ? `${C}.ownerAdds` : `${C}.ownerAsksAgent`);
}

/** A group's heading, with its count. */
const titleOf = (g: GstF5InvoiceNowGroup) =>
  t(`gstF5.invoiceNowData.${g}.title`, { count: groups.value[g].length });

/**
 * Issue 120 L25 (the verifier's S4-E1): a lack to correct where nothing
 * is missing: the document carries what it posted, which InvoiceNow can't
 * take as it is.
 */
const LACKS_NOTHING: readonly string[] = ['LINE_NEGATIVE_ON_INVOICE'];

/**
 * "Need a correction"'s opener, by its rows' lacks to correct (lib/gstF5's
 * toCorrectOf, as its correctionRates: L30, a number not signed that
 * nothing clears is posted without data): L20, "posted with GST at a rate other than their
 * codes'" when every row was ('wayRate'), beside "posted without it" when
 * some were posted without data ('wayRateMixed'), "posted without it"
 * alone otherwise ('way'); L25, the plain "Already posted" ('wayPosted')
 * when a row was posted neither without data nor at another rate, so
 * neither opener is true of it.
 */
function correctionWay(
  docs: readonly GstF5InvoiceNowDocument[]
): 'way' | 'wayRate' | 'wayRateMixed' | 'wayPosted' {
  const rows = docs.map(toCorrectOf);
  const rate = (l: GstF5InvoiceNowLack) => l.code === 'LINE_RATE_MISMATCH';
  const missing = (l: GstF5InvoiceNowLack) =>
    !rate(l) && !LACKS_NOTHING.includes(l.code);
  if (rows.some((ls) => !ls.some((l) => rate(l) || missing(l))))
    return 'wayPosted';
  if (!rows.some((ls) => ls.some(rate))) return 'way';
  return rows.some((ls) => ls.some(missing)) ? 'wayRateMixed' : 'wayRate';
}

/** A group's way-out line: the owner's words, or a viewer's. */
function wayOf(g: GstF5InvoiceNowGroup): string {
  const D = 'gstF5.invoiceNowData';
  if (g === 'correction')
    return t(
      `${D}.correction.${correctionWay(groups.value.correction)}${
        owner.value ? '' : 'Viewer'
      }`
    );
  if (g === 'customer')
    // "as above" only when the correction group is above it.
    return groups.value.correction.length
      ? t(`${D}.customer.${owner.value ? 'way' : 'wayViewer'}`)
      : t(`${D}.customer.${owner.value ? 'wayAlone' : 'wayAloneViewer'}`);
  // A viewer reads who acts: the owner asks the agent, or (in1c) confirms
  // an older document's UEN, which no agent can.
  const viewer = owner.value ? '' : 'Viewer';
  if (g === 'confirm')
    return t(`${D}.confirm.${owner.value ? 'wayOwner' : 'wayViewer'}`);
  if (onlySupplierGst(groups.value.details))
    return t(`${D}.details.waySupplierGst${viewer}`);
  // L20: rows whose numbers weren't signed (beside an older UEN the owner
  // confirms), nothing the agent can add: it can't add them.
  return nothingAgentAdds(groups.value.details)
    ? t(`${D}.details.wayNotSigned${viewer}`)
    : t(`${D}.details.way${viewer}`);
}

/** A note in a group to correct: the accountant says how. */
const noteLine = (g: GstF5InvoiceNowGroup, d: GstF5InvoiceNowDocument) =>
  d.isReturn && (g === 'correction' || g === 'customer');

/**
 * Issue 120 in1c: the owner's own way out, on a row whose UEN only the
 * owner confirms: not in a group to correct (the new invoice carries it),
 * nor in "Confirm older UENs", whose line says it once for the group.
 */
const confirmLine = (g: GstF5InvoiceNowGroup, d: GstF5InvoiceNowDocument) =>
  ownerConfirms(d) && (g === 'customer' || g === 'details');
const confirmWords = computed(() =>
  t(
    `gstF5.invoiceNowData.details.${
      owner.value ? 'confirmOwner' : 'confirmViewer'
    }`
  )
);

/**
 * Issue 120 L20: the owner's confirm page for a party (its id, the posted
 * party link), linked for the owner only; none for a row without a party.
 */
const confirmLink = (party: string | null) =>
  owner.value && party
    ? { name: 'invoicenow-confirm', query: { party } }
    : null;
/** The link's accessible name: its words, then the party. */
const confirmLabel = (party: string | null) =>
  t('gstF5.invoiceNowData.confirm.linkLabel', { party: party ?? '' });

/**
 * Issue 120 L20: a row posted without its customer's GST number gets its
 * own muted line, with no link of its own: not in a group to correct (the
 * new invoice signs it). L30: only a document that also waits on its
 * UEN's confirmation is outside "Need a correction" (lib/gstF5's
 * toCorrectOf), so the line always says the owner confirms the number on
 * the same page (the UEN's link). Product/UX (B2 S4): it comes before the
 * owner's line, so the row ends on its action, "Confirm the UEN".
 */
const notSignedLine = (g: GstF5InvoiceNowGroup, d: GstF5InvoiceNowDocument) =>
  notSigned(d) && (g === 'customer' || g === 'details');
const notSignedWords = computed(() =>
  t(
    `gstF5.invoiceNowData.details.notSignedConfirm${
      owner.value ? '' : 'Viewer'
    }`
  )
);

/**
 * Issue 120 sweep-3a2 (Product/UX S4-3): "Check the customer", one row per
 * customer, in the order of its first sale: its sales by date, each reason
 * once, and the accountant's line when one is a credit note (for this
 * note, or these notes when there are two or more: the sweep-3a2 fix-up).
 * Issue 120 in1c (Product/UX's as-built S3-1): "Confirm older UENs" is
 * laid out the same, one row per party and side (a customer's words and a
 * supplier's stay apart), its reason once, no line of its own on a row.
 */
type PartyGroup = 'customer' | 'confirm';
const PARTY_GROUPS: readonly GstF5InvoiceNowGroup[] = ['customer', 'confirm'];
const byParty = (g: GstF5InvoiceNowGroup): g is PartyGroup =>
  PARTY_GROUPS.includes(g);
interface PartyRow {
  key: string;
  party: string | null;
  side: GstF5InvoiceNowDocument['side'];
  docs: GstF5InvoiceNowDocument[];
  reasons: string[];
  /** Its credit notes, for the accountant's line. */
  notes: number;
  /** In1c: a sale whose UEN only the owner confirms, for the owner's line. */
  confirm: boolean;
  /** L20: a sale whose number the owner confirms with its UEN (L30: the only kind here). */
  notSignedConfirm: boolean;
}
function partyRowsOf(g: PartyGroup): PartyRow[] {
  const rows = new Map<string, PartyRow>();
  for (const d of groups.value[g]) {
    const key = `${d.side}/${d.party ?? ''}`;
    const row = rows.get(key) ?? {
      key,
      party: d.party,
      side: d.side,
      docs: [],
      reasons: [],
      notes: 0,
      confirm: false,
      notSignedConfirm: false,
    };
    row.docs.push(d);
    for (const l of d.lacks) {
      const words = lackWords(l, d.side);
      if (!row.reasons.includes(words)) row.reasons.push(words);
    }
    if (noteLine(g, d)) row.notes++;
    if (confirmLine(g, d)) row.confirm = true;
    if (notSignedLine(g, d)) row.notSignedConfirm = true;
    rows.set(key, row);
  }
  // In1c: "Confirm older UENs" says its one lack for the row's documents,
  // "these documents" when there are two or more; one keeps its own words.
  if (g === 'confirm')
    for (const row of rows.values())
      if (row.docs.length > 1)
        row.reasons = [
          tn(
            `gstF5.invoiceNowData.confirm.rowLack.${
              row.side === 'sales' ? 'customer' : 'supplier'
            }`,
            row.docs.length
          ),
        ];
  return [...rows.values()];
}
const partyRows = computed<Record<PartyGroup, PartyRow[]>>(() => ({
  customer: partyRowsOf('customer'),
  confirm: partyRowsOf('confirm'),
}));
const partyRowsShown = (g: GstF5InvoiceNowGroup): PartyRow[] => {
  if (!byParty(g)) return [];
  const rows = partyRows.value[g];
  return open[g] ? rows : rows.slice(0, INVOICENOW_ROWS_SHOWN);
};
/** The rows "Show all" counts: the parties in a group by party. */
const rowTotal = (g: GstF5InvoiceNowGroup) =>
  byParty(g) ? partyRows.value[g].length : groups.value[g].length;
/**
 * The words "Show all" names its rows by: the key prefix of its showAll
 * and showFirst. In1c (the verifier's S4-a): "Confirm older UENs" says
 * customers or suppliers when its rows are all one side, both when mixed.
 */
function showOwn(g: GstF5InvoiceNowGroup): string {
  if (g !== 'confirm') return byParty(g) ? `${g}.` : '';
  const sides = new Set(partyRows.value.confirm.map((r) => r.side));
  if (sides.size > 1) return 'confirm.';
  return sides.has('sales') ? 'customer.' : 'confirm.suppliers.';
}
/**
 * The "Show all" button's words. Issue 120 sweep-3a2 (Product/UX S3-2):
 * "Check the customer" names what it counts, its customers (its title
 * counts the documents), as (in1c) "Confirm older UENs" does, its
 * customers, its suppliers, or both (showOwn); the other groups count
 * their rows.
 */
function showLabel(g: GstF5InvoiceNowGroup) {
  const own = showOwn(g);
  return open[g]
    ? t(`gstF5.invoiceNowData.${own}showFirst`, {
        count: INVOICENOW_ROWS_SHOWN,
      })
    : t(`gstF5.invoiceNowData.${own}showAll`, { count: rowTotal(g) });
}
/** "credit note", the document type's words, inside a sentence. */
const creditNote = computed(() => {
  const w = t('docType.SalesInvoice.return');
  return w.charAt(0).toLocaleLowerCase(pack(session.lang).locale) + w.slice(1);
});
/**
 * Issue 120 L25 (Product/UX S4-3): a note's mark, now on the rows listed
 * by document too: "credit note" on a sale's; "debit note" (the purchase
 * return's own words) on a purchase's, which "Confirm older UENs"'s
 * supplier rows used to mark "credit note".
 */
const debitNote = computed(() => {
  const w = t('docType.PurchaseInvoice.return');
  return w.charAt(0).toLocaleLowerCase(pack(session.lang).locale) + w.slice(1);
});
const noteMark = (d: GstF5InvoiceNowDocument) =>
  d.side === 'sales' ? creditNote.value : debitNote.value;

/**
 * A row still in a group whose notes credit it in part: what isn't
 * credited yet leads, then the total, then the notes so far, each amount
 * in the invoice's currency. Its notes' kind isn't named, so "credited"
 * serves a purchase's debit notes too.
 */
const R = 'gstF5.invoiceNowData.reversed';
const partly = (d: GstF5InvoiceNowDocument) =>
  !!d.credits && !d.credits.full && d.credits.notes.length > 0;
/**
 * Issue 120 (Product/UX, the partial line by party, with its S4): the line
 * shows where a credit note is the way out, "Need a correction" and "Check
 * the customer" (on a customer's row, one per partly credited invoice, by
 * date); not in "Need details added" (data outside the document clears
 * it) nor "Confirm older UENs" (the owner's confirmation does).
 */
const creditedLine = (g: GstF5InvoiceNowGroup, d: GstF5InvoiceNowDocument) =>
  partly(d) && (g === 'correction' || g === 'customer');
/**
 * The partial line in parts, so each amount stays whole with its currency
 * (the locale's `money` order) and the line breaks only after a comma or a
 * space, inside a note's name only when it is longer than the line. The
 * words are split around marks put in their placeholders, as SignedPosting
 * splits a sentence around its list. Chrome breaks before and after an
 * inline-block whatever the punctuation (a word joiner doesn't stop it), so
 * the punctuation a note touches with no space between, en "(" or vi ")."
 * and the comma after it, is part of the note's own text: its box carries
 * it, and an over-long name wraps inside the box with it.
 */
type CreditedPart =
  | { kind: 'text'; words: string }
  | { kind: 'money'; words: string }
  | { kind: 'notes'; units: { name: string; words: string }[] };
function creditedParts(d: GstF5InvoiceNowDocument): CreditedPart[] {
  const c = d.credits!;
  const money = (v: string): CreditedPart => ({
    kind: 'money',
    words: t(`${R}.money`, { currency: c.currency, amount: amt(v, c.currency) }),
  });
  const slots: Record<string, () => CreditedPart> = {
    '\u0001': () => money(c.left),
    '\u0002': () => money(c.total),
    '\u0003': () => ({
      kind: 'notes',
      units: c.notes.map((n) => ({ name: n.name, words: n.name })),
    }),
  };
  const words = t(`${R}.notYetCredited`, {
    left: '\u0001',
    total: '\u0002',
    notes: '\u0003',
  });
  const parts: CreditedPart[] = [];
  let text = '';
  for (const ch of words) {
    const slot = slots[ch];
    if (!slot) {
      text += ch;
      continue;
    }
    if (text) parts.push({ kind: 'text', words: text });
    text = '';
    parts.push(slot());
  }
  if (text) parts.push({ kind: 'text', words: text });
  // The words touching the notes, up to a space, move into the first
  // note's text and the last's; each note but the last takes its comma.
  parts.forEach((p, i) => {
    if (p.kind !== 'notes') return;
    const prev = parts[i - 1];
    const next = parts[i + 1];
    let before = '';
    let after = '';
    if (prev?.kind === 'text') {
      before = /\S*$/.exec(prev.words)![0];
      prev.words = prev.words.slice(0, prev.words.length - before.length);
    }
    if (next?.kind === 'text') {
      after = /^\S*/.exec(next.words)![0];
      next.words = next.words.slice(after.length);
    }
    const last = p.units.length - 1;
    p.units = p.units.map((u, j) => ({
      name: u.name,
      words: `${j ? '' : before}${u.name}${j < last ? ',' : after}`,
    }));
  });
  return parts.filter((p) => p.kind !== 'text' || p.words);
}

/**
 * The tail's first item: the reversed documents, counted as the view
 * counts them (the notes that leave with their invoices too), then one
 * line per invoice, ten before Show all, as the groups do.
 */
const reversedRows = computed(() => invoiceNowReversed(props.data));
const reversedCount = computed(() =>
  Math.max(
    props.data.counts.reversed ?? 0,
    props.data.documents.filter((d) => d.reversed).length
  )
);
const reversedOpen = ref(false);
const reversedShown = computed(() =>
  reversedOpen.value
    ? reversedRows.value
    : reversedRows.value.slice(0, INVOICENOW_ROWS_SHOWN)
);
const reversedShowLabel = computed(() =>
  reversedOpen.value
    ? t('gstF5.invoiceNowData.showFirst', { count: INVOICENOW_ROWS_SHOWN })
    : t('gstF5.invoiceNowData.showAll', { count: reversedRows.value.length })
);
/**
 * "credit note" or "credit notes" on a sale; "debit note(s)" on a purchase.
 * It takes the row, so the template never names the schema in text.
 */
const notesKind = (r: ReturnType<typeof invoiceNowReversed>[number]) =>
  tn(
    `${R}.${r.schemaName === 'SalesInvoice' ? 'creditNotes' : 'debitNotes'}`,
    r.notes.length
  );
/**
 * A note that leaves with its invoice, still lacking data of its own: its
 * lacks as the rows say them (a rate's fact only: the tail asks nothing).
 */
const leavingWords = (d: GstF5InvoiceNowDocument) =>
  t(`${R}.${d.side === 'sales' ? 'leavingCredit' : 'leavingDebit'}`, {
    name: d.name,
    lacks: d.lacks.map((l) => lackWords(l, d.side, true)).join(' '),
  });
const docLink = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});

/** More documents than the view listed (it lists at most 200). */
const notListed = computed(() =>
  Math.max(0, props.data.documentsToList - props.data.documentsListed)
);

/** "Not in InvoiceNow's scope: 2 (reverse charge 1, exempt purchase 1)." */
const outOfScope = computed(() => {
  const c = props.data.counts;
  if (!c.outOfScope) return '';
  const byReason = c.outOfScopeByReason.length
    ? c.outOfScopeByReason
    : [{ reason: '', documents: c.outOfScope }];
  return t('gstF5.invoiceNowData.outOfScope', {
    count: c.outOfScope,
    reasons: byReason
      .map((r) =>
        t('gstF5.invoiceNowData.reasonCount', {
          reason: t(invoiceNowReasonKey(r.reason)),
          count: r.documents,
        })
      )
      .join(', '),
  });
});

/** "Not checked: 1 draft, 1 cancelled.", each part only when there are some. */
const notChecked = computed(() => {
  const n = props.data.counts.notCounted;
  const parts = [
    ...(n.drafts ? [tn('gstF5.invoiceNowData.drafts', n.drafts)] : []),
    ...(n.cancelled ? [tn('gstF5.invoiceNowData.cancelled', n.cancelled)] : []),
  ];
  return parts.length
    ? t('gstF5.invoiceNowData.notChecked', { parts: parts.join(', ') })
    : '';
});
</script>

<template>
  <section
    class="gst-f5-no-print space-y-3"
    aria-labelledby="gst-f5-invoice-now-data"
    data-test="gst-f5-invoice-now-data"
  >
    <h2
      id="gst-f5-invoice-now-data"
      tabindex="-1"
      class="text-lg font-semibold"
    >
      {{ t('gstF5.invoiceNowData.title') }}
    </h2>
    <p class="text-sm text-text-muted" data-test="invoice-now-lead">
      {{ t('gstF5.invoiceNowData.lead') }}
    </p>
    <p
      v-if="readFrom"
      class="text-sm text-text-muted"
      data-test="invoice-now-read-from"
    >
      {{ t('gstF5.invoiceNowData.readFrom', { date: readFrom }) }}
    </p>

    <div
      v-if="data.companyLacks.length"
      class="space-y-1"
      data-test="invoice-now-company"
    >
      <h3 class="font-semibold">
        {{ t('gstF5.invoiceNowData.company.title') }}
      </h3>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li
          v-for="l in data.companyLacks"
          :key="l.code"
          :data-code="l.code"
          data-test="invoice-now-company-lack"
        >
          <span data-test="invoice-now-lack">{{
            companyLackWords(l.code)
          }}</span
          >{{ ' '
          }}<template v-if="owner && inSettings(l.code)"
            ><RouterLink
              to="/settings?focus=uen"
              class="link"
              data-test="invoice-now-settings"
              >{{ t('gstF5.invoiceNowData.company.addInSettings') }}</RouterLink
            ></template
          ><span v-else data-test="invoice-now-way">{{
            companyWay(l.code)
          }}</span>
        </li>
      </ul>
      <p
        v-if="data.counts.waitingOnCompany"
        class="text-sm text-text-muted"
        data-test="invoice-now-waiting"
      >
        {{
          tn(
            'gstF5.invoiceNowData.company.waiting',
            data.counts.waitingOnCompany
          )
        }}
      </p>
    </div>

    <!-- The groups: 24 px apart and from the block above, so a long
         group's last row doesn't run into the next heading (the rows are
         12 px apart). Their own space-y-6: Tailwind 2's space-y-3 on the
         section outranks a margin on a child. -->
    <div
      v-if="shown.length"
      class="space-y-6 pt-3"
      data-test="invoice-now-groups"
    >
      <div
        v-for="g in shown"
        :key="g"
        class="space-y-1"
        :data-group="g"
        data-test="invoice-now-group"
      >
        <h3 class="font-semibold" data-test="invoice-now-group-title">
          {{ titleOf(g) }}
        </h3>
        <p class="text-sm text-text-muted" data-test="invoice-now-group-way">
          {{ wayOf(g) }}
        </p>
        <ul :id="`gst-f5-invoice-now-${g}`" class="space-y-3 text-sm">
          <template v-if="byParty(g)">
            <li
              v-for="r in partyRowsShown(g)"
              :key="r.key"
              class="space-y-1"
              data-test="invoice-now-row"
            >
              <p class="wrap-anywhere">
                <!-- The colon in the name's own text, so a screen reader
                     reads "name:" as one piece (testDesign's spacing rule). -->
                <template v-if="r.party"
                  ><span data-test="invoice-now-party">{{ r.party }}:</span
                  >{{ ' ' }}</template
                >
                <!-- Issue 120 sweep-3a2 (Product/UX S3-1): the line breaks
                     after a comma, never inside a document's name. Issue 120
                     (Product/UX S3, pl at 320): a mark longer than the line
                     may wrap among its own words; the name stays whole
                     (nowrap). Issue 120 L40: a plain space before "(", in
                     the mark's span and interpolated so it can't be
                     condensed away: at narrow widths the break falls before
                     "(" and the mark reads as one piece after its document.
                     The item is a plain inline span, and nothing from the li
                     down to the mark is an inline-block, so no break opens
                     before the comma after it. -->
                <template
                  v-for="(d, i) in r.docs"
                  :key="`${d.schemaName}/${d.name}`"
                  ><template v-if="i">, </template
                  ><span data-test="invoice-now-item"
                    ><router-link
                      :to="{
                        name: 'document',
                        params: { schemaName: d.schemaName, name: d.name },
                      }"
                      class="link font-medium whitespace-nowrap"
                      data-test="invoice-now-document"
                      >{{ d.name }}</router-link
                    ><span v-if="d.isReturn" data-test="invoice-now-type"
                      >{{ ' ' }}({{ noteMark(d) }})</span
                    ></span
                  ></template
                >
              </p>
              <p v-for="w in r.reasons" :key="w" data-test="invoice-now-lack">
                {{ w }}
              </p>
              <!-- Issue 120: each partly credited invoice's line, right
                   after the reasons: its name first, plain and whole with
                   its "·", then the parts as a document row's (keep the
                   two alike: the spec compares them). -->
              <p
                v-for="d in r.docs.filter((x) => creditedLine(g, x))"
                :key="`${d.schemaName}/${d.name}`"
                class="text-text-muted"
                data-test="invoice-now-credited"
              >
                <span
                  class="whitespace-nowrap"
                  data-test="invoice-now-credited-of"
                  >{{ d.name }} ·</span
                >{{ ' '
                }}<template v-for="(p, i) in creditedParts(d)" :key="i"
                  ><span
                    v-if="p.kind === 'money'"
                    class="whitespace-nowrap"
                    data-test="invoice-now-credited-amount"
                    >{{ p.words }}</span
                  ><template v-else-if="p.kind === 'notes'"
                    ><template v-for="(u, j) in p.units" :key="u.name"
                      ><template v-if="j">{{ ' ' }}</template
                      ><span
                        class="inline-block max-w-full wrap-anywhere"
                        :data-note="u.name"
                        data-test="invoice-now-credited-note"
                        >{{ u.words }}</span
                      ></template
                    ></template
                  ><template v-else>{{ p.words }}</template></template
                >
              </p>
              <!-- L20: the owner's confirm page for the row's party, after
                   its reason ("Confirm older UENs": the group's line says
                   who confirms). -->
              <p v-if="g === 'confirm' && confirmLink(r.party)">
                <router-link
                  :to="confirmLink(r.party)!"
                  class="link"
                  :aria-label="confirmLabel(r.party)"
                  data-test="invoice-now-confirm-link"
                  >{{ t('gstF5.invoiceNowData.confirm.link') }}</router-link
                >
              </p>
              <!-- Issue 120 (L43, the sweep 6 verifier's S4-7): the
                   accountant's line before the number line and the owner's
                   line, so the row ends on its action ("Confirm the UEN")
                   and the number line stays next to the owner's. -->
              <p
                v-if="r.notes"
                class="text-text-muted"
                data-test="invoice-now-note"
              >
                {{
                  t(
                    r.notes > 1
                      ? 'gstF5.invoiceNowData.customer.notes'
                      : 'gstF5.invoiceNowData.correction.note'
                  )
                }}
              </p>
              <p
                v-if="r.notSignedConfirm"
                class="text-text-muted"
                data-test="invoice-now-not-signed"
              >
                {{ notSignedWords }}
              </p>
              <p
                v-if="r.confirm"
                class="text-text-muted"
                data-test="invoice-now-confirm"
              >
                {{ confirmWords
                }}<template v-if="confirmLink(r.party)"
                  >{{ ' '
                  }}<router-link
                    :to="confirmLink(r.party)!"
                    class="link"
                    :aria-label="confirmLabel(r.party)"
                    data-test="invoice-now-confirm-link"
                    >{{ t('gstF5.invoiceNowData.confirm.link') }}</router-link
                  ></template
                >
              </p>
            </li>
          </template>
          <li
            v-for="d in byParty(g) ? [] : rowsOf(g)"
            :key="`${d.schemaName}/${d.name}`"
            class="space-y-1"
            data-test="invoice-now-row"
          >
            <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <!-- L25: a note's mark beside its number, as the rows by
                   party have it, in one flex item; the number still wraps
                   when it must. Issue 120 L40: the mark is an inline-block
                   no wider than the line, its space before "(" outside it
                   (only with a mark) and nothing after it in the item, so
                   it moves whole under its number when it fits a line and
                   wraps among its own words (the item's wrap-anywhere) only
                   when it is wider than the line. -->
              <span class="wrap-anywhere" data-test="invoice-now-item"
                ><router-link
                  :to="{
                    name: 'document',
                    params: { schemaName: d.schemaName, name: d.name },
                  }"
                  class="link font-medium"
                  data-test="invoice-now-document"
                  >{{ d.name }}</router-link
                ><template v-if="d.isReturn"
                  >{{ ' '
                  }}<span
                    class="inline-block max-w-full"
                    data-test="invoice-now-type"
                    >({{ noteMark(d) }})</span
                  ></template
                ></span
              >
              <span data-test="invoice-now-date">{{ day(d.date) }}</span>
              <span
                v-if="d.party"
                class="wrap-anywhere"
                data-test="invoice-now-party"
                >{{ d.party }}</span
              >
            </p>
            <p
              v-for="(l, i) in d.lacks"
              :key="`${l.code}/${i}`"
              :data-code="l.code"
              data-test="invoice-now-lack"
            >
              {{ lackWords(l, d.side, noteLine(g, d)) }}
            </p>
            <p
              v-if="creditedLine(g, d)"
              class="text-text-muted"
              data-test="invoice-now-credited"
            >
              <template v-for="(p, i) in creditedParts(d)" :key="i"
                ><span
                  v-if="p.kind === 'money'"
                  class="whitespace-nowrap"
                  data-test="invoice-now-credited-amount"
                  >{{ p.words }}</span
                ><template v-else-if="p.kind === 'notes'"
                  ><template v-for="(u, j) in p.units" :key="u.name"
                    ><template v-if="j">{{ ' ' }}</template
                    ><span
                      class="inline-block max-w-full wrap-anywhere"
                      :data-note="u.name"
                      data-test="invoice-now-credited-note"
                      >{{ u.words }}</span
                    ></template
                  ></template
                ><template v-else>{{ p.words }}</template></template
              >
            </p>
            <p
              v-if="notSignedLine(g, d)"
              class="text-text-muted"
              data-test="invoice-now-not-signed"
            >
              {{ notSignedWords }}
            </p>
            <p
              v-if="confirmLine(g, d)"
              class="text-text-muted"
              data-test="invoice-now-confirm"
            >
              {{ confirmWords
              }}<template v-if="confirmLink(d.party)"
                >{{ ' '
                }}<router-link
                  :to="confirmLink(d.party)!"
                  class="link"
                  :aria-label="confirmLabel(d.party)"
                  data-test="invoice-now-confirm-link"
                  >{{ t('gstF5.invoiceNowData.confirm.link') }}</router-link
                ></template
              >
            </p>
            <p
              v-if="noteLine(g, d)"
              class="text-text-muted"
              data-test="invoice-now-note"
            >
              {{ t('gstF5.invoiceNowData.correction.note') }}
            </p>
          </li>
        </ul>
        <button
          v-if="rowTotal(g) > INVOICENOW_ROWS_SHOWN"
          type="button"
          class="link text-sm"
          :aria-controls="`gst-f5-invoice-now-${g}`"
          :aria-expanded="open[g]"
          data-test="invoice-now-show-all"
          @click="open[g] = !open[g]"
        >
          {{ showLabel(g) }}
        </button>
      </div>
    </div>

    <p v-if="notListed" class="text-sm" data-test="invoice-now-not-listed">
      {{
        tn(
          `gstF5.invoiceNowData.${owner ? 'notListed' : 'notListedViewer'}`,
          notListed
        )
      }}
    </p>

    <div
      class="space-y-1 text-sm text-text-muted"
      data-test="invoice-now-closing"
    >
      <!-- Reversed documents first, nearest the groups they left. Each
           name never breaks inside unless it is longer than the line
           (inline-block, wrap-anywhere); the line breaks after a comma. -->
      <div v-if="reversedCount" data-test="invoice-now-reversed">
        <!-- Ends in ":" over the list; in "." when the view's limit cut
             every reversed document off it (the notListed line says so). -->
        <p data-test="invoice-now-reversed-count">
          {{
            tn(
              reversedRows.length ? `${R}.count` : `${R}.countUnlisted`,
              reversedCount
            )
          }}
        </p>
        <ul
          v-if="reversedRows.length"
          id="gst-f5-invoice-now-reversed"
          class="space-y-1"
        >
          <li
            v-for="r in reversedShown"
            :key="`${r.schemaName}/${r.name}`"
            data-test="invoice-now-reversed-row"
          >
            <p>
              <span class="inline-block max-w-full wrap-anywhere"
                ><router-link
                  :to="docLink(r.schemaName, r.name)"
                  class="link"
                  data-test="invoice-now-reversed-original"
                  >{{ r.name }}</router-link
                >
                ·</span
              ><template v-if="r.notes.length"
                >{{ ' ' }}{{ notesKind(r) }}{{ ' '
                }}<!-- Each note but the last takes its comma inside its own
                     box, a static text right after the link (not underlined
                     with it), so no line starts with ","; the space before
                     the next note stays outside. The name alone is on
                     data-note. --><template v-for="(n, i) in r.notes" :key="n"
                  ><template v-if="i">{{ ' ' }}</template
                  ><span
                    v-if="i < r.notes.length - 1"
                    class="inline-block max-w-full wrap-anywhere"
                    :data-note="n"
                    data-test="invoice-now-reversed-note-unit"
                    ><router-link
                      :to="docLink(r.schemaName, n)"
                      class="link"
                      data-test="invoice-now-reversed-note"
                      >{{ n }}</router-link
                    >,</span
                  ><span
                    v-else
                    class="inline-block max-w-full wrap-anywhere"
                    :data-note="n"
                    data-test="invoice-now-reversed-note-unit"
                    ><router-link
                      :to="docLink(r.schemaName, n)"
                      class="link"
                      data-test="invoice-now-reversed-note"
                      >{{ n }}</router-link
                    ></span
                  ></template
                ></template
              >
            </p>
            <p
              v-for="d in r.leaving"
              :key="d.name"
              class="wrap-anywhere"
              data-test="invoice-now-reversed-leaving"
            >
              {{ leavingWords(d) }}
            </p>
          </li>
        </ul>
        <button
          v-if="reversedRows.length > INVOICENOW_ROWS_SHOWN"
          type="button"
          class="link"
          aria-controls="gst-f5-invoice-now-reversed"
          :aria-expanded="reversedOpen"
          data-test="invoice-now-reversed-show-all"
          @click="reversedOpen = !reversedOpen"
        >
          {{ reversedShowLabel }}
        </button>
      </div>
      <p v-if="data.counts.uncoded" data-test="invoice-now-uncoded">
        {{ tn('gstF5.invoiceNow.status.uncoded', data.counts.uncoded)
        }}<template v-if="uncodedListed"
          >{{ ' '
          }}<button
            type="button"
            class="link"
            data-test="invoice-now-to-uncoded"
            @click="emit('uncoded')"
          >
            {{ t('gstF5.state.seeLines') }}
          </button></template
        >
      </p>
      <p v-if="outOfScope" data-test="invoice-now-out-of-scope">
        {{ outOfScope }}
      </p>
      <p v-if="notChecked" data-test="invoice-now-not-checked">
        {{ notChecked }}
      </p>
    </div>
  </section>
</template>
