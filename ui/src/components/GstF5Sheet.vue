<script setup lang="ts">
/**
 * issue 120 SG7: one GST F5 return as the view gives it (see
 * pages/GstF5Return.vue), laid out as Product/UX's sketch
 * (PRODUCTUX-sg7-sketch):
 * - the state line first, the first that applies: no GST registration
 *   number (the sentence alone, nothing under it), a period not ended (the
 *   boxes under it), lines with no GST code (a warning with the count, a
 *   jump to the list); a period not ended with uncoded lines shows both,
 *   the period first (Product/UX S4-1 on SG7);
 * - the 21 boxes in one table in IRAS's order: the box number and label,
 *   then the one figure to type; boxes in whole dollars with the books'
 *   exact amount muted under it (not Box 4, the sum of Boxes 1 to 3:
 *   Product/UX S3-2 on SG7); Box 8's direction in words, its figure
 *   without a sign; the boxes not from the books muted in their rows,
 *   explained once above the table. Below 480 px each box is a card, its
 *   number and label above the figure;
 * - the tie of Boxes 6 and 7 to the books, each difference named (not on
 *   hover only) and linked to its entry, and the settlements left out;
 * - the lines with no GST code, each with its invoice and its way out;
 * - the other issues, in the page's words; many of a kind are folded.
 * Issue 120 SG9a part 2 (Product/UX on the F5 page ask and the InvoiceNow
 * note): with the state alerts, a line counting the issues under "To look
 * at", its button scrolling to their heading and focusing it (S3-2); then,
 * with a GST registration number, the InvoiceNow note (not printed), the
 * muted-boxes note and the table. Box 9 in whole dollars, the books' cents
 * under it; Box 17 "Yes · {value}" with the books line under it, or "No"
 * (the view's answer, S4-1). The tie's header names the codes compared. The
 * customer-accounting issues say a fact and a why, never the "no box
 * changes" fallback (S3-1).
 * Issue 120 SG9b: Box 14, when the view fills it (the company has a
 * TXRC-TS template), as Box 17: "Yes · {value}" with the books line under
 * it, or "No"; the muted-boxes note then leaves Box 14 out of its muted
 * list. The tie's header names TXCA and TXRC-TS when the company has
 * their template, as the view does (Product/UX S4-1 A), and the tie's
 * intro then adds a sentence naming them. Each code in the header is its
 * own unbreakable span joined by ", ", the box before the first, so at
 * 390 px the header wraps only after a comma and the account stays on one
 * line (Product/UX S3-1).
 * The sheet computes no figure: every one is the view's, formatted only.
 * On paper (the page's Print) the preview sentence and the period head it,
 * and the issues and the controls are left off. The uncoded lines print
 * without their way-out words (Product/UX S4-3 on SG7), and the tie is kept
 * on one page (S4-4).
 * Issue 120, InvoiceNow slice 1 (its screen; the lane's brief and
 * Product/UX's sketch): with the view's `invoiceNow` (a GST-registered
 * company, a period ending on or after 1 November 2025), a status line in
 * the InvoiceNow note, muted and not announced: the first state that
 * applies (lib/gstF5: invoiceNowStatus), its link to "InvoiceNow data" or
 * to the uncoded lines. Not ready, "InvoiceNow data" (InvoiceNowReadiness)
 * closes the page after "To look at": not printed, not in the CSV, not
 * counted with the things to look at.
 */
import { computed, ref } from 'vue';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { amt, dateRange, day } from '../lib/format';
import { formatAmount } from '../lib/money';
import { listNames } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { pack } from '../locales';
import {
  ANSWER_BOXES,
  boxLabel,
  FIGURE_ONLY_BOXES,
  fitsInvoiceNowStatus,
  gstF5State,
  INVOICENOW_NOT_READY,
  invoiceNowStatus,
  LINE_ISSUES,
  unsigned,
  WHOLE_DOLLAR_BOXES,
  type GstF5Box,
  type GstF5InvoiceNow,
  type GstF5Issue,
  type GstF5Return,
  type GstF5UncodedLine,
  tieTwoSidedCodes,
} from '../lib/gstF5';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import InvoiceNames from './InvoiceNames.vue';
import InvoiceNowReadiness from './InvoiceNowReadiness.vue';

const props = defineProps<{
  ret: GstF5Return;
  /** Issue 120: the view's InvoiceNow readiness for the period, if any. */
  invoiceNow?: GstF5InvoiceNow | null;
}>();

const state = computed(() => gstF5State(props.ret));
/**
 * The uncoded warning: its own state, and under a period not ended too,
 * the period first (Product/UX S4-1 on SG7); never without a GST number.
 */
const uncodedWarning = computed(
  () =>
    state.value === 'uncoded' ||
    (state.value === 'notEnded' && props.ret.uncodedLines.length > 0)
);
const money = (v: string | null | undefined) =>
  amt(v ?? '0', props.ret.currency);
const labelOf = (b: GstF5Box) => boxLabel(b, session.lang, t);
const dates = computed(() =>
  dateRange(props.ret.period.fromDate, props.ret.period.toDate)
);

/** The figure to type, as the view gives it: whole dollars, or cents. */
function figure(b: GstF5Box): string {
  // Issue 120 SG9a part 2: Box 17 is the view's answer, with its value;
  // SG9b: Box 14 too, in the same words.
  if (ANSWER_BOXES.includes(b.box) && b.fromBooks && b.answer)
    return b.answer === 'yes' && b.toEnter !== null
      ? t('gstF5.box17.yesValue', {
          value: formatAmount(b.toEnter, 0, session.lang),
        })
      : t('gstF5.box17.no');
  if (!b.fromBooks || b.toEnter === null) return t('gstF5.notFromBooks');
  if (WHOLE_DOLLAR_BOXES.includes(b.box))
    return formatAmount(b.toEnter, 0, session.lang);
  // Box 8: its direction is said in words beside it, never as a sign.
  return money(b.box === 8 ? unsigned(b.toEnter) : b.toEnter);
}
/** The books' amount under a whole-dollar figure; none under Box 4 (S3-2). */
const booksLine = (b: GstF5Box) =>
  b.fromBooks &&
  b.exact !== null &&
  WHOLE_DOLLAR_BOXES.includes(b.box) &&
  !FIGURE_ONLY_BOXES.includes(b.box)
    ? t('gstF5.fromBooks', { amount: money(b.exact) })
    : '';
const direction = computed(() =>
  t(`gstF5.box8.${props.ret.box8Direction}`)
);
/**
 * Issue 120 SG9b: the muted-boxes note, without Box 14 when the view fills
 * it (a company with a TXRC-TS template).
 */
const notFromBooksNote = computed(() =>
  props.ret.boxes.some((b) => b.box === 14 && b.fromBooks)
    ? t('gstF5.notFromBooksNote14')
    : t('gstF5.notFromBooksNote')
);

/** The tie: the books against the invoice lines (the tool's own check). */
const ties = computed(
  () => !props.ret.issues.some((i) => i.code === 'GST_LEDGER_DIFFERS')
);
const differences = computed(() =>
  props.ret.tie.flatMap((a) =>
    a.differences.map((d) => ({ ...d, account: a.account }))
  )
);

/** "1 and 6", in the reader's language. */
const boxList = (boxes: unknown) =>
  listNames(
    (Array.isArray(boxes) ? boxes : []).map(String),
    pack(session.lang).locale
  );
/** The issues listed here: the uncoded lines have a list of their own. */
const issues = computed(() =>
  props.ret.issues.filter((i) => !LINE_ISSUES.includes(i.code))
);
/**
 * Issue 133 (Product/UX): the invoices whose base is read anew are one item,
 * its words once. The discounts have an amount each: more than five of them
 * are folded after the fifth. The counts above stay those of the view.
 */
const FIRST_DISCOUNTS = 5;
const allDiscounts = ref(false);
const READ_ANEW = {
  TAXABLE_AMOUNT_READ: 'gstF5.issue.taxableRead',
  TAXABLE_AMOUNT_NO_TAX: 'gstF5.issue.taxableNoTax',
};
const readAnew = computed(() =>
  Object.entries(READ_ANEW)
    .map(([code, words]) => ({
      code,
      words,
      invoices: issues.value
        .filter((i) => i.code === code)
        .map((i) => docOf(i)!),
    }))
    .filter(({ invoices }) => invoices.length)
);
const discounts = computed(() =>
  issues.value.filter((i) => i.code === 'INVOICE_DISCOUNT_GST')
);
const listed = computed(() =>
  issues.value.filter(
    (i) =>
      !(i.code in READ_ANEW) &&
      (allDiscounts.value ||
        i.code !== 'INVOICE_DISCOUNT_GST' ||
        discounts.value.indexOf(i) < FIRST_DISCOUNTS)
  )
);
/**
 * Issue 120 SG9a part 2: the tie's codes compared, "SR, SRLVG". Issue 120
 * SG9b (Product/UX S3-1): one by one, each its own unbreakable span.
 */
const tieCodes = (a: GstF5Return['tie'][number]) =>
  a.codes?.length ? a.codes : [a.code];
/**
 * Issue 120 SG9b (Product/UX S4-1 A): the intro's sentence for the
 * two-sided codes the company has ("TXCA and TXRC-TS purchases are in
 * both: …", as the view names them in the tie), else empty.
 */
const twoSided = computed(() => {
  const codes = tieTwoSidedCodes(props.ret);
  return codes.length
    ? t('gstF5.tieIntroTwoSided', {
        codes: listNames(codes, pack(session.lang).locale),
      })
    : '';
});
/** The document an issue is about, linked; null for one about the books. */
function docOf(i: GstF5Issue) {
  return typeof i.schemaName === 'string' && typeof i.name === 'string'
    ? {
        schemaName: i.schemaName,
        name: i.name,
        date: typeof i.date === 'string' ? i.date : '',
        party: typeof i.party === 'string' ? i.party : '',
      }
    : null;
}
/**
 * Why an invoice's issue matters and the boxes it touches; or, when it
 * touches none, only that no box changes (the why would ask to adjust
 * boxes that don't change: the SG7 verifier's S4-2).
 */
function whyAndBoxes(i: GstF5Issue, why: string): string[] {
  const boxes = Array.isArray(i.boxes) ? i.boxes : [];
  return boxes.length
    ? [t(why), t('gstF5.issue.boxes', { boxes: boxList(boxes) })]
    : [t('gstF5.issue.noBox')];
}
/** The boxes an issue names, as a line; none when it names none. */
function boxesLine(i: GstF5Issue): string[] {
  const boxes = Array.isArray(i.boxes) ? i.boxes : [];
  return boxes.length
    ? [t('gstF5.issue.boxes', { boxes: boxList(boxes) })]
    : [];
}
/** An issue in the page's words (the view's, if new to the page). */
function issueWords(i: GstF5Issue): string {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  switch (i.code) {
    case 'INVOICE_DISCOUNT_GST':
      return [
        i.afterTax
          ? t('gstF5.issue.discountAfterTax', { amount: money(s(i.discount)) })
          : t('gstF5.issue.discount', { amount: money(s(i.discount)) }),
        ...whyAndBoxes(
          i,
          i.noTax
            ? 'gstF5.issue.discountWhyNoTax'
            : 'gstF5.issue.discountWhy'
        ),
      ].join(' ');
    case 'INVOICE_LOYALTY_GST': {
      const points = tn('gstF5.issue.points', Number(i.points) || 0);
      return [
        i.value === null || i.value === undefined
          ? t('gstF5.issue.loyaltyNoValue', { points })
          : t('gstF5.issue.loyalty', { points, value: money(s(i.value)) }),
        ...whyAndBoxes(i, 'gstF5.issue.loyaltyWhy'),
      ].join(' ');
    }
    // Issue 120 SG9a part 2 (S3-1): a fact and a why; a boxes line only
    // when the view names boxes, never the "no box changes" fallback.
    case 'SRCA_S_CUSTOMER_NOT_REGISTERED':
      return [
        t('gstF5.issue.caNotRegistered', { party: s(i.party) }),
        t('gstF5.issue.caNotRegisteredWhy'),
        ...boxesLine(i),
      ].join(' ');
    case 'SRCA_S_NOT_OVER_THRESHOLD':
      return [
        t('gstF5.issue.caThreshold', { value: money(s(i.value)) }),
        t('gstF5.issue.caThresholdWhyOption'),
        ...boxesLine(i),
      ].join(' ');
    case 'GST_LEDGER_DIFFERS':
      return t('gstF5.issue.ledgerDiffers');
    case 'BOX_13_NEGATIVE':
      return t('gstF5.issue.box13Negative', {
        value: formatAmount(s(i.value), 0, session.lang),
      });
    case 'GST_ACCOUNT_MISSING':
      return t('gstF5.issue.accountMissing', {
        account: s(i.account),
        box: s(i.box),
      });
    default:
      return i.message;
  }
}

/** The state line's jump to the uncoded lines: their heading, focused. */
async function toUncoded() {
  if (typeof document === 'undefined') return;
  document
    .getElementById('gst-f5-uncoded')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter('#gst-f5-uncoded');
}
/**
 * Issue 120 SG9a part 2 (S3-2): the issues' state line, its jump to "To
 * look at": the heading, focused, as toUncoded.
 */
async function toIssues() {
  if (typeof document === 'undefined') return;
  document
    .getElementById('gst-f5-issues-title')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter('#gst-f5-issues-title');
}
/**
 * Issue 120, InvoiceNow slice 1 (its screen): the status line's state, and
 * whether it is "not ready". The section shows when it is, and also when
 * documents are reversed (their notes credit them in full), which only the
 * section lists, ready or not.
 */
const inStatus = computed(() =>
  props.invoiceNow ? invoiceNowStatus(props.invoiceNow) : null
);
const inNotReady = computed(
  () => !!inStatus.value && INVOICENOW_NOT_READY.includes(inStatus.value.state)
);
const inShowsSection = computed(
  () => inNotReady.value || (inStatus.value?.reversed ?? 0) > 0
);
/**
 * The status line's words and its link (Product/UX S4: at most 3 lines at
 * 390 px). Not ready, the uncoded count joins it as one more sentence only
 * when it still fits; the section says it otherwise. Ready always carries
 * what Pacioli can't record yet (Product/UX Q5).
 */
const inLine = computed(() => {
  const s = inStatus.value;
  if (!s) return null;
  const S = 'gstF5.invoiceNow.status';
  // "{n} of {documents}": the noun follows the total ("1 of 1 invoice or
  // purchase", in pl "z 1 faktury" but "z 14 faktur"), the verb follows n.
  const documents = tn(`${S}.documentsTotal`, s.total);
  const toSection = (text: string, link: string) => {
    const also = s.uncoded ? tn(`${S}.alsoUncoded`, s.uncoded) : '';
    return {
      text:
        also && fitsInvoiceNowStatus([text, also, link])
          ? `${text} ${also}`
          : text,
      link,
      to: 'section' as const,
    };
  };
  switch (s.state) {
    case 'companyAndDocuments':
      return toSection(
        t(`${S}.companyAndDocuments`, { n: s.n, documents }),
        t(`${S}.seeMissing`)
      );
    case 'company':
      return toSection(t(`${S}.company`), t(`${S}.seeMissing`));
    case 'documents':
      return toSection(
        tn(`${S}.documents`, s.n, { documents }),
        tn(`${S}.seeDocuments`, s.n)
      );
    case 'uncoded':
      return {
        text: tn(`${S}.uncoded`, s.uncoded),
        // To the page's own uncoded lines, when it lists them.
        link: props.ret.uncodedLines.length ? t('gstF5.state.seeLines') : '',
        to: 'uncoded' as const,
      };
    case 'ready':
      // Reversed documents: the exception inside the ready sentence, never
      // a bare ready, and the link to the section that lists them. Every
      // in-scope document reversed: its own sentence, with no claim that
      // any has the data (the view never counts more reversed than in
      // scope; more would read the same).
      if (s.reversed)
        return {
          // readyExcept.one is unreachable (1 in scope, reversed: allReversed); kept, as every plural key here has both forms.
          text:
            s.reversed >= s.total
              ? tn(`${S}.readyExcept.allReversed`, s.total)
              : tn(`${S}.readyExcept`, s.total, {
                  reversed: tn(`${S}.readyExcept.reversed`, s.reversed),
                }),
          link: tn(`${S}.seeDocuments`, s.reversed),
          to: 'section' as const,
        };
      return { text: tn(`${S}.ready`, s.total), link: '', to: null };
    default:
      return { text: t(`${S}.none`), link: '', to: null };
  }
});
/**
 * Issue 120 L27: a ready period has no section, so the view's `readFrom`
 * (a period starting before 1 November 2025, read from that day) is said
 * under the status line, a muted line of its own (Product/UX S3: joined to
 * the ready words it took them from 3 to 5 lines at 390 px); its date as
 * the page writes dates (translate). None without it. L29: the same in
 * every state without the section (uncoded and nothing in scope too, whose
 * counts start on that day as well); whenever the section shows (not
 * ready, or documents reversed) it leaves it to the section's own line.
 */
const inReadFrom = computed(() => {
  if (!inStatus.value || inShowsSection.value) return '';
  const from = (
    props.invoiceNow as (GstF5InvoiceNow & { readFrom?: string }) | null
  )?.readFrom;
  return typeof from === 'string' && from
    ? t('gstF5.invoiceNow.status.readFrom', { date: from })
    : '';
});
/** The status line's link: "InvoiceNow data", scrolled to and focused. */
async function toInvoiceNow() {
  if (typeof document === 'undefined') return;
  document
    .getElementById('gst-f5-invoice-now-data')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter('#gst-f5-invoice-now-data');
}
function followStatus() {
  if (inLine.value?.to === 'uncoded') void toUncoded();
  else void toInvoiceNow();
}

const isSale = (schemaName: string) => schemaName === 'SalesInvoice';
/**
 * An uncoded line's way out. Here, not in the template: no `{{ … }}` reads
 * a schema name (testApprovalUi's guard). A viewer's draft says the fact,
 * not a step only the owner takes (Product/UX S4-2 on SG7).
 */
function wayOut(l: GstF5UncodedLine): string {
  if (l.status === 'draft')
    return isOwnerSignIn()
      ? t('gstF5.uncoded.draftWay')
      : t('gstF5.uncoded.draftFact');
  return [
    isSale(l.schemaName)
      ? t('gstF5.uncoded.leftOutSale')
      : t('gstF5.uncoded.leftOutPurchase'),
    t('gstF5.uncoded.postedWay'),
  ].join(' ');
}
</script>

<template>
  <div class="gst-f5-sheet space-y-4" data-test="gst-f5-sheet">
    <header class="gst-f5-print-only space-y-1">
      <p class="text-sm">{{ t('gstF5.preview') }}</p>
      <p class="font-semibold">{{ t('gstF5.title') }} · {{ dates }}</p>
    </header>

    <!-- The state line: the first that applies; a period not ended and
         uncoded lines both (Product/UX S4-1 on SG7). -->
    <Alert
      v-if="state === 'notRegistered'"
      tone="warn"
      data-test="gst-f5-not-registered"
      >{{ t('gstF5.state.notRegistered') }}
      <RouterLink
        v-if="isOwnerSignIn()"
        to="/settings?focus=gst-number"
        class="link"
        data-test="gst-f5-settings"
        >{{ t('gstF5.state.addNumber') }}</RouterLink
      ><template v-else>{{ t('gstF5.state.ownerAdds') }}</template></Alert
    >
    <Alert
      v-else-if="state === 'notEnded'"
      tone="info"
      data-test="gst-f5-not-ended"
      >{{ t('gstF5.state.notEnded', { date: ret.period.toDate }) }}</Alert
    >
    <Alert v-if="uncodedWarning" tone="warn" data-test="gst-f5-uncoded-warning"
      >{{ tn('gstF5.state.uncoded', ret.uncodedLines.length) }}
      <button
        type="button"
        class="link gst-f5-no-print"
        data-test="gst-f5-to-uncoded"
        @click="toUncoded"
      >
        {{ t('gstF5.state.seeLines') }}
      </button></Alert
    >
    <!-- Issue 120 SG9a part 2 (S3-2): the things to look at, counted; not
         on paper, as the list it points to. -->
    <Alert
      v-if="state !== 'notRegistered' && issues.length"
      tone="warn"
      class="gst-f5-no-print"
      data-test="gst-f5-issues-warning"
      >{{ tn('gstF5.state.issues', issues.length) }}
      <button
        type="button"
        class="link gst-f5-no-print"
        data-test="gst-f5-to-issues"
        @click="toIssues"
      >
        {{ tn('gstF5.state.seeIssues', issues.length) }}
      </button></Alert
    >

    <!-- Issue 120 SG9a part 2: InvoiceNow, only with a GST number; every
         period, owner and viewer alike; not printed, no link. -->
    <Notice
      v-if="ret.registered"
      level="note"
      class="gst-f5-no-print"
      data-test="gst-f5-invoice-now"
      ><span class="block font-semibold" data-test="gst-f5-invoice-now-title">{{
        t('gstF5.invoiceNow.title')
      }}</span
      ><span class="block">{{ t('gstF5.invoiceNow.body') }}</span
      ><span
        v-if="inLine"
        class="mt-2 block text-text-muted"
        data-test="gst-f5-invoice-now-status"
        >{{ inLine.text
        }}<template v-if="inLine.link"
          >{{ ' '
          }}<button
            type="button"
            class="link"
            data-test="gst-f5-to-invoice-now"
            @click="followStatus"
          >
            {{ inLine.link }}
          </button></template
        ></span
      ><span
        v-if="inReadFrom"
        class="block text-text-muted"
        data-test="gst-f5-invoice-now-read-from"
        >{{ inReadFrom }}</span
      ></Notice
    >

    <template v-if="state !== 'notRegistered'">
      <section class="space-y-2" data-test="gst-f5-boxes">
        <p class="text-sm text-text-muted" data-test="gst-f5-not-from-books">
          {{ notFromBooksNote }}
        </p>
        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-statement tbl-cards gst-f5-boxes">
            <thead>
              <tr>
                <th scope="col">{{ t('gstF5.col.box') }}</th>
                <th scope="col" class="num">{{ t('gstF5.col.toEnter') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="b in ret.boxes"
                :key="b.box"
                :data-box="b.box"
                :data-from-books="b.fromBooks ? 'true' : 'false'"
                :class="b.fromBooks ? undefined : 'text-text-muted'"
              >
                <td>
                  <div class="flex gap-3">
                    <span
                      class="gst-f5-box-no tnum font-semibold"
                      data-test="box-number"
                      >{{ b.box }}</span
                    >
                    <div>
                      <span class="block" data-test="box-label">{{
                        labelOf(b)
                      }}</span>
                      <span
                        v-if="b.fromBooks && b.caveat"
                        class="block text-xs text-text-muted"
                        data-test="box-caveat"
                        >{{ t('gstF5.box13Caveat') }}</span
                      >
                    </div>
                  </div>
                </td>
                <td
                  class="num gst-f5-figure"
                  :data-label="t('gstF5.col.toEnter')"
                  data-test="to-enter"
                >
                  <span data-test="figure">{{ figure(b) }}</span>
                  <span
                    v-if="b.box === 8 && b.fromBooks"
                    class="block font-medium"
                    data-test="box8-direction"
                    >{{ direction }}</span
                  >
                  <span
                    v-if="booksLine(b)"
                    class="block text-xs text-text-muted"
                    data-test="in-books"
                    >{{ booksLine(b) }}</span
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </section>

      <section class="gst-f5-tie space-y-2" data-test="gst-f5-tie">
        <h2 class="text-lg font-semibold">{{ t('gstF5.tieTitle') }}</h2>
        <p class="text-sm text-text-muted" data-test="gst-f5-tie-intro">
          {{ t('gstF5.tieIntro')
          }}<span v-if="twoSided" data-test="gst-f5-tie-intro-two-sided"
            >{{ ' ' }}{{ twoSided }}</span
          >
        </p>
        <p class="flex flex-wrap items-center gap-2 text-sm">
          <Badge
            :variant="ties ? 'success' : 'warning'"
            data-test="gst-f5-ties"
            >{{ ties ? t('gstF5.ties') : t('gstF5.differs') }}</Badge
          >
        </p>
        <Card as="div" class="overflow-x-auto">
          <!-- Transposed (an account a column): fits 390 px without a scroll;
               the account on one line, the codes wrapping only after a
               comma (Issue 120 SG9b, Product/UX S3-1). -->
          <table class="tbl tbl-statement" data-test="gst-f5-tie-table">
            <thead>
              <tr>
                <th scope="col">
                  <span class="sr-only">{{ t('gstF5.tie.account') }}</span>
                </th>
                <th
                  v-for="a in ret.tie"
                  :key="a.account"
                  scope="col"
                  class="num"
                  :data-account="a.account"
                >
                  <span
                    class="block whitespace-nowrap"
                    data-test="tie-account"
                    >{{ a.account }}</span
                  >
                  <!-- th.num is nowrap: the line may wrap, each code not. -->
                  <span class="block whitespace-normal" data-test="tie-codes"
                    ><template v-for="(c, i) in tieCodes(a)" :key="c"
                      ><template v-if="i > 0">, </template
                      ><span class="whitespace-nowrap" data-test="tie-code">{{
                        i === 0
                          ? t('gstF5.tie.boxCode', { box: a.box, code: c })
                          : c
                      }}</span></template
                    ></span
                  >
                </th>
              </tr>
            </thead>
            <tbody>
              <tr data-row="books">
                <th scope="row" class="th-row">{{ t('gstF5.tie.books') }}</th>
                <td v-for="a in ret.tie" :key="a.account" class="num">
                  {{ money(a.books) }}
                </td>
              </tr>
              <tr data-row="lines">
                <th scope="row" class="th-row">
                  {{ t('gstF5.tie.fromLines') }}
                </th>
                <td v-for="a in ret.tie" :key="a.account" class="num">
                  {{ money(a.fromLines) }}
                </td>
              </tr>
              <tr data-row="difference">
                <th scope="row" class="th-row">
                  {{ t('gstF5.tie.difference') }}
                </th>
                <td
                  v-for="a in ret.tie"
                  :key="a.account"
                  class="num"
                  data-test="tie-difference"
                >
                  {{ money(a.difference) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <div v-if="differences.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('gstF5.differencesTitle') }}</h3>
          <ul
            class="list-disc space-y-1 pl-5 text-sm"
            data-test="gst-f5-differences"
          >
            <li
              v-for="d in differences"
              :key="`${d.account}/${d.schemaName}/${d.name}`"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link wrap-anywhere"
                data-test="gst-f5-entry"
                >{{ d.label }}</router-link
              >{{ ' ' }}–
              {{
                t('gstF5.difference', {
                  date: d.date,
                  account: d.account,
                  amount: money(d.amount),
                })
              }}
            </li>
          </ul>
        </div>
        <div v-if="ret.settlements.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('gstF5.settlementsTitle') }}</h3>
          <ul
            class="list-disc space-y-1 pl-5 text-sm"
            data-test="gst-f5-settlements"
          >
            <li
              v-for="s in ret.settlements"
              :key="`${s.schemaName}/${s.name}`"
              :data-kind="s.kind"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: s.schemaName, name: s.name },
                }"
                class="link wrap-anywhere"
                data-test="gst-f5-entry"
                >{{ s.name }}</router-link
              >{{ ' ' }}–
              {{
                t(`gstF5.settlement.${s.kind}`, {
                  date: s.date,
                  amount: money(s.amount),
                })
              }}
            </li>
          </ul>
        </div>
      </section>

      <!-- On paper too, without the way-out words (Product/UX S4-3 on SG7). -->
      <section
        v-if="ret.uncodedLines.length"
        class="space-y-2"
        data-test="gst-f5-uncoded"
      >
        <h2 id="gst-f5-uncoded" class="text-lg font-semibold">
          {{ t('gstF5.uncodedTitle', { count: ret.uncodedLines.length }) }}
        </h2>
        <ul class="space-y-3 text-sm">
          <li
            v-for="l in ret.uncodedLines"
            :key="`${l.schemaName}/${l.name}/${l.line}`"
            class="space-y-1"
            :data-status="l.status"
            data-test="gst-f5-uncoded-line"
          >
            <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: l.schemaName, name: l.name },
                }"
                class="link wrap-anywhere font-medium"
                data-test="gst-f5-invoice"
                >{{ l.name }}</router-link
              >
              <span>{{ day(l.date) }}</span>
              <span v-if="l.party" class="wrap-anywhere">{{ l.party }}</span>
              <span>{{ t('gstF5.uncoded.line', { line: l.line }) }}</span>
              <span class="tnum">{{ money(l.amount) }}</span>
              <Badge
                :variant="l.status === 'draft' ? 'outline' : 'warning'"
                size="compact"
                data-test="gst-f5-status"
                >{{
                  l.status === 'draft'
                    ? t('gstF5.uncoded.draft')
                    : t('gstF5.uncoded.posted')
                }}</Badge
              >
            </p>
            <p
              v-if="l.tax"
              class="gst-f5-no-print text-text-muted wrap-anywhere"
              data-test="gst-f5-other-template"
            >
              {{
                t(
                  l.namedAsCode
                    ? 'gstF5.uncoded.namedAsCode'
                    : 'gstF5.uncoded.otherTemplate',
                  { tax: l.tax }
                )
              }}
            </p>
            <p class="gst-f5-no-print" data-test="gst-f5-way-out">
              {{ wayOut(l) }}
            </p>
          </li>
        </ul>
      </section>

      <section
        v-if="issues.length"
        class="gst-f5-no-print space-y-1"
        data-test="gst-f5-issues"
      >
        <h2 id="gst-f5-issues-title" class="text-lg font-semibold">
          {{ t('gstF5.issuesTitle') }}
        </h2>
        <ul class="list-disc space-y-2 pl-5 text-sm">
          <li
            v-for="{ code, words, invoices } in readAnew"
            :key="code"
            :data-code="code"
          >
            <span class="block" data-test="gst-f5-issue-words">{{
              t(words)
            }}</span>
            <InvoiceNames :invoices="invoices" />
          </li>
          <li
            v-for="(i, n) in listed"
            :key="`${i.code}/${n}`"
            :data-code="i.code"
          >
            <span
              v-if="docOf(i)"
              class="flex flex-wrap gap-x-3 gap-y-1"
              data-test="gst-f5-issue-doc"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: {
                    schemaName: docOf(i)!.schemaName,
                    name: docOf(i)!.name,
                  },
                }"
                class="link wrap-anywhere font-medium"
                >{{ docOf(i)!.name }}</router-link
              >
              <span v-if="docOf(i)!.date">{{ day(docOf(i)!.date) }}</span>
              <span v-if="docOf(i)!.party" class="wrap-anywhere">{{
                docOf(i)!.party
              }}</span>
            </span>
            <span class="block" data-test="gst-f5-issue-words">{{
              issueWords(i)
            }}</span>
            <button
              v-if="
                discounts.length > FIRST_DISCOUNTS &&
                i ===
                  discounts[
                    (allDiscounts ? discounts.length : FIRST_DISCOUNTS) - 1
                  ]
              "
              type="button"
              class="link"
              :aria-expanded="allDiscounts"
              data-test="gst-f5-discounts-toggle"
              @click="allDiscounts = !allDiscounts"
            >
              {{
                allDiscounts
                  ? t('invoiceNames.hide')
                  : t('invoiceNames.showAll', {
                      count: String(discounts.length),
                    })
              }}
            </button>
          </li>
        </ul>
      </section>

      <!-- Issue 120, InvoiceNow slice 1: not ready, or ready with reversed
           documents, the readiness closes the page; not printed, not in
           "To look at". -->
      <InvoiceNowReadiness
        v-if="invoiceNow && inShowsSection"
        :data="invoiceNow"
        :uncoded-listed="ret.uncodedLines.length > 0"
        @uncoded="toUncoded"
      />
    </template>
  </div>
</template>

<style>
/* The box numbers in a column of their own width, right-aligned. */
.gst-f5-sheet .gst-f5-box-no {
  min-width: 1.5rem;
  flex-shrink: 0;
  text-align: right;
}
/* A box's figure and the lines under it: below 480 px (a card), the words
   wrap instead of widening the card. */
@media (max-width: 479px) {
  .gst-f5-sheet .gst-f5-boxes td.gst-f5-figure {
    white-space: normal;
  }
}
.gst-f5-print-only {
  display: none;
}
/* Print: the browser's, the return alone (the preview sentence, the
   period, the state line, the boxes, the tie and the uncoded lines),
   without the app around it, the page's controls, the uncoded lines' way
   out (Product/UX S4-3 on SG7) or the issues. */
@media print {
  body.gst-f5-printing * {
    visibility: hidden;
  }
  body.gst-f5-printing .gst-f5-sheet,
  body.gst-f5-printing .gst-f5-sheet * {
    visibility: visible;
  }
  body.gst-f5-printing .gst-f5-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.gst-f5-printing .gst-f5-print-only {
    display: block;
  }
  body.gst-f5-printing .gst-f5-sheet .gst-f5-no-print {
    display: none;
  }
  body.gst-f5-printing .gst-f5-sheet tr {
    break-inside: avoid;
  }
  /* The tie on one page, its heading and badge with its table
     (Product/UX S4-4 on SG7). */
  body.gst-f5-printing .gst-f5-sheet .gst-f5-tie {
    break-inside: avoid;
  }
  body.gst-f5-printing .gst-f5-sheet .gst-f5-tie > h2,
  body.gst-f5-printing .gst-f5-sheet .gst-f5-tie > p,
  body.gst-f5-printing .gst-f5-sheet .gst-f5-tie h3 {
    break-after: avoid;
  }
}
</style>
