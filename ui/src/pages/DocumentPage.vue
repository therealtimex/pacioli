<script setup lang="ts">
/**
 * One document, read-only: status, content, ledger entries, and the
 * approvals it went through. An invoice (#69 D1, ui r124): its payments and
 * credits, what is still owed, the drafts waiting to settle it, and its
 * history.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  documentState,
  documentStatusKey,
  type DocumentViewPayload,
} from '../lib/views';
import {
  journalParty,
  type BeforeItsBill,
  type BilledAgain,
  type BilledTwice,
  type GoodsBack,
  type ContractorVat,
  type FreeGoods,
  type OrderVat,
  type OtherPrice,
  type KeptVat,
  type CostsNothingRow,
  type PointsBack,
  type PointsSpent,
  type TaxChosen,
  type VatCutLeft,
  type LateBill,
  type VatInCost,
  type VatNotDeducted,
  type CashCost,
  type DepreciationLeftOut,
  type PayrollMonth,
  type CountsAsPaid,
  type OpensOnlyIn,
  type ForeignPaidBefore,
  type HeldTaxNotes,
  type WriteOffOnto,
  type VatOnDirectSale,
  type VatCutNote,
  type ItemTaxNow,
  type VatNotDeclared,
} from '../lib/view';
import { documentEnteredUnits } from '../lib/catalog';
import { session, t } from '../lib/session';
import { historyOf, settlementsOf } from '../lib/settlements';
import { documentTypeName } from '../lib/docTypes';
import { usePageTitle } from '../lib/usePageTitle';
import { amt, day, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { requesterText } from '../lib/cashierNames';
import { useLoad } from '../lib/useLoad';
import { NUMBER_ONLY, useBackLink } from '../lib/backLink';
import Badge from '../components/ui/Badge.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import { errorWords, recordState } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import ReviewLayout from '../components/ReviewLayout.vue';
import Card from '../components/ui/Card.vue';
import DeciderLabel from '../components/DeciderLabel.vue';
import DocumentContent from '../components/DocumentContent.vue';
import PrintButton from '../components/PrintButton.vue';
import { printHasResults, printState } from '../lib/printState';
import AnswersBeside from '../components/AnswersBeside.vue';
import SourceFiles from '../components/SourceFiles.vue';
import ImportSourceNote from '../components/ImportSourceNote.vue';
import { SOURCE_DOCUMENTS } from '../lib/sources';
import { canPrint, offersSimplified } from '../lib/print';
import { orderOf, orderStatusKey } from '../lib/orders';
import { isStockSchema, stockLinks } from '../lib/stock';
import { documentTone } from '../lib/statusTone';
import RelatedRecords from '../components/RelatedRecords.vue';
import LinkPicker from '../components/LinkPicker.vue';
import {
  chipRefusal,
  drafterOf,
  linksBody,
  ownDraft,
  readRelated,
  refusalText,
  relatedHint,
  relatedRows,
  type RelatedRecord,
} from '../lib/related';
import { approvedToPost, requestState, samePrincipal } from '../lib/ownDraft';
import OwnDraftActions from '../components/OwnDraftActions.vue';
import { saveKey } from '../lib/draftForm';
import { ApiError } from '../lib/api';
import PaymentsCredits from '../components/PaymentsCredits.vue';
import DocumentHistory from '../components/DocumentHistory.vue';
import GoodsBackNotice from '../components/GoodsBackNotice.vue';
import StockLinksCard from '../components/StockLinksCard.vue';
import StatusBadge from '../components/StatusBadge.vue';
import EInvoiceCard from '../components/EInvoiceCard.vue';
import CostsNothingNote from '../components/CostsNothingNote.vue';
import PointsBackCard from '../components/PointsBackCard.vue';
import PointsSpentCard from '../components/PointsSpentCard.vue';
import FixedAssetWarningsNote from '../components/FixedAssetWarningsNote.vue';
import TaxChosenNote from '../components/TaxChosenNote.vue';
import BeforeItsBillNotice from '../components/BeforeItsBillNotice.vue';
import ItemTaxNowNotice from '../components/ItemTaxNowNotice.vue';
import VatCutNotice from '../components/VatCutNotice.vue';
import LateBillsNotice from '../components/LateBillsNotice.vue';
import BilledAgainNotice from '../components/BilledAgainNotice.vue';
import BilledTwiceNotice from '../components/BilledTwiceNotice.vue';
import ReturnNotice from '../components/ReturnNotice.vue';
import type {
  InCopyView,
  ReturnNoteView,
} from '../../../agent-tools/viewTypes';
import ContractorVatNotice from '../components/ContractorVatNotice.vue';
import FreeGoodsNotice from '../components/FreeGoodsNotice.vue';
import FuelNotice from '../components/FuelNotice.vue';
import OtherPriceNotice from '../components/OtherPriceNotice.vue';
import KeptVatNotice from '../components/KeptVatNotice.vue';
import VatInCostNotice from '../components/VatInCostNotice.vue';
import VatNotDeductedNotice from '../components/VatNotDeductedNotice.vue';
import CashCostNotice from '../components/CashCostNotice.vue';
import DepreciationLeftOutNotice from '../components/DepreciationLeftOutNotice.vue';
import PayrollMonthNotice from '../components/PayrollMonthNotice.vue';
import CountsAsPaidNotice from '../components/CountsAsPaidNotice.vue';
import OpensOnlyInNotice from '../components/OpensOnlyInNotice.vue';
import ForeignPaidBeforeNotice from '../components/ForeignPaidBeforeNotice.vue';
import ForeignPaidTwiceNotice from '../components/ForeignPaidTwiceNotice.vue';
import HeldTaxNotesNotice from '../components/HeldTaxNotesNotice.vue';
import WriteOffOntoNotice from '../components/WriteOffOntoNotice.vue';
import VatOnDirectSaleNotice from '../components/VatOnDirectSaleNotice.vue';
import type { ForeignPaidTwiceList } from '../lib/periodClose';
import { isVietnam } from '../lib/vatReturn';
import type { EInvoiceOne } from '../lib/einvoices';

/**
 * #95: a viewer's sign-in: no Print (not a view a viewer reads) and no
 * links to pages a viewer doesn't open (quotes, orders, contacts, price
 * lists): their names as text.
 */
const reader = computed(() => session.role === 'viewer');
const props = defineProps<{ schemaName: string; name: string }>();

const doc = useLoad(() =>
  api.view<DocumentViewPayload>(
    token(),
    `document/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
      props.name
    )}`
  )
);
/** Issue 256: the taxes Pacioli chose on an invoice's draft. */
const taxChosen = computed(
  () => doc.data.value?.document?.taxChosen as TaxChosen[] | undefined
);
/** Issues 258, 264: its lines at 8 %, and at 10 % though they left at 8 %. */
const itemTaxNow = computed(
  () => doc.data.value?.document?.itemTaxNow as ItemTaxNow | undefined
);
const vatNotDeclared = computed(
  () => doc.data.value?.document?.vatNotDeclared as VatNotDeclared | undefined
);
const vatCut = computed(
  () => doc.data.value?.document?.vatCut as VatCutNote | undefined
);
const vatCutLeft = computed(
  () => doc.data.value?.document?.vatCutLeft as VatCutLeft | undefined
);
/** Issue 287: a bill's VAT that is part of the cost. */
/** Issue 301: its part in another year's costs. */
const lateBill = computed(
  () => doc.data.value?.document?.lateBill as LateBill | undefined
);
const vatInCost = computed(
  () => doc.data.value?.document?.vatInCost as VatInCost | undefined
);
/** Issues 245, 250: a write-off onto cash, assets a month leaves out. */
const opensOnlyIn = computed(
  () => doc.data.value?.document?.opensOnlyIn as OpensOnlyIn | undefined
);
const countsAsPaid = computed(
  () => doc.data.value?.document?.countsAsPaid as CountsAsPaid | undefined
);
const foreignPaidBefore = computed(
  () =>
    doc.data.value?.document?.foreignPaidBefore as ForeignPaidBefore | undefined
);
const foreignPaidTwice = computed(() => {
  const one = doc.data.value?.document?.foreignPaidTwice as
    | ForeignPaidTwiceList['invoices'][number]
    | undefined;
  return one ? { count: 1, invoices: [one] } : null;
});
const heldTaxNotes = computed(
  () => doc.data.value?.document?.heldTaxNotes as HeldTaxNotes | undefined
);
const writeOffOnto = computed(
  () => doc.data.value?.document?.writeOffOnto as WriteOffOnto | undefined
);
const depreciationLeftOut = computed(
  () =>
    doc.data.value?.document?.depreciationLeftOut as
      | DepreciationLeftOut
      | undefined
);
const payrollMonth = computed(
  () => doc.data.value?.document?.payrollMonth as PayrollMonth | undefined
);
/** Issue 293: what paying bills of 5 million đồng or more in cash may cost. */
const cashCost = computed(
  () => doc.data.value?.document?.cashCost as CashCost | undefined
);
/** Issue 287: the VAT it puts on 133, which this company can't deduct. */
const vatNotDeducted = computed(
  () => doc.data.value?.document?.vatNotDeducted as VatNotDeducted | undefined
);
/** Issue 321: its VAT, though this company pays VAT on revenue. */
const vatOnDirectSale = computed(
  () =>
    doc.data.value?.document?.vatOnDirectSale as VatOnDirectSale | undefined
);
/** Issue 201: the loyalty points a return gives back; none once cancelled. */
const pointsBack = computed(() => {
  const d = doc.data.value?.document;
  return d && !d.cancelled
    ? (d.loyaltyReturned as PointsBack | undefined)
    : undefined;
});
/** Issue 197: points it earned, or its sale did, that later sales used. */
const pointsSpent = computed(
  () =>
    doc.data.value?.document.loyaltyPointsSpent as PointsSpent | undefined
);
/** Issue 330: VAT a sale kept from its receipt's cancelled bill. */
const freeGoods = computed(
  () => doc.data.value?.document.freeGoods as FreeGoods | undefined
);
const keptVat = computed(
  () => doc.data.value?.document.keptVat as KeptVat | undefined
);
/** Issue 460: at another price than its goods receipt. */
const otherPrice = computed(
  () => doc.data.value?.document.otherPrice as OtherPrice | undefined
);
/** Issue 474: a bill of the same order has a goods receipt's goods. */
const orderVat = computed(
  () => doc.data.value?.document.orderVat as OrderVat | undefined
);
/** Issue 298: VAT on a foreign contractor's bill. */
const contractorVat = computed(
  () => doc.data.value?.document.contractorVat as ContractorVat | undefined
);
/** Issue 384. */
const returnNote = computed(
  () => doc.data.value?.document.returnNote as ReturnNoteView | undefined
);
const linesChanged = computed(
  () =>
    doc.data.value?.document.linesChanged as { canPutBack: boolean } | undefined
);
/** Issue 376: posted or cancelled while these books were a copy. */
const inCopy = computed(
  () => doc.data.value?.document.inCopy as InCopyView | undefined
);
const inCopyWords = computed(() =>
  !inCopy.value?.cancelled
    ? 'copy.here.posted'
    : inCopy.value.posted
    ? 'copy.here.both'
    : 'copy.here.cancelled'
);
/** Issue 343: units a debit note took off, billed again. */
const goodsBack = computed(
  () => doc.data.value?.document.goodsBack as GoodsBack | undefined
);
const billedAgain = computed(
  () => doc.data.value?.document.billedAgain as BilledAgain | undefined
);
/** Issue 258: a recurring sale's period billed by hand too. */
const billedTwice = computed(
  () => doc.data.value?.document.billedTwice as BilledTwice | undefined
);
/** Issue 326: bills entered earlier and dated later than this draft. */
const beforeItsBill = computed(
  () => doc.data.value?.document.beforeItsBill as BeforeItsBill[] | undefined
);
/** Issue 208: goods a stock document takes out at a cost of 0, and why. */
const costsNothing = computed(
  () =>
    doc.data.value?.document.costsNothing as CostsNothingRow[] | undefined
);
/**
 * issue 114 (task 114p): a Vietnamese sales invoice's e-invoice state
 * (a card, with a link to its page) while e-invoicing is on. Its read
 * failing hides the card: the document itself is still shown.
 */
const einvoice = useLoad<EInvoiceOne | null>(async () => {
  if (
    props.schemaName !== 'SalesInvoice' ||
    !isVietnam(session.companyView?.country)
  )
    return null;
  const out = await api.view<{ einvoices: EInvoiceOne }>(token(), 'einvoices', {
    invoice: props.name,
  });
  return out.einvoices;
});
const einvoiceShown = computed(() =>
  einvoice.data.value?.einvoicing.on ? einvoice.data.value : null
);
onMounted(doc.load);
onMounted(einvoice.load);
// ui-dev's reading S3-1: on a reload the company view may come after the
// page mounts; read the e-invoice once it says Vietnam.
watch(
  () => session.companyView?.country ?? null,
  (country, before) => {
    if (country !== before) void einvoice.load();
  }
);
watch(
  () => [props.schemaName, props.name],
  () => {
    void doc.load();
    void einvoice.load();
  }
);

const d = computed(() => doc.data.value?.document ?? null);
const state = computed(() => (d.value ? documentState(d.value.status) : null));
const entries = computed(() => d.value?.ledgerEntries ?? []);
/** An invoice: the posted journal entries that settle it (WP8.3), by name. */
const settledBy = computed(() =>
  Array.isArray(d.value?.settledBy)
    ? (d.value!.settledBy as unknown[]).map(String)
    : null
);
/** #19: its links to receipts, shipments or invoices (null: none). */
const links = computed(() => stockLinks(d.value));
/**
 * #69 D1: an invoice's payments and credits, still owed, the drafts that
 * wait to settle it (null: the view has none, so the journal entries that
 * settle it are listed as before). A draft owes nothing yet: no card.
 */
const pays = computed(() =>
  settlementsOf(d.value, session.company?.currency ?? null)
);
const showPays = computed(
  () =>
    pays.value !== null &&
    (pays.value.stillOwed !== null ||
      pays.value.rows.length > 0 ||
      pays.value.waiting.length > 0)
);
/** #69 D1: its history (null: the view has none; the approvals list stays). */
const history = computed(() =>
  doc.data.value ? historyOf(doc.data.value) : null
);
/** Its own party, shown in its lines above: not repeated on each row. */
const party = computed(() => journalParty(d.value));
/**
 * Issue 231: its related records (Product/UX answer A, B): on a journal
 * entry in place of "Settlements"; on the records it links, after
 * "Payments and credits".
 */
const related = computed(() => readRelated(d.value?.related));
const relRows = computed(() =>
  relatedRows(related.value, {
    entryParty: party.value,
    companyCurrency: session.company?.currency ?? null,
  })
);
const drafter = computed(() =>
  drafterOf(history.value?.find((e) => e.event === 'drafted')?.by ?? null)
);
const draftEntry = computed(
  () => d.value?.schemaName === 'JournalEntry' && state.value === 'draft'
);
/** S2-3: its drafter, signed in, links its records here (own drafts only). */
const mine = computed(
  () =>
    draftEntry.value &&
    !reader.value &&
    ownDraft(drafter.value, session.name || null, samePrincipal)
);
/**
 * Issue 231 part 2: its drafter's own draft of a type that keeps source
 * files (invoices and payments too, Product/UX S3-4): attach, remove, put
 * back.
 */
const ownFiles = computed(
  () =>
    state.value === 'draft' &&
    SOURCE_DOCUMENTS.includes(d.value?.schemaName ?? '') &&
    !reader.value &&
    ownDraft(drafter.value, session.name || null, samePrincipal)
);
/** Product/UX S2-1: where its requests stand. */
const requests = computed(() =>
  requestState(doc.data.value?.approvals ?? [], doc.data.value?.batches ?? [])
);
/** Issue 287: what works then depends on it. */
const approvedAlready = computed(() =>
  approvedToPost(doc.data.value?.approvals ?? [], doc.data.value?.batches ?? [])
);
/** One line, before any change, while a request waits (files and links). */
const waitingLine = computed(
  () => (ownFiles.value || mine.value) && requests.value === 'waiting'
);
/**
 * Sweep 12-19 item 28 (Product/UX 231 p2 S4-2): asked from here, the draft
 * is read again and its card goes; the waiting line takes focus, not the
 * page's start.
 */
async function askedHere() {
  await doc.load();
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=own-waiting]')?.focus();
}
/** S2-1: no request that can still post it: ask (again) from here. */
const askHere = computed(() => {
  const schemaName = d.value?.schemaName;
  return ownFiles.value &&
    requests.value !== 'waiting' &&
    (schemaName === 'JournalEntry' ||
      schemaName === 'SalesInvoice' ||
      schemaName === 'PurchaseInvoice' ||
      schemaName === 'Payment')
    ? schemaName
    : null;
});
const askSummary = computed(() =>
  String(d.value?.userRemark ?? d.value?.party ?? '')
);
/** D: a draft related to nothing says so, inside the card. */
const hint = computed(() => {
  const h = relatedHint({
    schemaName: d.value?.schemaName ?? '',
    draft: draftEntry.value,
    content: d.value,
    records: related.value,
    drafter: drafter.value,
    me: session.name || null,
    same: samePrincipal,
  });
  if (!h) return null;
  if (h.kind === 'own') return t('linkedRecords.hint.own');
  if (h.kind === 'agent') return t('linkedRecords.hint.agent', { agent: h.agent });
  if (h.kind === 'person')
    return t('linkedRecords.hint.person', { person: h.person });
  return t('linkedRecords.hint.unknown');
});
const chips = ref<RelatedRecord[]>([]);
watch(
  related,
  (r) => {
    chips.value = r.filter((x) => x.how === 'linked');
  },
  { immediate: true }
);
const linkKeys = (list: RelatedRecord[]) =>
  list.map((c) => `${c.schemaName}/${c.name}`).join('|');
const linksDirty = computed(
  () =>
    linkKeys(chips.value) !==
    linkKeys(related.value.filter((x) => x.how === 'linked'))
);
const linkRefusal = ref<{ index: number; text: string } | null>(null);
const linksSaving = ref(false);
const linksSaved = ref(false);
const linksError = ref('');
async function saveLinks() {
  if (!d.value) return;
  linkRefusal.value = null;
  linksError.value = '';
  linksSaved.value = false;
  linksSaving.value = true;
  try {
    await api.setDraftLinks(token(), {
      draftedBy: session.name,
      idempotencyKey: saveKey(Date.now()),
      name: d.value.name,
      links: linksBody(chips.value),
    });
    linksSaved.value = true;
    await doc.load();
    // Product/UX S3-1 (screens round): Save turns off once saved; focus
    // goes to the line that says so, never to the page's start.
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=related-saved]')?.focus();
  } catch (err) {
    const r = err instanceof ApiError ? chipRefusal(err.details) : null;
    // At its chip; one that names no chip shown (the list changed) is said
    // under the picker, so it is never lost.
    if (r && err instanceof ApiError && r.index < chips.value.length)
      linkRefusal.value = {
        index: r.index,
        text: refusalText(t, r.code, err.message),
      };
    else linksError.value = handleError(err);
  } finally {
    linksSaving.value = false;
  }
}
/** #17: each line as entered in another unit (the document itself: not signed content). */
const entered = computed(() =>
  Array.isArray(d.value?.items)
    ? documentEnteredUnits(d.value!.items as Record<string, unknown>[])
    : null
);
/** v0.3: the quote an invoice was made from, and the price list it took rates from. */
const quote = computed(() =>
  typeof d.value?.quote === 'string' ? d.value.quote : null
);
/** #10: an invoice's party, whose contacts the Contacts page shows. */
const contactParty = computed(() =>
  ['SalesInvoice', 'PurchaseInvoice'].includes(String(d.value?.schemaName)) &&
  typeof d.value?.party === 'string'
    ? d.value.party
    : null
);
const priceList = computed(() =>
  typeof d.value?.priceList === 'string' ? d.value.priceList : null
);
/** #47: the order an invoice or a transfer was made from. */
const order = computed(() => orderOf(d.value));
/** A document's state, in the status colours (#76 S4-3: lib/statusTone). */
const tone = {
  draft: documentTone('draft'),
  posted: documentTone('posted'),
  cancelled: documentTone('cancelled'),
} as const;
/** A document's status in words; one the views don't list, as given. */
const statusWords = (s: string) => {
  // ui r140: an order's own states ('draft', 'confirmed', …) in its words.
  const k = documentStatusKey(s, props.schemaName) ?? orderStatusKey(s);
  return k ? t(k) : s;
};
/**
 * ui r140: a state with its own colour (an order's 'confirmed' is blue, as
 * on the order's page); the rest by draft, posted or cancelled.
 */
const statusTone = (s: string, st: keyof typeof tone) => {
  const own = documentTone(s);
  return own === 'default' ? tone[st] : own;
};
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
/**
 * Task ga1 (G3 area 1): back goes where the document was opened from (the
 * ledger, a report, a list); a document has no one list of its own.
 */
const { back } = useBackLink(() => null);
const block = computed(() =>
  recordState(Boolean(doc.data.value && d.value), doc.error.value)
);
usePageTitle(() =>
  d.value ? `${typeName(d.value.schemaName, d.value)} ${d.value.name}` : null
);
/** Task ga1: Print's buttons and results, shown apart, one state. */
const printing = printState();
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="document-page">
    <!-- Task ga1 (G3 area 1, issue 131): the Document template. Type and
         number come from the address, so the header shows while loading. -->
    <PageHeader :back="back">
      <!-- Product/UX ga1 as-built S3-1: an invoice's address can't say
           whether it is a credit note: its number alone until it loads. -->
      <template #title
        ><template v-if="d || !NUMBER_ONLY.has(schemaName)"
          >{{ typeName(d?.schemaName ?? schemaName, d) }}{{ ' ' }}</template
        ><span class="id whitespace-nowrap">{{
          d?.name ?? name
        }}</span></template
      >
      <template v-if="d && state" #status>
        <Badge :variant="statusTone(d.status, state)" data-test="doc-status">{{
          statusWords(d.status)
        }}</Badge>
      </template>
      <template
        v-if="d && state && !reader && canPrint(d.schemaName, state)"
        #actions
      >
        <!-- Issue 120 SG6b-2: "Print simplified tax invoice" too, when the
             view offers it on a posted sales invoice (lib/print). Task ga1
             (Product/UX ga1 S3-3): the buttons here, their results under
             the header. -->
        <PrintButton
          part="buttons"
          :state="printing"
          :schema-name="d.schemaName"
          :name="d.name"
          :draft="state === 'draft'"
          :simplified="offersSimplified(d, state)"
        />
      </template>
    </PageHeader>
    <PrintButton
      v-if="d && state && printHasResults(printing)"
      part="results"
      :state="printing"
      :schema-name="d.schemaName"
      :name="d.name"
      :draft="state === 'draft'"
      :simplified="offersSimplified(d, state)"
    />
    <template v-if="d && state">
      <Notice v-if="state === 'draft'" level="note">{{
        t('docPage.draft')
      }}</Notice>
      <!-- Task fa3 (issue 246; Product/UX fa3): a draft's depreciation
           that may be booked twice, read live; none once posted. -->
      <FixedAssetWarningsNote
        v-if="state === 'draft'"
        :warnings="d.fixedAssetWarnings"
        :checked-at="d.fixedAssetWarningsCheckedAt"
        :unavailable="Boolean(d.fixedAssetWarningsUnavailable)"
        :currency="session.company?.currency ?? null"
        id-base="fa-doc"
        context="draft"
      />
      <!-- Issue 256: a draft's tax Pacioli chose, to check before posting. -->
      <TaxChosenNote
        v-if="state === 'draft'"
        :chosen="taxChosen"
        :schema-name="schemaName"
      />
      <!-- Issue 326: dated before a bill that was entered earlier. -->
      <BeforeItsBillNotice
        v-if="state === 'draft' && beforeItsBill"
        :bills="beforeItsBill"
      />
      <!-- Issues 258, 264: 8 % after that rate ended; goods that left at 8 %,
           on lines at 10 %. As on the approval. -->
      <VatCutNotice v-if="state === 'draft' && vatCut" :cut="vatCut" />
      <!-- Lines without tax whose item has one now. -->
      <ItemTaxNowNotice
        v-if="state === 'draft' && itemTaxNow"
        :notes="[itemTaxNow]"
      />
      <!-- Issue 462: maybe fuel, on a sale from 1 January 2027. -->
      <FuelNotice
        v-if="state === 'draft' && vatNotDeclared"
        :notes="[vatNotDeclared]"
      />
      <VatCutNotice
        v-if="state === 'draft' && vatCutLeft"
        :left="vatCutLeft"
        context="draft"
      />
      <!-- Issue 330: VAT a sale kept from a cancelled bill. -->
      <KeptVatNotice v-if="state === 'draft' && keptVat" :notes="[keptVat]" />
      <!-- Issue 422: free goods that the bill leaves out. -->
      <FreeGoodsNotice
        v-if="state === 'draft' && freeGoods"
        :notes="[freeGoods]"
      />
      <!-- Issue 460: at another price than its goods receipt. -->
      <OtherPriceNotice
        v-if="state === 'draft' && otherPrice"
        :notes="[otherPrice]"
      />
      <!-- Issue 474: a bill of the same order has these goods. -->
      <OtherPriceNotice
        v-if="state === 'draft' && orderVat"
        :order-vats="[orderVat]"
      />
      <!-- Issue 298: VAT on a foreign contractor's bill. -->
      <ContractorVatNotice
        v-if="state === 'draft' && contractorVat"
        :notes="[contractorVat]"
      />
      <!-- Issue 258: a recurring sale's period billed by hand too. -->
      <BilledTwiceNotice
        v-if="state === 'draft' && billedTwice"
        :notes="[billedTwice]"
      />
      <!-- Issue 343: units a debit note took off, billed again. -->
      <BilledAgainNotice
        v-if="state === 'draft' && billedAgain"
        :notes="[billedAgain]"
      />
      <!-- Issue 364: goods that go back, or went back before this bill. -->
      <GoodsBackNotice
        v-if="
          goodsBack &&
          (state === 'draft' || goodsBack.kind === 'bill' || goodsBack.isPosted)
        "
        :notes="[goodsBack]"
      />
      <!-- Issue 384: what a draft return gives back beside what was charged;
           a posted invoice whose lines an earlier version changed. -->
      <ReturnNotice
        v-if="state === 'draft' && returnNote"
        :notes="[returnNote]"
      />
      <Notice
        v-if="linesChanged"
        level="attention"
        :title="t('changedInvoices.here.title')"
        data-test="document-lines-changed"
      >
        {{
          t(
            linesChanged.canPutBack
              ? 'changedInvoices.here.can'
              : 'changedInvoices.here.cant'
          )
        }}
        <template #action
          ><router-link :to="{ name: 'changed-invoices' }" class="link">{{
            t('changedInvoices.notice.open')
          }}</router-link></template
        >
      </Notice>
      <Notice v-if="inCopy" level="note" data-test="document-in-copy">{{
        t(inCopyWords, { at: when(inCopy.until) })
      }}</Notice>
      <!-- Issue 287: a bill's VAT that is part of the cost. -->
      <VatInCostNotice
        v-if="vatInCost && (state === 'draft' || vatInCost.selfOwed)"
        :notes="[vatInCost]"
        :status="
          approvedAlready
            ? 'approved'
            : requests === 'waiting'
            ? 'pending'
            : undefined
        "
        :currency="session.company?.currency ?? null"
        :context="state === 'draft' ? 'draft' : 'posted'"
      />
      <!-- Issue 287: VAT on 133 this company can't deduct. -->
      <VatNotDeductedNotice
        v-if="state === 'draft' && vatNotDeducted"
        :notes="[vatNotDeducted]"
        :status="approvedAlready ? 'approved' : undefined"
        :currency="session.company?.currency ?? null"
        context="draft"
      />
      <CountsAsPaidNotice
        v-if="state === 'draft' && countsAsPaid"
        :documents="[{ countsAsPaid }]"
      />
      <OpensOnlyInNotice
        v-if="state === 'draft' && opensOnlyIn"
        :opens-only-in="opensOnlyIn"
      />
      <ForeignPaidBeforeNotice
        v-if="state === 'draft' && foreignPaidBefore"
        :entries="[{ foreignPaidBefore }]"
      />
      <ForeignPaidTwiceNotice
        v-if="foreignPaidTwice"
        :list="foreignPaidTwice"
        on-invoice
      />
      <HeldTaxNotesNotice
        v-if="state === 'draft' && heldTaxNotes"
        :documents="[{ heldTaxNotes }]"
      />
      <WriteOffOntoNotice
        v-if="state === 'draft' && writeOffOnto"
        :write-offs="[{ writeOffOnto }]"
      />
      <DepreciationLeftOutNotice
        v-if="state === 'draft' && depreciationLeftOut"
        :months="[depreciationLeftOut]"
      />
      <PayrollMonthNotice
        v-if="state === 'draft' && payrollMonth"
        :entries="[{ payrollMonth }]"
      />
      <!-- Issue 293: bills it pays in cash, while a bank still can. -->
      <CashCostNotice
        v-if="state === 'draft' && cashCost"
        :costs="[cashCost]"
      />
      <LateBillsNotice v-if="lateBill" :bills="[lateBill]" own />
      <!-- Issue 321: VAT on a sale, though it is paid on revenue. -->
      <VatOnDirectSaleNotice
        v-if="state === 'draft' && vatOnDirectSale"
        :notes="[vatOnDirectSale]"
        :status="approvedAlready ? 'approved' : undefined"
        :currency="session.company?.currency ?? null"
        context="draft"
      />
      <Notice v-if="state === 'cancelled'" level="note">{{
        t('docPage.cancelled')
      }}</Notice>
    </template>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(doc.error.value)"
      @retry="doc.load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <ReviewLayout v-if="doc.data.value && d && state" fit="content">
        <Card class="p-4">
          <p
            v-if="quote || order || priceList || (contactParty && !reader)"
            class="text-sm mb-3 flex flex-wrap gap-x-4 gap-y-1"
            data-test="doc-origin"
          >
            <span v-if="quote"
              >{{ t('docPage.fromQuote') }}{{ ' '
              }}<router-link
                v-if="!reader"
                :to="{ name: 'quote', params: { name: quote } }"
                class="link id"
                >{{ quote }}</router-link
              ><span v-else class="id">{{ quote }}</span></span
            >
            <span v-if="order"
              >{{ t('docPage.fromOrder') }}{{ ' '
              }}<router-link
                v-if="!reader"
                :to="{ name: 'order', params: { name: order } }"
                class="link id"
                data-test="doc-order"
                >{{ order }}</router-link
              ><span v-else class="id" data-test="doc-order">{{
                order
              }}</span></span
            >
            <span v-if="contactParty && !reader"
              ><router-link
                :to="{ name: 'contacts', query: { party: contactParty } }"
                class="link"
                data-test="doc-contacts"
                >{{
                  t('docPage.contacts', { party: contactParty })
                }}</router-link
              ></span
            >
            <span v-if="priceList"
              >{{ t('quotes.priceList') }}:{{ ' '
              }}<router-link
                v-if="!reader"
                :to="{ name: 'price-list', params: { name: priceList } }"
                class="link"
                >{{ priceList }}</router-link
              ><span v-else>{{ priceList }}</span></span
            >
          </p>
          <DocumentContent
            :snapshot="d"
            :tax-chosen="state === 'draft' ? taxChosen : undefined"
            :lines="
              d.schemaName === 'JournalEntry' ||
              (isStockSchema(d.schemaName) && !d.submitted)
            "
            :entered="entered"
            :hide-outstanding="Boolean(pays && showPays)"
          />
          <!-- Issue 208: goods out at a cost of 0, and why. -->
          <CostsNothingNote
            v-if="costsNothing"
            :rows="costsNothing"
            :content="d"
            :currency="session.company?.currency ?? null"
            class="mt-3"
          />
        </Card>

        <!-- Issue 201: the loyalty points a return gives back. -->
        <PointsBackCard
          v-if="pointsBack"
          :back="pointsBack"
          :total="d.grandTotal"
          :currency="session.company?.currency ?? null"
          :posted="Boolean(d.submitted)"
          page
        />
        <PointsSpentCard
          v-if="pointsSpent"
          :spent="pointsSpent"
          :currency="session.company?.currency ?? null"
          :cancels="Boolean(d.cancelled)"
          page
        />

        <!-- #22: outside the document's card: read from the import record,
           never signed, never what is approved. -->
        <ImportSourceNote v-if="d.importSource" :source="d.importSource" />

        <EInvoiceCard v-if="einvoiceShown" :entry="einvoiceShown" />

        <StockLinksCard
          v-if="links"
          :links="links"
          :schema-name="d.schemaName"
        />

        <!-- Issue 310: after the posting the entry may be wrong. -->
        <AnswersBeside
          v-if="d.answersBeside"
          :beside="d.answersBeside"
          decided
        />

        <Alert
          v-if="waitingLine"
          tone="info"
          tabindex="-1"
          data-test="own-waiting"
          >{{ t('ownFiles.waiting') }}</Alert
        >
        <SourceFiles
          v-if="SOURCE_DOCUMENTS.includes(d.schemaName)"
          :schema-name="d.schemaName"
          :name="d.name"
          :own="ownFiles"
          :posted="Boolean(d.submitted)"
          boxed
          @changed="doc.load()"
        />

        <PaymentsCredits
          v-if="pays && showPays"
          :s="pays"
          :schema-name="d.schemaName"
          :can-pay="Boolean(d.payHere) && !reader"
          :name="d.name"
        />
        <!-- Issue 231: one card for what a record is related to (in place
           of a journal entry's "Settlements"); its drafter links here. -->
        <RelatedRecords
          v-if="relRows.length || hint || mine"
          :rows="relRows"
          :reader="reader"
          :hint="hint"
        >
          <div v-if="mine" class="space-y-3 pt-2" data-test="related-edit">
            <h3 class="font-semibold">{{ t('linkedRecords.pick.title') }}</h3>
            <LinkPicker
              v-model="chips"
              :refusal="linkRefusal"
              :disabled="linksSaving"
              id-prefix="doc-links"
            />
            <div class="flex flex-wrap items-center gap-2">
              <Button
                :disabled="!linksDirty"
                :loading="linksSaving"
                data-test="related-save"
                @click="saveLinks"
                >{{
                  linksSaving
                    ? t('linkedRecords.pick.saving')
                    : t('linkedRecords.pick.save')
                }}</Button
              >
              <p
                v-if="linksSaved"
                class="text-sm text-text-muted"
                role="status"
                tabindex="-1"
                data-test="related-saved"
              >
                {{ t('linkedRecords.pick.saved') }}
              </p>
            </div>
            <Alert v-if="linksError" tone="error" data-test="related-error">{{
              linksError
            }}</Alert>
          </div>
        </RelatedRecords>
        <Card
          v-if="askHere"
          class="p-4 sm:p-6 space-y-2"
          data-test="own-ask-here"
        >
          <h2 class="font-semibold text-lg">{{ t('ownFiles.ask.title') }}</h2>
          <p
            v-if="requests === 'stale'"
            class="text-text-muted"
            data-test="own-ask-stale"
          >
            {{ t('ownFiles.ask.stale') }}
          </p>
          <OwnDraftActions
            :schema-name="askHere"
            :name="d.name"
            :summary="askSummary"
            @posted="doc.load()"
            @asked="askedHere"
          />
        </Card>
        <Card
          v-if="settledBy !== null && pays === null"
          class="p-4 sm:p-6 space-y-2"
          data-test="doc-settlements"
        >
          <h2 class="font-semibold text-lg">{{ t('docPage.settlements') }}</h2>
          <template v-if="settledBy !== null && pays === null">
            <p v-if="!settledBy.length" class="text-text-muted">
              {{ t('docPage.notSettledByJe') }}
            </p>
            <ul v-else class="flex flex-wrap gap-x-3 gap-y-1">
              <li class="text-text-muted">{{ t('docPage.settledBy') }}</li>
              <li v-for="je in settledBy" :key="je" data-test="settled-by">
                <router-link
                  :to="{
                    name: 'document',
                    params: { schemaName: 'JournalEntry', name: je },
                  }"
                  class="link font-medium"
                  >{{ je }}</router-link
                >
              </li>
            </ul>
          </template>
        </Card>

        <Card class="p-4 sm:p-6 space-y-2">
          <h2 class="font-semibold text-lg">{{ t('docPage.ledger') }}</h2>
          <p v-if="!entries.length" class="text-text-muted">
            {{ t('docPage.noLedger') }}
          </p>
          <div v-else class="overflow-x-auto">
            <!-- Below 640 px one card per ledger row, as in DocumentContent
               (#71, task 71). -->
            <table
              class="tbl tbl-cards tbl-cards-wide"
              role="table"
              data-test="doc-ledger"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('ledger.col.date') }}</th>
                  <th role="columnheader">{{ t('doc.col.account') }}</th>
                  <th role="columnheader">{{ t('doc.col.party') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.debit') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.credit') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(e, i) in entries"
                  :key="i"
                  role="row"
                  :class="e.reverted ? 'line-through text-text-muted' : ''"
                  :data-reverted="e.reverted"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(e.date) }}
                  </td>
                  <td role="cell" :data-label="t('doc.col.account')">
                    <router-link
                      :to="{ path: '/ledger', query: { account: e.account } }"
                      class="link"
                      >{{ e.account }}</router-link
                    >
                  </td>
                  <td
                    class="cell-text"
                    :class="{ 'cell-none': !e.party }"
                    role="cell"
                    :data-label="t('doc.col.party')"
                  >
                    {{ e.party ?? '' }}
                  </td>
                  <td
                    class="num"
                    :class="{ 'cell-none': !amt(e.debit, null, true) }"
                    role="cell"
                    :data-label="t('doc.col.debit')"
                  >
                    {{ amt(e.debit, null, true) }}
                  </td>
                  <td
                    class="num"
                    :class="{ 'cell-none': !amt(e.credit, null, true) }"
                    role="cell"
                    :data-label="t('doc.col.credit')"
                  >
                    {{ amt(e.credit, null, true) }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p
              v-if="entries.some((e) => e.reverted)"
              class="text-sm text-text-muted mt-1"
            >
              {{ t('docPage.reverted') }}
            </p>
          </div>
        </Card>

        <template #aside>
          <DocumentHistory
            v-if="history"
            :rows="history"
            :schema-name="d.schemaName"
            :name="d.name"
            :label="`${typeName(d.schemaName, d)} ${d.name}`"
            :document-status="d.status"
            :name-of="requesterText"
          />
          <Card v-else class="p-4 sm:p-6 space-y-2" data-test="doc-approvals">
            <h2 class="font-semibold text-lg">{{ t('docPage.approvals') }}</h2>
            <p
              v-if="
                !doc.data.value.approvals.length &&
                !doc.data.value.batches.length
              "
              class="text-text-muted"
            >
              {{ t('docPage.noApprovals') }}
            </p>
            <ul class="divide-y divide-border-subtle">
              <li
                v-for="b in doc.data.value.batches"
                :key="b.id"
                class="py-2 flex flex-wrap items-center gap-2"
              >
                <router-link
                  :to="{ name: 'detail', params: { id: b.id } }"
                  class="font-semibold link"
                  >{{ b.id }}</router-link
                >
                <span class="text-sm text-text-muted">{{
                  t('docPage.inBatch', {
                    position: b.position,
                    count: b.itemCount ?? '?',
                  })
                }}</span>
                <StatusBadge :status="b.status" />
                <DeciderLabel v-if="b.decision" :decision="b.decision" />
                <span v-if="b.decision" class="text-sm text-text-muted">{{
                  when(b.decision.decidedAt)
                }}</span>
              </li>
              <li
                v-for="a in doc.data.value.approvals"
                :key="a.id"
                class="py-2 flex flex-wrap items-center gap-2"
              >
                <router-link
                  :to="{ name: 'detail', params: { id: a.id } }"
                  class="font-semibold link"
                  >{{ a.id }}</router-link
                >
                <Badge v-if="a.action === 'cancel'" variant="danger">{{
                  t('action.cancel')
                }}</Badge>
                <Badge
                  v-else-if="a.action === 'confirm'"
                  variant="info"
                  data-test="doc-approval-confirm"
                  >{{ t('action.confirm') }}</Badge
                >
                <span v-else class="text-sm text-text-muted">{{
                  t('action.submit')
                }}</span>
                <StatusBadge
                  :status="a.status"
                  :effective-status="a.effectiveStatus"
                />
                <DeciderLabel v-if="a.decision" :decision="a.decision" />
                <span v-if="a.decision" class="text-sm text-text-muted">{{
                  when(a.decision.decidedAt)
                }}</span>
              </li>
            </ul>
          </Card>
        </template>
      </ReviewLayout>
    </StateBlock>
  </main>
</template>
