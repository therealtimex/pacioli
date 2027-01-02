<script setup lang="ts">
/**
 * One batch: the stored summary, hash and integrity, warnings, the documents
 * in posting order with their stored snapshots, and the decision.
 * Loaded with ?snapshots=1: everything shown comes from what was hashed.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { andParts } from '../lib/vnClose';
import { useDraftedFor } from '../lib/draftedFor';
import {
  batchWontPost,
  batchApproveBlockers,
  batchCantPost,
  batchOutOfDate,
  changedItems,
  changedOtherwise as otherwiseOf,
  staleCloses,
  closesStaleWayOutKeys,
  isHouseholdYearStart,
  contentOf,
  foreignLinesState,
  hasWriteOff,
  documentSummary,
  isHeldByRules,
  allPosted,
  postingNotice,
  itemWarning,
  journalParty,
  postsExactlyInBatch,
  settlesOf,
  batchBalanceIssue,
  unbalancedDocuments,
  type Batch,
  type PaymentMoney,
  cantPostWarning,
  changedOnlyAsCantPost,
  postsBefore,
  disabledWarning,
  waitsWordsKey,
} from '../lib/view';
import { deciderName } from '../lib/decider';
import {
  isNamedApprover,
  isOwnerSignIn,
  session,
  t,
  tn,
} from '../lib/session';
import { moreThanLeftAbove, moreThanLeftTitle } from '../lib/moreThanLeft';
import { redirectFor } from '../lib/credentials';
import {
  findingsLinkFor,
  isShownType,
  itemsWithOtherFindings,
  otherFindings,
  shownFindings,
  shownUnavailable,
} from '../lib/controlFindings';
import { batchKinds, documentTypeName } from '../lib/docTypes';
import { amt, dateRange, day, when } from '../lib/format';
import { batchStaleClause } from '../lib/incomeDistribution';
import { driftWords, itemStateText } from '../lib/drift';
import { api, handleError, token } from '../lib/useApi';
import {
  cashierName,
  draftedByText,
  giveCashierName,
  isCashierWho,
  requesterText,
} from '../lib/cashierNames';
import { ApiError, ownRefusal } from '../lib/api';
import { ADDRESS_GATE } from '../lib/apiError';
import {
  askedAgainWords,
  batchAgainVia,
  batchRulesNext,
  batchStopText,
  refusalText,
} from '../lib/ownDraft';
import { checkBuild } from '../lib/build';
import { fetchCreatingReason, type AgentActionsView } from '../lib/views';
import Alert from '../components/ui/Alert.vue';
import { focusAfter } from '../lib/focusHeading';
import Badge from '../components/ui/Badge.vue';
import { useBackLink } from '../lib/backLink';
import { errorWords, recordState } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import { couponShortWords } from '../lib/couponUses';
import {
  changedWhileOpenAbove,
  noProofWords,
  pricesPaidAbove,
} from '../lib/tillPrices';
import AverageRestNote from '../components/AverageRestNote.vue';
import RestStaysNotice from '../components/RestStaysNotice.vue';
import BeforeReturnNote from '../components/BeforeReturnNote.vue';
import ReturnPriceNote from '../components/ReturnPriceNote.vue';
import TillPricesNotice from '../components/TillPricesNotice.vue';
import RulesOnRequest from '../components/RulesOnRequest.vue';
import { rulesBlockers, rulesReason } from '../lib/approvalRules';
import { rulesRefusal } from '../lib/rulesRefused';
import DecidePanel from '../components/DecidePanel.vue';
import DecisionRecord from '../components/DecisionRecord.vue';
import DocumentContent from '../components/DocumentContent.vue';
import ForeignLinesNote from '../components/ForeignLinesNote.vue';
import RateCheckNote from '../components/RateCheckNote.vue';
import type { EnteredUnit } from '../lib/catalog';
import { fetchEntered } from '../lib/useEntered';
import SourceFiles from '../components/SourceFiles.vue';
import { signedSources } from '../lib/sources';
import DocumentLine from '../components/DocumentLine.vue';
import SettlesList from '../components/SettlesList.vue';
import RelatedRecords from '../components/RelatedRecords.vue';
import { batchRelatedRows } from '../lib/related';
import ImportSourceNote from '../components/ImportSourceNote.vue';
import ClaimReceiptsNote from '../components/ClaimReceiptsNote.vue';
import ClosingReason from '../components/ClosingReason.vue';
import RejectedInBatch from '../components/RejectedInBatch.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TakenBackNotice from '../components/TakenBackNotice.vue';
import { batchRejectedAbove, rowsLeftOut } from '../lib/rejectedBefore';
import LapsedNote from '../components/LapsedNote.vue';
import OpeningBesideNotice from '../components/OpeningBesideNotice.vue';
import BeforeItsBillNotice from '../components/BeforeItsBillNotice.vue';
import VatCutNotice from '../components/VatCutNotice.vue';
import BilledAgainNotice from '../components/BilledAgainNotice.vue';
import BilledTwiceNotice from '../components/BilledTwiceNotice.vue';
import DatedAsInvoiceNote from '../components/DatedAsInvoiceNote.vue';
import CreditedUnitsNotice from '../components/CreditedUnitsNotice.vue';
import ItemTaxNowNotice from '../components/ItemTaxNowNotice.vue';
import LeavesOutNotice from '../components/LeavesOutNotice.vue';
import MoreThanLeftNotice from '../components/MoreThanLeftNotice.vue';
import MaybeTwiceNotice from '../components/MaybeTwiceNotice.vue';
import ExemptionMovedNotice from '../components/ExemptionMovedNotice.vue';
import TaxLeftOutNotice from '../components/TaxLeftOutNotice.vue';
import GoodsBackNotice from '../components/GoodsBackNotice.vue';
import FctGoodsNotice from '../components/FctGoodsNotice.vue';
import ReturnNotice from '../components/ReturnNotice.vue';
import ContractorVatNotice from '../components/ContractorVatNotice.vue';
import FreeGoodsNotice from '../components/FreeGoodsNotice.vue';
import FuelNotice from '../components/FuelNotice.vue';
import { fuelAbove } from '../lib/fuelVat';
import OtherPriceNotice from '../components/OtherPriceNotice.vue';
import { pricesAbove, pricesTitle } from '../lib/otherPrice';
import KeptVatNotice from '../components/KeptVatNotice.vue';
import PaidInAdvanceNotice from '../components/PaidInAdvanceNotice.vue';
import { stillSpreadAbove } from '../lib/stillSpread';
import VatInCostNotice from '../components/VatInCostNotice.vue';
import VatNotDeductedNotice from '../components/VatNotDeductedNotice.vue';
import VatOnDirectSaleAbove from '../components/VatOnDirectSaleAbove.vue';
import VatOnDirectSaleNotice from '../components/VatOnDirectSaleNotice.vue';
import DistributionSplitNotice from '../components/DistributionSplitNotice.vue';
import MemberAgreementNotice from '../components/MemberAgreementNotice.vue';
import CantPostNow from '../components/CantPostNow.vue';
import StaleCauseNote from '../components/StaleCauseNote.vue';
import PostsToDisabled from '../components/PostsToDisabled.vue';
import ApprovalStop from '../components/ApprovalStop.vue';
import { blockersLeft, stopReasons } from '../lib/approvalStop';
import TillSectionCard from '../components/till/TillSectionCard.vue';
import { tillSectionOf } from '../lib/till';
import { changedWords, useLookAgain } from '../lib/lookAgain';
import { useNotesChanged } from '../lib/notesShown';
import { useTillNotes } from '../lib/useTillNotes';
import ReviewLayout from '../components/ReviewLayout.vue';
import VerificationDetails from '../components/VerificationDetails.vue';
import AfterDecision from '../components/AfterDecision.vue';
import AfterWithdrawal from '../components/AfterWithdrawal.vue';
import MoneyLater from '../components/MoneyLater.vue';
import WithdrawPanel from '../components/WithdrawPanel.vue';
import WithdrawnNotice from '../components/WithdrawnNotice.vue';
import { moneyAbove, withdrawnAs, withdrawnBlockers } from '../lib/withdraw';
import { fetchNextRequest, type NextRequest } from '../lib/nextRequest';
import { quickApproveFor } from '../lib/review';
import PaymentSettlesCard from '../components/PaymentSettlesCard.vue';
import CostsNothingNote from '../components/CostsNothingNote.vue';
import ReceiptDiscountNote from '../components/ReceiptDiscountNote.vue';
import ControlFindingsNote from '../components/ControlFindingsNote.vue';
import FixedAssetWarningsNote from '../components/FixedAssetWarningsNote.vue';
import NoticeAbove from '../components/NoticeAbove.vue';
import AnswersBeside from '../components/AnswersBeside.vue';
import NotesChanged from '../components/NotesChanged.vue';
import CashCostNotice from '../components/CashCostNotice.vue';
import DepreciationLeftOutNotice from '../components/DepreciationLeftOutNotice.vue';
import PayrollMonthNotice from '../components/PayrollMonthNotice.vue';
import CountsAsPaidNotice from '../components/CountsAsPaidNotice.vue';
import OpensOnlyInNotice from '../components/OpensOnlyInNotice.vue';
import ForeignPaidBeforeNotice from '../components/ForeignPaidBeforeNotice.vue';
import HeldTaxNotesNotice from '../components/HeldTaxNotesNotice.vue';
import WriteOffOntoNotice from '../components/WriteOffOntoNotice.vue';
import { billsAbove, titleKey } from '../lib/beforeItsBill';
import { cameInAbove } from '../lib/cameIn';
import { goodsBackAbove, goodsBackAboveText } from '../lib/goodsBack';
import { partsAbove, partsTitle, toComeAbove } from '../lib/partOfInvoice';
import { rateAbove } from '../lib/rateCheck';
import RefundCheckAbove from '../components/RefundCheckAbove.vue';
import RefundCheckNote from '../components/RefundCheckNote.vue';
import { tiesRefund } from '../lib/refunds';
import TaxChosenNote from '../components/TaxChosenNote.vue';
import {
  batchWarningIdentity,
  changeKind,
  warningsOf,
} from '../lib/fixedAssetWarnings';
import Notice from '../components/ui/Notice.vue';
import RefusedLast from '../components/RefusedLast.vue';
import { refusedNow } from '../lib/refusals';
import OpenedWithNotice from '../components/OpenedWithNotice.vue';
import { isUsualSignIn, openedWithWords } from '../lib/cashiers';
import PointsBackCard from '../components/PointsBackCard.vue';
import PointsSpentCard from '../components/PointsSpentCard.vue';

const props = defineProps<{ id: string }>();

const batch = ref<Batch | null>(null);
/** ui r166: not-current items that changed, and year-end closes out of date. */
const changed = computed(() => (batch.value ? changedItems(batch.value) : []));
/** Issue 325: why a till's sales can't be taken as paid, and the way out. */
const noProof = computed(() =>
  batch.value ? noProofWords(batch.value, t) : []
);
/** Issue 354: the ones it no longer covers for a known cause. */
const causes = computed(() => batch.value?.staleCauses ?? []);
/**
 * Issues 258, 407: a document whose invoice date, or whose customer's
 * exemption, moved away from the request's.
 */
const causeOf = (item: { schemaName: string; name: string }) =>
  causes.value.find(
    (c) => c.schemaName === item.schemaName && c.name === item.name
  );
/** The other changed ones, listed as before. */
const changedOtherwise = computed(() =>
  batch.value ? otherwiseOf(batch.value) : []
);
/** task g113 (d113 FU 3): a distribution out of date, in the page's words. */
const distClause = (
  s: NonNullable<NonNullable<Batch['notCurrent']>[number]['distributionStale']>
) =>
  batchStaleClause(
    s,
    t,
    (v) => amt(v, session.company?.currency ?? null),
    day
  );
const closes = computed(() => (batch.value ? staleCloses(batch.value) : []));
/**
 * ui r182 (core2 r174, issue 118; the lead: the single's way out, no new
 * words): a Vietnamese close out of date in the batch names the close's
 * approvals asked singly, oldest first, as links, as the single page does
 * (ui r185, Product/UX r182 S4: batch.closesWayOutLinked, "this batch").
 * With none, or for a close of another country, the batch's own way out.
 */
const closesWayOut = computed(() => {
  const own = batch.value?.id;
  const ids = [
    ...new Set(
      closes.value
        .filter((n) => !!n.closingStale?.facts)
        .flatMap((n) => (n.closingStale?.closeApprovals ?? []).map((c) => c.id))
    ),
  ].filter((id) => id && id !== own);
  if (!ids.length) return null;
  const mark = '\u0001';
  const [before, after = ''] = t('batch.closesWayOutLinked', { others: mark }).split(
    mark
  );
  return { before, after, parts: andParts(ids, session.lang) };
});
/** ui r140: the till's notes for its section (the card reads nothing). */
const tillNotes = useTillNotes(() =>
  batch.value ? tillSectionOf(batch.value.summary)?.till : null
);
/** #95 P2: an agent's request, whom it was drafted for (as the owner said). */
const draftedFor = useDraftedFor(
  () => batch.value,
  () => api.credentials(token())
);
const error = ref('');
const loading = ref(false);
/** Task 70b: the decision just sent was already recorded (a replay). */
const replayed = ref(false);
/** Task 70b (S2-3): the way on once decided: Next, or all caught up. */
const next = ref<NextRequest>(null);
let nextAsked = false;
watch(
  () => Boolean(batch.value?.decision),
  (decided) => {
    if (!decided || nextAsked) return;
    nextAsked = true;
    void fetchNextRequest(props.id).then((n) => (next.value = n));
  }
);
const open = ref<Set<number>>(new Set());
const checking = ref(false);

/**
 * Task ga1 (Product/UX ga1 1): back where it was opened from (a document's
 * History, the inbox on its tab and page), else Approvals.
 */
const { back } = useBackLink(() => ({ to: '/approvals', label: t('app.back') }));
/** Task ga1: loading, failed (nothing read yet), or the batch. */
const block = computed(() => recordState(Boolean(batch.value), error.value));

/** Issue 310: one came in while the page was open; read before deciding. */
const answerCame = ref(false);
async function answersCame() {
  const was = takeNotes();
  await load();
  answerCame.value = true;
  await sayNotes(was, 'seen');
  void focusAfter('[data-test=answer-came]');
}
/** Task small75: the notes changed since the page was read, and which. */
const { changed: notesChanged, take: takeNotes, say: sayNotes } =
  useNotesChanged(() => batch.value);
async function notesCame() {
  const was = takeNotes();
  await load();
  await sayNotes(was, 'stopped');
  void focusAfter('[data-test=notes-changed]');
}
async function load() {
  loading.value = true;
  error.value = '';
  try {
    // A new answer (after a decision): ask again for what is open.
    enteredAsked.clear();
    entered.value = new Map();
    batch.value = (await api.getBatch(token(), props.id)).batch;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

const issue = computed(() => (batch.value ? batchBalanceIssue(batch.value) : null));
const warnings = computed(() => (batch.value ? unbalancedDocuments(batch.value) : new Map()));
const blockers = computed(() =>
  batch.value
    ? [
        ...batchApproveBlockers(batch.value),
        ...rulesBlockers(batch.value, session.credential),
        ...withdrawnBlockers(batch.value, isOwnerSignIn(), deciderName()),
      ]
    : []
);
/** Issue 268: above the decision, that its money was sent already. */
const sentAbove = computed(() =>
  moneyAbove(batch.value?.afterWithdrawal, t, true)
);
/** r29: replaced by a newer request; it can no longer be decided. */
const superseded = computed(
  () =>
    Boolean(batch.value?.supersededBy) ||
    batch.value?.effectiveStatus === 'superseded'
);
/**
 * Task os1 (ga1 FU 1): the page's one stop: every reason it can't go ahead,
 * from the same conditions its separate boxes had, in lib/approvalStop's
 * order. Approve is still offered or withheld by `blockers` alone.
 */
/** Issue 215: its documents posting would refuse, when the page says so. */
const cantPostShown = computed(() => {
  const b = batch.value;
  return b && cantPostWarning(b, b.cantPost, 'Batch') ? b.cantPost : undefined;
});
const stopShown = computed(() => {
  const b = batch.value;
  if (!b) return {};
  return {
    integrity: !b.integrity.ok,
    unbalanced: Boolean(issue.value),
    unbalancedDocs: warnings.value.size > 0,
    // Issue 268: withdrawn is said by its own notice.
    lapsed: Boolean(b.lapsed) && !withdrawnAs(b),
    waitsForOwner: !b.lapsed && Boolean(b.waitsForOwner),
    superseded: superseded.value,
    // r29: not on a superseded batch: it was asked again already.
    changed:
      (changed.value.length > 0 || causes.value.length > 0) &&
      !superseded.value &&
      !changedOnlyAsCantPost(changed.value, cantPostShown.value),
    closeStale: closes.value.length > 0 && !superseded.value,
    couponsShort: Boolean(b.couponsShort?.length) && !superseded.value,
    cantPost: Boolean(cantPostWarning(b, b.cantPost, 'Batch')),
    postsToDisabled: Boolean(disabledWarning(b, b.postsToDisabled, true)),
  };
});
/** Issue 359: held back by the approval rules: who asks for approval again. */
const rulesNext = computed(() =>
  batch.value ? batchRulesNext(batch.value) : undefined
);
/** Said at the top. A draft made here says it there with its own button. */
const heldAbove = computed(() =>
  Boolean(
    batch.value?.decision && (batch.value.rulesUnverified || rulesNext.value)
  )
);
/** The decide panel's reasons no stop item says (its own words). */
const blockersOnly = computed(() =>
  blockersLeft(blockers.value, {
    ...stopShown.value,
    // Issue 215: said by "can't post" when that is all they are.
    changed:
      stopShown.value.changed ||
      changedOnlyAsCantPost(changed.value, cantPostShown.value),
  })
);
const stops = computed(() =>
  stopReasons({
    ...stopShown.value,
    // Only where the decide panel is (undecided, not superseded, not a
    // viewer's), as its own list is.
    approveBlocked:
      !batch.value?.decision &&
      !reader.value &&
      !superseded.value &&
      blockersOnly.value.length > 0,
  })
);
/** Task 70b v2 (Product/UX S4 1): the one-tap reasons for this batch. */
const quickReasons = computed(() =>
  quickApproveFor({
    approveOffered: blockers.value.length === 0,
    moneyMoved: (batch.value?.items ?? []).some(
      (i) => i.schemaName === 'Payment'
    ),
  })
);
/**
 * #96 (Product/UX r175 S3 2): how many of the batch's claims have lines
 * without a receipt, said in the summary above the decision (the lines
 * themselves are in the documents below it).
 */
/** Issue 237 (Product/UX S4): the items with open control findings. */
const duplicateItems = computed(() =>
  (batch.value?.items ?? [])
    .filter((i) => shownFindings(i.controlFindings).length)
    .map((i) => i.name)
);
/**
 * Issue 237 round 3 (Product/UX 237 r3 Q1): the items with findings that
 * aren't duplicates, counted quietly; the attention count stays duplicates.
 */
const otherItems = computed(() =>
  itemsWithOtherFindings(batch.value?.items ?? [])
);
/** Where this sign-in may open the findings page (S3-4). */
const mayOpenFindings = computed(
  () => !redirectFor(session.role, isNamedApprover(), 'control-findings')
);
/** Product/UX 237 r2 S4-2: the documents the checks could not read. */
const uncheckedItems = computed(() =>
  (batch.value?.items ?? [])
    .filter((i) => shownUnavailable(i.schemaName, i.controlFindingsUnavailable))
    .map((i) => i.name)
);
/**
 * Every bill and payment of the batch unchecked: the batch line alone. Only
 * the types the shown rules read count (verifier 237 r2 S3-3).
 */
const allUnchecked = computed(() => {
  const read = (batch.value?.items ?? []).filter((i) =>
    isShownType(i.schemaName)
  );
  return read.length > 0 && uncheckedItems.value.length === read.length;
});
/** Scroll to a document's line in the batch. */
function jumpToItem(name: string) {
  document
    .querySelector(`[data-test="review-doc"][data-name="${CSS.escape(name)}"]`)
    ?.scrollIntoView({ block: 'start' });
}
/**
 * Task fa3 (Product/UX fa3): a jump to a draft's depreciation note, which
 * takes focus (its item, when the note isn't there).
 */
function jumpToAssetNote(name: string) {
  const item = document.querySelector<HTMLElement>(
    `[data-test="review-doc"][data-name="${CSS.escape(name)}"]`
  );
  const heading = item?.querySelector<HTMLElement>(
    '[data-test=fa-warnings-heading], [data-test=fa-warnings-unavailable-heading]'
  );
  item?.scrollIntoView({ block: 'start' });
  (heading ?? item)?.focus();
}
/**
 * Task fa3 (issue 246; lead's amendment A, Product/UX fa3 S2): before
 * every Approve press, read the batch's depreciation warnings again (each
 * unposted draft's, and the counts). Changed: nothing is sent, the notes
 * show the new read, one status line says so, focus moves to the summary.
 */
const faStatus = ref('');
const faQuiet = ref(false);
/** Verifier fa3 D: the summary says "booked twice" only when some item can. */
const faTitle = computed(() =>
  (batch.value?.items ?? []).some((i) =>
    (i.fixedAssetWarnings ?? []).some((w) => w.code === 'UNLINKED_DEPRECIATION')
  )
    ? 'fixedAssetWarning.title'
    : 'fixedAssetWarning.titleBasis'
);
const faCanReread = computed(
  () => (batch.value?.summary.bySchema?.JournalEntry ?? 0) > 0
);
/** The line beside the buttons speaks of these. */
const faTitles = () =>
  ['fixedAssetWarning.title', 'fixedAssetWarning.titleBasis'].map((k) => t(k));
async function faReread(): Promise<boolean> {
  const shown = batch.value;
  if (!shown) return true;
  type Fresh = Pick<
    Batch,
    'fixedAssetWarningsIn' | 'fixedAssetWarningsUnavailableIn' | 'items'
  >;
  let gate = false;
  const fresh: Fresh = await api
    .getBatchItems(token(), props.id)
    .then((r) => r.batch)
    .catch((err: unknown) => {
      gate = err instanceof ApiError && err.code === ADDRESS_GATE;
      // Not read: every unposted journal entry couldn't be checked.
      const names = (shown.items ?? [])
        .filter((i) => i.schemaName === 'JournalEntry' && !i.posted && !i.postedElsewhere)
        .map((i) => i.name);
      return {
        fixedAssetWarningsIn: undefined,
        fixedAssetWarningsUnavailableIn: names.length
          ? { documents: names.length, names }
          : undefined,
        items: (shown.items ?? []).map((i) =>
          names.includes(i.name)
            ? {
                ...i,
                fixedAssetWarnings: undefined,
                fixedAssetWarningsCheckedAt: undefined,
                fixedAssetWarningsUnavailable: { code: '' },
              }
            : i
        ),
      };
    });
  // The web address in front answered, not Pacioli: nothing was checked or
  // sent, and the notes stay as they were read; its words say what to do.
  if (gate) {
    faStatus.value = t('app.addressGate');
    return false;
  }
  const kind = changeKind(
    batchWarningIdentity(shown.items, shown),
    batchWarningIdentity(fresh.items, fresh)
  );
  const byName = new Map((fresh.items ?? []).map((i) => [i.name, i]));
  batch.value = {
    ...shown,
    fixedAssetWarningsIn: fresh.fixedAssetWarningsIn,
    fixedAssetWarningsUnavailableIn: fresh.fixedAssetWarningsUnavailableIn,
    items: shown.items?.map((i) => ({
      ...i,
      ...warningsOf(byName.get(i.name) ?? {}),
    })),
  };
  if (!kind) {
    faStatus.value = '';
    return true;
  }
  // Task small75: stopped, so all of the page is read again with its mark.
  const was = takeNotes();
  const whole = await api
    .getBatch(token(), props.id)
    .then((r) => r.batch)
    .catch(() => null);
  if (whole) {
    batch.value = whole;
    await sayNotes(was, 'stopped', faTitles());
  }
  faQuiet.value = true;
  faStatus.value = t(`fixedAssetWarning.changed.${kind}`);
  return false;
}
/** S2: the summary's heading; the status line when the warnings are gone. */
async function faFocus() {
  await nextTick();
  (
    document.querySelector<HTMLElement>(
      '[data-test=batch-fa-heading], [data-test=batch-fa-unavailable-heading]'
    ) ?? document.querySelector<HTMLElement>('[data-test=approve-status]')
  )?.focus();
}
const claimsWithout = computed(
  () =>
    (batch.value?.items ?? []).filter(
      (i) => (i.claimReceipts?.withoutReceipt ?? 0) > 0
    ).length
);
const kinds = computed(() => batchKinds(t, batch.value?.summary));

// #17: an opened invoice's lines as entered, from its live document, only
// while the batch is current and the live hash is the item's (useEntered).
const entered = ref(new Map<number, (EnteredUnit | null)[]>());
const enteredAsked = new Set<number>();
watch([open, batch], async () => {
  const b = batch.value;
  if (!b) return;
  for (const item of b.items ?? []) {
    if (!open.value.has(item.position) || enteredAsked.has(item.position))
      continue;
    enteredAsked.add(item.position);
    const e = await fetchEntered({
      schemaName: item.schemaName,
      name: item.name,
      contentHash: item.contentHash,
      status: b.status,
      effectiveStatus: b.effectiveStatus,
      // The core's verdict for this item (listed in notCurrent if not).
      current: !(b.notCurrent ?? []).some(
        (x) => x.schemaName === item.schemaName && x.name === item.name
      ),
      snapshot: item.snapshot,
    });
    if (e) entered.value = new Map(entered.value).set(item.position, e);
  }
});

function toggle(position: number) {
  const next = new Set(open.value);
  if (next.has(position)) next.delete(position);
  else next.add(position);
  open.value = next;
}
function setAll(show: boolean) {
  open.value = new Set(show ? (batch.value?.items ?? []).map((i) => i.position) : []);
}
/** Task 70b: every document's lines shown (Show every line / Hide). */
const allOpen = computed(
  () =>
    (batch.value?.items?.length ?? 0) > 0 &&
    (batch.value?.items ?? []).every((i) => open.value.has(i.position))
);
/**
 * Task 70b (S4-5): a till session's batch was recorded at the till; no
 * agent asked for it.
 */
const atTill = computed(
  () =>
    Boolean(batch.value && tillSectionOf(batch.value.summary)) ||
    Boolean(batch.value?.requestedBy.startsWith('till:'))
);
/**
 * Task 70b (S3-2): Verification opens by itself when something doesn't
 * match: the batch's integrity, or a signature that fails or can't be
 * checked with today's key.
 */
const mismatch = computed(() => {
  const b = batch.value;
  if (!b) return false;
  const d = b.decision;
  return (
    !b.integrity.ok ||
    (d !== null &&
      (d.signatureValid === false ||
        d.signatureCheck === 'earlierKey' ||
        d.signatureCheck === 'noKey' ||
        d.signatureCheck === 'rulesDropped' ||
        d.signatureCheck === 'browserDropped'))
  );
});
/**
 * A row's line: the snapshot's facts (documentSummary), its total and
 * currency the server's (#70 B documentFacts) when given.
 */
function rowLine(item: {
  position: number;
  total?: string | null;
  currency?: string | null;
  payment?: PaymentMoney;
  supplierCredit?: true;
}) {
  const line = lines.value.get(item.position);
  if (!line) return null;
  return item.total !== undefined && item.total !== null
    ? {
        ...line,
        total: item.total,
        currency: item.currency ?? line.currency,
        // Task ac1 (issue 245): a write-off: the money that moved comes first.
        ...(item.payment ? { payment: item.payment } : {}),
        // Issue 404: a return to a supplier that posts more than it credits.
        ...(item.supplierCredit ? { supplierCredit: true as const } : {}),
      }
    : line;
}

// The agent's step (submit_batch); a batch asked for in the UI (#11) is
// posted from here instead (ownPost).
/**
 * #87 S3 (lead r173): a till session's newer batch says who asked, for
 * whose draft, and why the batch it replaced didn't stand.
 */
const askedAgainText = computed(() => {
  const g = batch.value?.askedAgain;
  if (!g) return '';
  const words = askedAgainWords(g, t, when, (w) => cashierName(w) ?? w);
  // Who can approve it is said in the decide panel, while it is undecided.
  // Issue 199: who counted a cashier's session is said under "Requested by".
  return batch.value?.alsoMadeBy && !batch.value.countedBy
    ? `${words} ${t('own.twoMakers')}`
    : words;
});
/** Issue 182: returns in it that can't post; what's next is on the session. */
const till = computed(() =>
  batch.value ? tillSectionOf(batch.value.summary) : null
);
// Issue 199: a named approver can't list the cashiers; the batch says who.
watch(
  till,
  (s) => s && giveCashierName(batch.value?.draftedBy, s.cashier),
  { immediate: true }
);
const heldReturns = computed(() => till.value?.heldReturns ?? []);
/** Its posting stopped at one of them: posting again only stops there again. */
const heldStopped = computed(() =>
  (batch.value?.submitRefusals ?? []).some((r) =>
    heldReturns.value.some((h) => h.invoice === r.name)
  )
);
/** The next step: here while it waits or wasn't posted, else on the session. */
const heldStep = computed(() => {
  const b = batch.value;
  if (b?.status === 'pending') return 'till.held.inBatchReject';
  return !heldStopped.value &&
    ['approved', 'partly-posted'].includes(b?.effectiveStatus ?? '')
    ? 'till.held.inBatchPost'
    : 'till.held.inBatchSession';
});
const posting = computed(() =>
  batch.value && !batch.value.draftedBy ? postingNotice(batch.value) : null
);
/**
 * #95: a viewer's sign-in reads the request and changes nothing: no
 * decide panel, Post or Ask again (absent, not disabled).
 */
const reader = computed(() => session.role === 'viewer');
const ownPost = computed(() => {
  const b = batch.value;
  // Issue 360: a person's own device only decides.
  return Boolean(
    !reader.value && !session.device && b?.draftedBy && postingNotice(b)
  );
});
const postingOwn = ref(false);
const postError = ref('');

const notice = ref('');
async function postOwn() {
  const b = batch.value;
  if (!b) return;
  postingOwn.value = true;
  postError.value = '';
  try {
    const { result } = await api.postBatch(token(), b.id, session.name);
    await load();
    // Issue 199: the second-approver setting was switched on since this page
    // loaded: the note says why, and what to do.
    if (batch.value?.needsSecondApprover) {
      await nextTick();
      document
        .querySelector<HTMLElement>('[data-test=batch-second-now]')
        ?.focus();
      return;
    }
    if (result.stoppedAt) {
      // #35: e.g. PERIOD_LOCKED. Not "posted": say how far it got and why.
      postError.value = batchStopText(result.posted, result.stoppedAt, t);
      await nextTick();
      document
        .querySelector<HTMLElement>('[data-test=own-post-error]')
        ?.focus();
      return;
    }
    // Issue 383: what a later rejection took back wasn't.
    notice.value = result.notPosted?.length
      ? tn('rejectedBefore.postedRest', result.notPosted.length, {
          name: b.id,
        })
      : t('own.postedHere', { name: b.id });
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=notice]')?.focus();
  } catch (err) {
    postError.value =
      ownRefusal(err)
        ? refusalText(err, 'own.failed', t)
        : handleError(err);
    // Issue 359: read again, it offers no Post any more.
    if (err instanceof ApiError && rulesRefusal(err, '')) await load();
  } finally {
    postingOwn.value = false;
  }
}
const companyCurrency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
/** Issue 231: a journal entry item's related records, from what was stored. */
const itemRelated = (item: { schemaName: string; name: string; snapshot?: unknown }) =>
  batchRelatedRows(
    settlesOf(batch.value?.summary, item),
    item.snapshot as Record<string, unknown> | null | undefined,
    journalParty(item.snapshot as Record<string, unknown> | null | undefined),
    companyCurrency.value
  );
const lines = computed(
  () =>
    new Map(
      (batch.value?.items ?? []).map((i) => [
        i.position,
        documentSummary(i.snapshot, companyCurrency.value, session.lang),
      ])
    )
);

/**
 * A journal entry with no remark shows, beside its party or first account
 * (never in their place: see lineParts), the agent's reason from the call
 * that created it, marked as the agent's words (it is not hashed).
 * Fetched once per document for this page, a few at a time, after the batch
 * is shown; never by the posting poll. A failure or no reason leaves the
 * snapshot's own line (party, else first account).
 */
const reasons = ref<Map<string, string>>(new Map());
const asked = new Set<string>();
const REASON_REQUESTS = 4;
async function loadReasons() {
  const b = batch.value;
  // #95: the agent's actions are no view of a viewer's (VIEWER_VIEWS): the
  // snapshot's own line.
  if (!b || reader.value) return;
  const wanted = (b.items ?? []).filter(
    (i) =>
      i.schemaName === 'JournalEntry' &&
      lines.value.get(i.position)?.needsReason &&
      !asked.has(i.name)
  );
  for (const i of wanted) asked.add(i.name);
  const queue = [...wanted];
  const worker = async () => {
    for (let i = queue.shift(); i; i = queue.shift()) {
      const name = i.name;
      try {
        const reason = await fetchCreatingReason(
          (params) =>
            api.view<AgentActionsView>(token(), 'agent-actions', params),
          'JournalEntry',
          name
        );
        if (reason) reasons.value = new Map(reasons.value).set(name, reason);
      } catch {
        // Keep the snapshot's own line.
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(REASON_REQUESTS, queue.length) }, worker)
  );
}

/** After deciding, keyboard focus goes to the status line that says so. */
async function focusStatus() {
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=decision-status]')?.focus();
}

/** Issue 268: what it is now, with the form left standing. */
async function rereadNow() {
  batch.value = (await api.getBatch(token(), props.id)).batch;
}
async function withdrawn() {
  await load();
  await focusAfter('[data-test=withdrawn]');
  watchPosting();
}
async function decided(wasReplayed: boolean) {
  faStatus.value = '';
  await load();
  replayed.value = wasReplayed;
  void focusStatus();
  watchPosting();
}

/**
 * Approved but not all posted: the agent posts it (submit_batch). Re-read
 * the batch's state (not its snapshots) every few seconds, so "Posted n of
 * N" advances on its own, for up to ten minutes; "Check again" any time.
 */
const POLL_MS = 5000;
const POLL_FOR_MS = 10 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | null = null;
let pollUntil = 0;
async function checkPosting() {
  if (!batch.value || checking.value) return;
  checking.value = true;
  try {
    const fresh = (await api.getBatchItems(token(), props.id)).batch;
    const now = new Map((fresh.items ?? []).map((i) => [i.position, i]));
    batch.value = {
      ...batch.value,
      status: fresh.status,
      effectiveStatus: fresh.effectiveStatus,
      posted: fresh.posted,
      postedElsewhere: fresh.postedElsewhere,
      decision: fresh.decision,
      lapsed: fresh.lapsed,
      withdraw: fresh.withdraw,
      withdrawStates: fresh.withdrawStates,
      withdrawn: fresh.withdrawn,
      leftOut: fresh.leftOut,
      submitRefusals: fresh.submitRefusals,
      // v0.4.100: gone once a later try has posted it.
      stillRefused: fresh.stillRefused,
      // r45: an account enabled again (or disabled) since the page opened.
      postsToDisabled: fresh.postsToDisabled,
      cantPost: fresh.cantPost,
      items: batch.value.items?.map((i) => ({
        ...i,
        posted: now.get(i.position)?.posted ?? i.posted,
        postedElsewhere:
          now.get(i.position)?.postedElsewhere ?? i.postedElsewhere,
      })),
    };
  } catch (err) {
    error.value = handleError(err);
    stopPolling();
  } finally {
    checking.value = false;
  }
  if (!posting.value) stopPolling();
}
function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}
function watchPosting() {
  stopPolling();
  if (!posting.value) return;
  pollUntil = Date.now() + POLL_FOR_MS;
  timer = setInterval(() => {
    if (Date.now() > pollUntil) return stopPolling();
    if (!document.hidden) {
      void checkPosting();
      // Posting can follow a rebuild: an old bundle must not go on reporting.
      void checkBuild();
    }
  }, POLL_MS);
}

onMounted(async () => {
  await load();
  void loadReasons();
  watchPosting();
});
/** Opened in a tab before: decided, lapsed or replaced since. */
const nowIs = ref('');
useLookAgain(
  () => batch.value,
  () =>
    Boolean(batch.value) &&
    !superseded.value &&
    (!batch.value?.decision || Boolean(posting.value)),
  async () => {
    try {
      const fresh = (await api.getBatch(token(), props.id)).batch;
      if (JSON.stringify(fresh) === JSON.stringify(batch.value)) return;
      return () => {
        enteredAsked.clear();
        entered.value = new Map();
        nowIs.value = changedWords(batch.value, fresh);
        const was = takeNotes();
        batch.value = fresh;
        watchPosting();
        void sayNotes(was, 'seen');
      };
    } catch (err) {
      // What was read stays; the next return asks again.
      handleError(err);
    }
  }
);
onUnmounted(stopPolling);
/** v0.4.100: approved, and refused at the last try to post it. */
const refusedLast = computed(() =>
  batch.value ? refusedNow(batch.value, true) : []
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);

/** Issue 378: the documents whose exchange rate to check first. */
/** Issue 460: above the decision, the bills whose goods may be in already. */
const billsCameIn = computed(() =>
  cameInAbove(batch.value?.vatsInCost, true, t)
);
/** Issue 319: what to do before a return is approved, above the decision. */
const stillSpread = computed(() =>
  stillSpreadAbove(batch.value?.returnedMonths, '', t)
);
const ratesAbove = computed(() => rateAbove(batch.value?.items ?? [], t));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4">
    <p class="sr-only" role="status" data-test="looked-again">{{ nowIs }}</p>
    <!-- Task ga1 (G3 area 1, issue 131): the Document template. The title
         is the batch's id from the address, so it shows while loading. -->
    <PageHeader :title="t('batch.title', { id: batch?.id ?? id })" :back="back">
      <template v-if="batch" #status>
        <StatusBadge
          :status="batch.status"
          :effective-status="
            batch.needsSecondApprover ? 'unverifiable' : batch.effectiveStatus
          "
          :out-of-date="batchOutOfDate(batch)"
          :cant-post="batchCantPost(batch)"
          :wont-post="batchWontPost(batch)"
          :withdrawn="withdrawnAs(batch)"
        />
      </template>
    </PageHeader>
    <!-- A read again after a decision that failed: the batch stays. -->
    <Alert v-if="error && batch" tone="error">{{ errorWords(error) }}</Alert>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(error)"
      @retry="load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <!-- Product/UX ga1 as-built S3-2: the blockers and the review 16 px
           apart, as when they were main's own. -->
      <div v-if="batch" class="space-y-4">
        <!-- Issue 359 (Product/UX): on a phone the rules' card is far below. -->
        <RulesOnRequest
          v-if="heldAbove"
          :view="batch"
          :next="rulesNext"
          decided
          top
        />
        <!-- Issue 268: a person withdrew it, or it was asked for after that. -->
        <WithdrawnNotice
          v-if="batch.withdrawn"
          :withdrawn="batch.withdrawn"
          :action="batch.action"
          :till="!!tillSectionOf(batch.summary)"
          :states="batch.withdrawStates"
          batch
        />
        <MoneyLater
          v-if="batch.moneyLater"
          :id="props.id"
          :asked="batch.moneyLater"
          :currency="companyCurrency"
          :reread="rereadNow"
        />
        <AfterWithdrawal
          v-if="batch.afterWithdrawal || batch.withdrawnNearby"
          :after="batch.afterWithdrawal"
          :nearby="batch.withdrawnNearby"
          :requested-at="batch.requestedAt"
          batch
        />
        <!-- Issue 383: what a later rejection took back. -->
        <TakenBackNotice
          v-if="batch.leftOut && !withdrawnAs(batch)"
          :batch="batch"
          @jump="jumpToItem"
        />
        <!-- v0.4.100: what is posted, and what Pacioli refused to post. -->
        <RefusedLast
          v-if="refusedLast.length"
          :refusals="refusedLast"
          :by-agent="!batch.draftedBy"
          :batch="{
            posted: batch.posted + (batch.postedElsewhere ?? 0),
            documents: batch.documents,
          }"
        />
        <!-- Task os1 (ga1 FU 1): one stop, every reason, most serious
           first (lib/approvalStop); each reason's words as its own box had
           them. -->
        <ApprovalStop :reasons="stops" batch>
          <template #reason="{ id: r }">
            <div v-if="r === 'integrity'" data-test="integrity-bad">
              <strong>{{
                t('batch.integrityBad', {
                  problem: batch.integrity.problem ?? '',
                })
              }}</strong>
            </div>
            <div v-else-if="r === 'unbalanced' && issue" data-test="unbalanced">
              <p class="font-semibold">
                {{
                  t('batch.unbalanced', {
                    debit: amt(issue.debit),
                    credit: amt(issue.credit),
                    difference: amt(issue.difference),
                  })
                }}
              </p>
              <p v-if="batch.summary.partial.length">
                {{
                  t('batch.unbalancedPartial', {
                    count: batch.summary.partial.length,
                  })
                }}
              </p>
            </div>
            <div v-else-if="r === 'unbalancedDocs'" data-test="unbalanced-docs">
              <p class="font-semibold">
                {{ t('batch.unbalancedDocs', { count: warnings.size }) }}
              </p>
              <ul class="list-disc pl-5">
                <li
                  v-for="w in warnings.values()"
                  :key="`${w.schemaName} ${w.name}`"
                >
                  {{ typeName(w.schemaName) }} {{ w.name
                  }}<template v-if="w.debit || w.credit"
                    >:
                    {{
                      t('doc.unbalanced', {
                        debit: amt(w.debit),
                        credit: amt(w.credit),
                      })
                    }}</template
                  >
                  <span v-if="w.cause" class="block text-sm">{{
                    w.cause
                  }}</span>
                </li>
              </ul>
            </div>
            <LapsedNote
              v-else-if="r === 'lapsed'"
              :lapsed="batch.lapsed"
              :refusals="batch.submitRefusals ?? []"
              :again="batchAgainVia(batch)"
              :till-session="tillSectionOf(batch.summary)?.session ?? null"
              batch
            />
            <!-- Issue 414 (339177b3's S3-3): whom it waits for, and how. -->
            <p
              v-else-if="r === 'waitsForOwner' && batch.waitsForOwner"
              data-test="waits-for-owner"
              :data-why="batch.waitsForOwner.why"
            >
              {{
                t(
                  `approval.waitsForOwner.${waitsWordsKey(
                    batch.waitsForOwner
                  )}`,
                  {
                    approver:
                      batch.waitsForOwner.approver ?? t('approval.anApprover'),
                  }
                )
              }}
            </p>
            <!-- r29: a superseded batch offers nothing: its replacement is decided. -->
            <div v-else-if="r === 'superseded'" data-test="superseded">
              {{ t('batch.superseded') }}
              <template v-if="batch.supersededBy"
                >{{ ' '
                }}<router-link
                  class="link id"
                  :to="{ name: 'detail', params: { id: batch.supersededBy } }"
                  >{{ batch.supersededBy }}</router-link
                ></template
              >
            </div>
            <div v-else-if="r === 'changed'" data-test="not-current">
              <StaleCauseNote
                v-if="causes.length"
                :items="causes"
                :approved="
                  batch.status === 'approved' &&
                  !changedOtherwise.length &&
                  !batch.draftedBy &&
                  !tillSectionOf(batch.summary)
                "
              />
              <p v-if="changedOtherwise.length" class="font-semibold">
                {{
                  t(
                    noProof.length
                      ? 'tillPrices.notCurrent'
                      : 'batch.notCurrent',
                    {
                      count: changedOtherwise.length,
                    }
                  )
                }}
              </p>
              <ul v-if="changedOtherwise.length" class="list-disc pl-5">
                <li
                  v-for="n in changedOtherwise.slice(0, 20)"
                  :key="`${n.schemaName} ${n.name}`"
                >
                  {{ typeName(n.schemaName) }} {{ n.name }}:
                  {{ itemStateText(n.status, t)
                  }}<template v-if="n.pricingDrift?.length">
                    ({{
                      driftWords(n.pricingDriftFacts, n.pricingDrift, t)
                    }})</template
                  ><template v-if="n.distributionStale">
                    <span
                      :lang="
                        distClause(n.distributionStale).en ? 'en' : undefined
                      "
                      data-test="not-current-distribution"
                      >{{ ' ' }}({{
                        distClause(n.distributionStale).text
                      }})</span
                    ></template
                  >
                </li>
              </ul>
              <!-- Issue 325: why a till's sale isn't taken as paid. -->
              <p
                v-for="line in noProof"
                :key="line"
                class="break-words"
                data-test="no-proof"
              >
                {{ line }}
              </p>
            </div>
            <!-- Issue 327: too few uses of a coupon left, and the way out. -->
            <div v-else-if="r === 'couponsShort'" data-test="coupons-short">
              <p v-for="c in batch.couponsShort" :key="c.code">
                {{ couponShortWords(c, { t, tn }) }}
              </p>
            </div>
            <!-- ui r166 (core r125b; Product/UX r125 S2, words-r166 Q2): a
               year-end close out of date is not "changed since the request":
               its state, the server's clause under it (English), and the way
               out (reject; the agent drafts the close again). -->
            <div v-else-if="r === 'closeStale'" data-test="closes-stale">
              <p class="font-semibold">
                {{ t('batch.closesStale', { count: closes.length }) }}
              </p>
              <ul class="list-disc pl-5">
                <li
                  v-for="n in closes"
                  :key="`${n.schemaName} ${n.name}`"
                  data-test="close-stale-item"
                >
                  {{ typeName(n.schemaName) }} {{ n.name }}:
                  {{ itemStateText(n.status, t) }}
                  <div class="text-sm">
                    <!-- Task lp1: a household has no year start: said in
                       the page's language, as the single approval does. -->
                    <span
                      v-if="isHouseholdYearStart(n.closingStale)"
                      data-test="closing-reason"
                      >{{ t('signedPosting.householdYearStartTitle') }}</span
                    >
                    <ClosingReason v-else :stale="n.closingStale!" />
                  </div>
                </li>
              </ul>
              <p v-if="closesWayOut" data-test="closes-stale-way-out">
                {{ closesWayOut.before
                }}<template v-for="(p, i) in closesWayOut.parts" :key="i"
                  ><RouterLink
                    v-if="p.item"
                    :to="{ name: 'detail', params: { id: p.item } }"
                    class="underline"
                    data-test="close-unit-link"
                    >{{ p.item }}</RouterLink
                  ><template v-else>{{ p.text }}</template></template
                >{{ closesWayOut.after }}
              </p>
              <p v-else data-test="closes-stale-way-out">
                {{
                  closesStaleWayOutKeys(
                    closes.map((n) => n.closingStale),
                    batch.documents
                  )
                    .map((key) => t(key))
                    .join(' ')
                }}
              </p>
            </div>
            <!-- Issue 215: which can't post now, and why. -->
            <CantPostNow
              v-else-if="r === 'cantPost'"
              :record="batch"
              :items="batch.cantPost"
              :before="postsBefore(batch)"
              :till="Boolean(till)"
              batch
            />
            <!-- r45: what posts to a disabled account; Post stays: enabling
               it lets it post. -->
            <PostsToDisabled
              v-else-if="r === 'postsToDisabled'"
              :record="batch"
              :items="batch.postsToDisabled"
              batch
            />
            <div v-else-if="r === 'approveBlocked'" data-test="stop-blockers">
              <p class="font-semibold">{{ t('decide.blocked') }}</p>
              <ul class="list-disc pl-5">
                <li v-for="b in blockersOnly" :key="b">{{ t(b) }}</li>
              </ul>
            </div>
          </template>
        </ApprovalStop>
        <Alert
          v-if="heldReturns.length"
          tone="warn"
          data-test="batch-held-return"
        >
          <p v-for="h in heldReturns" :key="h.invoice">
            {{
              t(
                h.positive
                  ? 'till.held.inBatchPositive'
                  : h.overSale
                  ? 'till.held.inBatchOver'
                  : 'till.held.inBatch',
                { invoice: h.invoice, sale: h.returnAgainst }
              )
            }}
          </p>
          <p class="font-bold mt-1" data-test="batch-held-step">
            {{ t(heldStep, { invoice: heldReturns[0].invoice }) }}
          </p>
          <Button
            class="mt-2"
            :variant="
              heldStep === 'till.held.inBatchSession' ? 'primary' : 'outline'
            "
            size="sm"
            :to="{ name: 'till-session', params: { name: till!.session } }"
            data-test="batch-held-session"
            >{{ t('till.held.openSession', { session: till!.session }) }}</Button
          >
        </Alert>
        <Alert
          v-if="batch.needsSecondApprover"
          tone="warn"
          tabindex="-1"
          data-test="batch-second-now"
        >
          <p>
            {{
              t('batch.secondNow', { name: batch.decision?.approverId ?? '' })
            }}
          </p>
          <p class="font-bold mt-1" data-test="batch-second-now-step">
            {{
              t(
                heldReturns.length
                  ? 'batch.secondNowHeld'
                  : 'batch.secondNowStep'
              )
            }}
          </p>
          <p
            v-if="!heldReturns.length"
            class="mt-1"
            data-test="batch-second-now-alone"
          >
            {{ t('batch.secondNowAlone', { rest: t('batch.secondNowOff') }) }}
          </p>
          <Button
            v-if="till && !heldReturns.length"
            class="mt-2"
            size="sm"
            :to="{ name: 'till-session', params: { name: till.session } }"
            data-test="batch-second-now-session"
            >{{ t('till.held.openSession', { session: till.session }) }}</Button
          >
        </Alert>
        <Alert v-if="askedAgainText" tone="info" data-test="asked-again-by">{{
          askedAgainText
        }}</Alert>

        <Alert v-if="notice" tone="ok" tabindex="-1" data-test="notice">{{
          notice
        }}</Alert>
        <Alert v-if="ownPost" tone="info" data-test="own-post">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ t('own.readyToPost') }}</span>
            <Button
              size="sm"
              :variant="heldStopped ? 'outline' : 'primary'"
              :loading="postingOwn"
              data-test="own-post-send"
              @click="postOwn"
            >
              {{ t('own.postNow') }}
            </Button>
          </div>
        </Alert>
        <Alert
          v-if="postError"
          tone="error"
          tabindex="-1"
          data-test="own-post-error"
          >{{ postError }}</Alert
        >

        <!-- Task 70b (#70): summary, documents, what posts, Verification;
           the decision beside them (ReviewLayout). -->
        <ReviewLayout fit="content">
          <Card class="p-4 sm:p-6 space-y-2" data-test="review-summary">
            <p class="font-medium" data-test="batch-action">
              {{
                t(
                  batch.leftOut
                    ? 'rejectedBefore.covered'
                    : atTill
                    ? 'batch.actionTill'
                    : 'batch.action'
                )
              }}
            </p>
            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
              <div class="flex gap-2">
                <dt class="text-text-muted">{{ t('batch.documents') }}:</dt>
                <dd>
                  {{ tn('count.document', batch.documents) }} ({{ kinds }}) ·
                  {{
                    t('batch.posted', {
                      posted: allPosted(batch),
                      documents: batch.documents,
                    })
                  }}
                  <span
                    v-if="batch.postedElsewhere"
                    class="block text-text-muted"
                    data-test="batch-posted-elsewhere"
                    >{{
                      t('batch.postedElsewhere', {
                        count: batch.postedElsewhere,
                      })
                    }}</span
                  >
                  <span
                    v-if="claimsWithout"
                    class="block text-status-warn-fg"
                    data-test="batch-claims-without-receipt"
                    >{{ tn('claimReceipts.batch', claimsWithout) }}</span
                  >
                  <!-- Issue 237 (Product/UX S3-2): above the decision too. -->
                  <span
                    v-if="duplicateItems.length"
                    class="block text-status-warn-fg"
                    data-test="batch-control-findings-summary"
                    >{{
                      tn('controlFindings.batchSummary', duplicateItems.length)
                    }}</span
                  >
                  <!-- Issue 237 round 3: other findings, a quiet count. -->
                  <span
                    v-if="otherItems"
                    class="block text-text-muted"
                    data-test="batch-control-findings-other"
                    >{{
                      t('controlFindings.otherSummary', { count: otherItems })
                    }}</span
                  >
                </dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted">{{ t('batch.dates') }}:</dt>
                <dd>
                  {{
                    dateRange(
                      batch.summary.dateRange.from,
                      batch.summary.dateRange.to
                    )
                  }}
                </dd>
              </div>
            </dl>
            <p class="text-text-muted">
              {{
                // Issue 199: an approver counted or asked for a cashier's
                // session: the line below says who; only the time here.
                isCashierWho(batch.draftedBy) && batch.alsoMadeBy
                  ? t('batch.requestedAt', { at: when(batch.requestedAt) })
                  : t('batch.requested', {
                      who: requesterText(batch.requestedBy),
                      at: when(batch.requestedAt),
                    })
              }}
            </p>
            <p
              v-if="batch.draftedBy"
              class="font-medium"
              data-test="drafted-by"
            >
              {{
                draftedByText(
                  batch.draftedBy,
                  atTill,
                  batch.alsoMadeBy,
                  batch.countedBy
                )
              }}
            </p>
            <p
              v-if="draftedFor"
              class="text-text-muted"
              :data-for="batch.draftedFor ?? ''"
              data-test="drafted-for"
            >
              {{ t(draftedFor.key, draftedFor.params) }}
            </p>
            <p class="break-words">
              <span class="text-text-muted"
                >{{
                  t(batch.draftedBy ? 'own.reasonLabel' : 'batch.reason')
                }}:</span
              >
              {{ batch.requestReason }}
            </p>
            <!-- Issue 398: the cashier's sign-in it was opened with. -->
            <OpenedWithNotice
              v-if="batch.openedWith"
              :opened-with="batch.openedWith"
            />
          </Card>
          <!-- Issue 325: a till's sales at the prices their customers paid. -->
          <TillPricesNotice
            v-if="batch.changedWhileOpen"
            :open="batch.changedWhileOpen"
            :decided="!!batch.decision"
            :posted="batch.effectiveStatus === 'posted'"
          />
          <TillPricesNotice
            v-if="batch.pricesPaid"
            :paid="batch.pricesPaid"
            :decided="!!batch.decision"
            :posted="batch.effectiveStatus === 'posted'"
          />
          <!-- Issue 326: as the single approval's, one row per bill. -->
          <BeforeItsBillNotice
            v-if="batch.beforeItsBill"
            :bills="batch.beforeItsBill"
          />
          <!-- Issue 258: as the single approval's. -->
          <VatCutNotice
            v-for="c in batch.vatCuts"
            :key="`${c.schemaName}/${c.name}`"
            :cut="c"
            :name="c.name"
          />
          <!-- As the single approval's. -->
          <ItemTaxNowNotice
            v-if="
              batch.itemTaxesNow?.length &&
              batch.decision?.decision !== 'reject'
            "
            :notes="batch.itemTaxesNow"
          />
          <!-- Issue 462: as the single approval's. -->
          <FuelNotice
            v-if="batch.vatsNotDeclared?.length"
            :notes="batch.vatsNotDeclared"
          />
          <!-- Issue 264: as the single approval's. -->
          <VatCutNotice
            v-for="c in batch.vatCutsLeft"
            :key="`left/${c.schemaName}/${c.name}`"
            :left="c"
            context="batch"
            :name="c.name"
          />
          <!-- Issue 287: bills whose VAT is part of the cost. -->
          <KeptVatNotice
            v-if="batch.keptVats?.length"
            :notes="batch.keptVats"
          />
          <!-- Issue 422: free goods that a bill leaves out. -->
          <FreeGoodsNotice
            v-if="batch.freeGoodsOf?.length"
            :notes="batch.freeGoodsOf"
          />
          <!-- Issue 460: at another price than their goods receipts. -->
          <OtherPriceNotice
            v-if="batch.otherPrices?.length"
            :notes="batch.otherPrices"
          />
          <!-- Issue 474: a bill of the same order has these goods. -->
          <OtherPriceNotice
            v-if="batch.orderVats?.length"
            :order-vats="batch.orderVats"
          />
          <!-- Issue 298: VAT on a foreign contractor's bill. -->
          <ContractorVatNotice
            v-if="batch.contractorVats?.length"
            :notes="batch.contractorVats"
          />
          <!-- Issue 407: a customer's sales tax exemption is another now. -->
          <ExemptionMovedNotice
            v-if="batch.exemptionsMoved?.length"
            :notes="batch.exemptionsMoved"
          />
          <!-- Issue 407: sales without their items' usual tax. -->
          <TaxLeftOutNotice
            v-if="batch.taxesLeftOut?.length"
            :notes="batch.taxesLeftOut"
            :decided="!!batch.decision"
          />
          <!-- Issue 407: exempt sales with lines that have sales tax. -->
          <TaxLeftOutNotice
            v-if="!batch.decision && batch.exemptsTaxed?.length"
            :notes="batch.exemptsTaxed"
            taxed
          />
          <!-- Task small75: with its invoice's date, as nobody gave one. -->
          <DatedAsInvoiceNote
            v-if="!batch.decision && batch.datedAsInvoices"
            :notes="batch.datedAsInvoices"
          />
          <!-- Issue 405: its goods may be invoiced or shipped already. -->
          <MaybeTwiceNotice
            v-if="batch.maybeTwices?.length"
            :notes="batch.maybeTwices"
          />
          <!-- Issue 472: units that a credit or debit note took off. -->
          <CreditedUnitsNotice
            v-if="batch.creditedBeforeSents?.length"
            :notes="batch.creditedBeforeSents"
          />
          <!-- Goods of their shipments that aren't on the invoices. -->
          <LeavesOutNotice
            v-if="batch.leavesOuts?.length"
            :notes="batch.leavesOuts"
          />
          <!-- More of them than the whole order has left to invoice. -->
          <MoreThanLeftNotice
            v-if="batch.moreThanLefts?.length"
            :notes="batch.moreThanLefts"
          />
          <!-- Issue 258: a recurring sale's period billed by hand too. -->
          <BilledTwiceNotice
            v-if="batch.billedTwices?.length"
            :notes="batch.billedTwices"
          />
          <!-- Issue 343: units a debit note took off, billed again. -->
          <BilledAgainNotice
            v-if="batch.billedAgains?.length"
            :notes="batch.billedAgains"
          />
          <!-- Issue 364: goods that go back, or went back before a bill. -->
          <GoodsBackNotice
            v-if="batch.goodsBacks?.length"
            :notes="batch.goodsBacks"
          />
          <!-- Issue 382: a foreign contractor's tax on goods. -->
          <FctGoodsNotice
            v-if="batch.fctGoods?.length"
            :notes="batch.fctGoods"
            :currency="companyCurrency"
          />
          <!-- Issue 384: as the single approval's. -->
          <ReturnNotice
            v-if="batch.returnNotes?.length"
            :notes="batch.returnNotes"
          />
          <!-- Issue 319: bills first, then the months of entries. -->
          <PaidInAdvanceNotice
            v-if="batch.billsWithPrepaidLines"
            :lines="batch.billsWithPrepaidLines"
          />
          <PaidInAdvanceNotice
            v-if="batch.invoicesWithDeferredLines"
            :income="batch.invoicesWithDeferredLines"
          />
          <PaidInAdvanceNotice
            v-if="batch.allocationMonths"
            :months="batch.allocationMonths"
          />
          <PaidInAdvanceNotice
            v-if="batch.returnedMonths"
            :returned="batch.returnedMonths"
          />
          <VatInCostNotice
            v-if="batch.vatsInCost?.length"
            :notes="batch.vatsInCost"
            :status="batch.status"
            :currency="companyCurrency"
            context="batch"
          />
          <!-- Issue 287: one for all its documents. -->
          <VatNotDeductedNotice
            v-if="batch.vatsNotDeducted?.length"
            :notes="batch.vatsNotDeducted"
            :status="batch.status"
            :currency="companyCurrency"
            context="batch"
          />
          <!-- Issue 321: one for all its sales. -->
          <VatOnDirectSaleNotice
            v-if="batch.vatsOnDirectSales?.length"
            :notes="batch.vatsOnDirectSales"
            :status="batch.status"
            :currency="companyCurrency"
            context="batch"
          />
          <!-- Task vn12 (issue 116): as the single approval's. -->
          <OpeningBesideNotice
            v-for="o in batch.openingsBeside"
            :key="o.name"
            :beside="o"
            :name="o.name"
            :currency="companyCurrency"
            :reader="reader"
          />
          <!-- Issue 265: as the single approval's. -->
          <DistributionSplitNotice
            v-for="s in (batch.distributionSplits ?? []).filter(
              (x) => !x.outOfDate
            )"
            :key="s.name"
            context="batch"
            :name="s.name"
            :year="s.fiscalYear"
            :not-separable="s.notSeparable"
            :approved="batch.status === 'approved'"
            :reader="reader"
          />
          <!-- Issue 265: its sales with a member and no written agreement. -->
          <MemberAgreementNotice
            v-for="m in batch.memberAgreementsMissing ?? []"
            :key="`agreement ${m.name}`"
            :name="m.name"
            :party="m.party"
            :date="m.date"
            :original="m.original"
            :income="m.income"
            :nothing-in="m.nothingIn"
            :agreement="null"
          />
          <!-- Issue 237: how many items may be duplicates; each is marked. -->
          <Notice
            v-if="duplicateItems.length"
            level="attention"
            data-test="batch-control-findings"
          >
            {{
              t('controlFindings.batch', {
                count: duplicateItems.length,
              })
            }}
            <!-- Product/UX 237 S4: each one, a jump to its item. -->
            <template v-for="(name, i) in duplicateItems" :key="name"
              >{{ i ? ', ' : ' '
              }}<button
                type="button"
                class="link id wrap-anywhere"
                data-test="batch-control-findings-jump"
                @click="jumpToItem(name)"
              >
                {{ name }}
              </button></template
            >
          </Notice>
          <!-- 237 r1 S4-2: the checks could not run. Every checked document:
             this line only (Product/UX r2 Q2); some: named, each a jump to
             its item, and its own line stays (S4-2). -->
          <Notice
            v-if="uncheckedItems.length"
            level="note"
            data-test="batch-control-findings-unavailable"
          >
            <template v-if="allUnchecked">{{
              t('controlFindings.unavailableBatchAll')
            }}</template>
            <template v-else
              >{{ t('controlFindings.unavailableBatchSome') }}
              <template v-for="(name, i) in uncheckedItems" :key="name"
                >{{ i ? ', ' : ''
                }}<button
                  type="button"
                  class="link id wrap-anywhere"
                  data-test="batch-control-findings-unchecked-jump"
                  @click="jumpToItem(name)"
                >
                  {{ name }}
                </button></template
              ></template
            >
          </Notice>
          <!-- Task fa3 (issue 246; Product/UX fa3): the drafts whose
             depreciation may be booked twice, each a jump to its note;
             those not checked apart, never counted as free. -->
          <Notice
            v-if="batch.fixedAssetWarningsIn?.documents"
            level="attention"
            v-bind="
              faQuiet
                ? { role: 'group', 'aria-labelledby': 'batch-fa-heading' }
                : {}
            "
            data-test="batch-fa-warnings"
          >
            <template #title
              ><span
                id="batch-fa-heading"
                tabindex="-1"
                data-test="batch-fa-heading"
                >{{ t(faTitle) }}</span
              ></template
            >
            {{
              t('fixedAssetWarning.batchIn', {
                count: batch.fixedAssetWarningsIn.documents,
              })
            }}
            <template
              v-for="(name, i) in batch.fixedAssetWarningsIn.names"
              :key="name"
              >{{ i ? ', ' : ' '
              }}<button
                type="button"
                class="link id wrap-anywhere"
                data-test="batch-fa-jump"
                @click="jumpToAssetNote(name)"
              >
                {{ name }}
              </button></template
            >
          </Notice>
          <Notice
            v-if="batch.fixedAssetWarningsUnavailableIn?.documents"
            level="attention"
            v-bind="
              faQuiet
                ? {
                    role: 'group',
                    'aria-labelledby': 'batch-fa-unavailable-heading',
                  }
                : {}
            "
            data-test="batch-fa-unavailable"
          >
            <template #title
              ><span
                id="batch-fa-unavailable-heading"
                tabindex="-1"
                data-test="batch-fa-unavailable-heading"
                >{{ t('fixedAssetWarning.unavailableTitle') }}</span
              ></template
            >
            {{
              t('fixedAssetWarning.batchUnavailable', {
                count: batch.fixedAssetWarningsUnavailableIn.documents,
              })
            }}
            <template
              v-for="(name, i) in batch.fixedAssetWarningsUnavailableIn.names"
              :key="name"
              >{{ i ? ', ' : ' '
              }}<button
                type="button"
                class="link id wrap-anywhere"
                data-test="batch-fa-unavailable-jump"
                @click="jumpToAssetNote(name)"
              >
                {{ name }}
              </button></template
            >
          </Notice>

          <!-- #21: a till session's batch: its till section, as stored. -->
          <TillSectionCard
            v-if="tillSectionOf(batch.summary)"
            :section="tillSectionOf(batch.summary)!"
            source="stored"
            opening
            :denominations="tillNotes"
          />

          <!-- Issue 383: which of them were rejected before, and why. -->
          <RejectedInBatch
            v-if="batch.rejectedBefore"
            :rejected="batch.rejectedBefore"
            @jump="jumpToItem"
          />

          <Card class="p-4 sm:p-6 space-y-2" data-test="review-documents">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-semibold text-lg">{{ t('review.documents') }}</h2>
              <Button
                variant="outline"
                size="sm"
                :aria-expanded="allOpen"
                data-test="show-every-line"
                @click="setAll(!allOpen)"
              >
                {{
                  t(allOpen ? 'review.hideEveryLine' : 'review.showEveryLine')
                }}
              </Button>
            </div>
            <ol class="divide-y divide-border-subtle" data-test="items">
              <li
                v-for="item in batch.items ?? []"
                :key="item.position"
                class="py-2"
                :data-name="item.name"
                data-test="review-doc"
              >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span class="num w-8 text-text-muted">{{
                    item.position
                  }}</span>
                  <span class="font-medium"
                    >{{ typeName(item.schemaName, contentOf(item.snapshot)) }}
                    <router-link
                      class="link id whitespace-nowrap"
                      :to="{
                        name: 'document',
                        params: {
                          schemaName: item.schemaName,
                          name: item.name,
                        },
                      }"
                      data-test="doc-number"
                      >{{ item.name }}</router-link
                    ></span
                  >
                  <DocumentLine
                    v-if="rowLine(item)"
                    :line="rowLine(item)!"
                    :reason="reasons.get(item.name) ?? null"
                    :full="open.has(item.position)"
                  />
                  <Badge
                    v-if="itemWarning(warnings, item)"
                    variant="danger"
                    data-test="item-unbalanced"
                    >⚠ {{ t('doc.unbalancedShort') }}</Badge
                  >
                  <!-- Issue 383: a rejection leaves it out. -->
                  <Badge
                    v-if="item.wontPost"
                    variant="warning"
                    data-test="item-wont-post"
                    >{{ t('rejectedBefore.wontPost') }}</Badge
                  >
                  <span
                    v-if="item.posted"
                    class="text-xs text-status-success-fg"
                    data-test="item-posted"
                    >{{ t('batch.col.posted') }}
                    {{ when(item.posted.at) }}</span
                  >
                  <!-- Issue 407: asked for again by itself. -->
                  <router-link
                    v-else-if="item.postedElsewhere"
                    class="link text-xs"
                    :to="{
                      name: 'detail',
                      params: { id: item.postedElsewhere.by },
                    }"
                    data-test="item-posted-elsewhere"
                    >{{
                      t('batch.postedUnder', { id: item.postedElsewhere.by })
                    }}</router-link
                  >
                  <Button
                    variant="link"
                    size="sm"
                    :aria-expanded="open.has(item.position)"
                    data-test="doc-toggle"
                    @click="toggle(item.position)"
                    >{{
                      open.has(item.position)
                        ? t('review.hideLines')
                        : t('review.showLines')
                    }}</Button
                  >
                </div>
                <!-- #70 B: a payment's invoices, owed now and after. -->
                <PaymentSettlesCard
                  v-if="item.settles?.length"
                  :settles="item.settles"
                  :written-off="hasWriteOff(item.snapshot)"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 317: other refunds that could be this one. -->
                <RefundCheckNote
                  v-if="item.refundChecks?.length"
                  :checks="item.refundChecks"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 201: the loyalty points a return gives back. -->
                <PointsBackCard
                  v-if="item.pointsBack"
                  :back="item.pointsBack"
                  :total="item.snapshot && contentOf(item.snapshot).grandTotal"
                  :currency="companyCurrency"
                  :settled="Boolean(batch.decision || item.posted)"
                  :batch="item.position > 1"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 197: points its sale earned that later sales used. -->
                <PointsSpentCard
                  v-if="item.pointsSpent"
                  :spent="item.pointsSpent"
                  :currency="companyCurrency"
                  :batch="item.position > 1"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 208: goods out at a cost of 0, and why; also while
                     its lines are closed. -->
                <CostsNothingNote
                  v-if="item.costsNothing && item.snapshot"
                  :rows="item.costsNothing"
                  :content="contentOf(item.snapshot)"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 221: why a purchase invoice posts to stock and 632. -->
                <ReceiptDiscountNote
                  v-if="item.receiptDiscount"
                  :discount="item.receiptDiscount"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 440: what can stay on the cost of goods sold. -->
                <RestStaysNotice
                  v-if="item.restStays"
                  :rests="item.restStays"
                  :folds="!!item.restStays.title"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- An invoice of a closed order, or its cancel. -->
                <RestStaysNotice
                  v-if="item.closedOrder"
                  :rests="item.closedOrder"
                  :title="t(`closedOrder.${item.closedOrder.kind}`)"
                  data-test="closed-order"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 489: a return that posts another amount than its prices. -->
                <ReturnPriceNote
                  v-if="item.returnPrice"
                  :rows="item.returnPrice"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 478: dated before a goods return in the books. -->
                <BeforeReturnNote
                  v-if="item.beforeReturn"
                  :rows="item.beforeReturn"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 404: goods sent back at average cost. -->
                <AverageRestNote
                  v-if="item.averageRest"
                  :rests="item.averageRest"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 256: a tax Pacioli chose, for the approver to check. -->
                <TaxChosenNote
                  :chosen="item.taxChosen"
                  :schema-name="item.schemaName"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 237: a possible duplicate; a warning only. -->
                <ControlFindingsNote
                  v-if="
                    (item.controlFindings ?? []).length ||
                    (item.controlFindingsDismissed ?? []).length ||
                    shownUnavailable(
                      item.schemaName,
                      item.controlFindingsUnavailable
                    )
                  "
                  :findings="shownFindings(item.controlFindings)"
                  :others="otherFindings(item.controlFindings)"
                  :dismissed="item.controlFindingsDismissed ?? []"
                  :findings-link="
                    findingsLinkFor(item.date, session.lang, mayOpenFindings)
                  "
                  :unavailable="
                    allUnchecked
                      ? undefined
                      : shownUnavailable(
                          item.schemaName,
                          item.controlFindingsUnavailable
                        )
                  "
                  in-batch
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Task fa3: depreciation this draft may book twice; its
                     full note also while the lines are closed. -->
                <FixedAssetWarningsNote
                  :warnings="item.fixedAssetWarnings"
                  :checked-at="item.fixedAssetWarningsCheckedAt"
                  :unavailable="Boolean(item.fixedAssetWarningsUnavailable)"
                  :currency="companyCurrency"
                  :quiet="faQuiet"
                  :id-base="`fa-${item.position}`"
                  context="batch"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 318: the bank's amount and the rate, also while its
                   lines are closed: the first three, then how many more. -->
                <ForeignLinesNote
                  v-if="item.foreignLines"
                  :lines="item.foreignLines"
                  :currency="companyCurrency"
                  :state="
                    foreignLinesState(
                      batch.effectiveStatus ?? batch.status,
                      Boolean(item.posted || item.postedElsewhere),
                      Boolean(batch.cantPost?.length)
                    )
                  "
                  :cancel="batch.action === 'cancel'"
                  :limit="open.has(item.position) ? null : 3"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 378: its rate beside the books', before the decision. -->
                <RateCheckNote
                  v-if="item.rateCheck || item.rateCheckUnavailable"
                  :rates="item.rateCheck ?? []"
                  :unavailable="item.rateCheckUnavailable"
                  :position="item.position"
                  :currency="companyCurrency"
                  class="mt-2 ml-0 sm:ml-11"
                />
                <!-- Issue 231 (Product/UX S3-5): a journal entry's related
                   records, compact: what its lines settle (the stored
                   summary) and the links it signed. -->
                <RelatedRecords
                  v-if="
                    item.schemaName === 'JournalEntry' &&
                    !tiesRefund(item.refundChecks) &&
                    itemRelated(item).length
                  "
                  :rows="itemRelated(item)"
                  :reader="reader"
                  :boxed="false"
                  compact
                  class="mt-1 pl-0 sm:pl-11"
                />
                <!-- Each invoice is a link of its own. -->
                <SettlesList
                  v-else-if="
                    !tiesRefund(item.refundChecks) &&
                    settlesOf(batch.summary, item).length
                  "
                  :settles="settlesOf(batch.summary, item)"
                  :entry-party="journalParty(item.snapshot)"
                  :party-shown="
                    lines.get(item.position)?.what ===
                    journalParty(item.snapshot)
                  "
                  class="mt-1 pl-0 sm:pl-11"
                />
                <!-- #22: outside the content: not what is signed. -->
                <ImportSourceNote
                  v-if="item.importSource"
                  :source="item.importSource"
                  class="mt-1 ml-0 sm:ml-11"
                />
                <!-- #96: a claim's lines without a receipt (not signed). -->
                <ClaimReceiptsNote
                  :claim="item.claimReceipts"
                  class="mt-1 ml-0 sm:ml-11"
                />
                <div v-if="open.has(item.position)" class="mt-2 pl-0 sm:pl-11">
                  <DocumentContent
                    v-if="item.snapshot"
                    :snapshot="item.snapshot"
                    :warning="itemWarning(warnings, item)"
                    :entered="entered.get(item.position) ?? null"
                    :tax-rates="item.taxRates"
                    :after-tax-discount="item.afterTaxDiscount"
                    :tax-chosen="item.taxChosen"
                    :asked-dates="causeOf(item)?.dates"
                    :asked-exemption="causeOf(item)?.exemption"
                    :posted-in-batch="
                      !mismatch && postsExactlyInBatch(batch, item)
                    "
                    entered-on-approval
                    on-approval
                  />
                  <SourceFiles
                    v-if="item.snapshot"
                    class="mt-3"
                    :schema-name="item.schemaName"
                    :name="item.name"
                    :signed="signedSources(item.snapshot)"
                    on-approval
                  />
                  <p v-else class="text-text-muted">
                    {{ t('batch.noSnapshot') }}
                  </p>
                </div>
              </li>
            </ol>
          </Card>

          <Card class="p-4 sm:p-6 space-y-3" data-test="review-posts">
            <h2 class="font-semibold text-lg">
              {{ t(batch.leftOut ? 'rejectedBefore.rows' : 'review.posts') }}
            </h2>
            <!-- Issue 383: the sums are those approved, not what still posts. -->
            <p
              v-if="batch.leftOut"
              class="wrap-anywhere"
              data-test="batch-rows-left-out"
            >
              {{ rowsLeftOut(batch.leftOut, t) }}
            </p>
            <div class="overflow-x-auto">
              <table class="tbl" data-test="summary">
                <thead>
                  <tr>
                    <th>{{ t('batch.col.account') }}</th>
                    <th class="num">{{ t('batch.col.debit') }}</th>
                    <th class="num">{{ t('batch.col.credit') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="a in batch.summary.accounts" :key="a.account">
                    <td>{{ a.account }}</td>
                    <td class="num">{{ amt(a.debit, null, true) }}</td>
                    <td class="num">{{ amt(a.credit, null, true) }}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr
                    :class="
                      issue
                        ? 'bg-status-danger-surface text-status-danger-fg font-bold'
                        : 'font-semibold'
                    "
                    data-test="summary-total"
                  >
                    <td>
                      {{ t('batch.total') }}
                      <span v-if="issue" class="ml-1"
                        >⚠ {{ t('flag.unbalanced') }}</span
                      >
                    </td>
                    <td class="num">{{ amt(batch.summary.totals.debit) }}</td>
                    <td class="num">{{ amt(batch.summary.totals.credit) }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p
              v-if="batch.roundedApart && !issue"
              class="text-sm text-text-muted"
              data-test="batch-rounded-apart"
            >
              {{
                t('signedPosting.roundedApart', {
                  difference: amt(
                    batch.roundedApart.difference.replace('-', '')
                  ),
                })
              }}
            </p>
            <div
              v-if="batch.summary.partial.length"
              class="text-sm text-text-muted"
            >
              <p class="font-semibold">{{ t('batch.partial') }}:</p>
              <ul class="list-disc pl-5">
                <li
                  v-for="p in batch.summary.partial"
                  :key="`${p.schemaName} ${p.name}`"
                >
                  {{ typeName(p.schemaName) }} {{ p.name }}: {{ p.note }}
                </li>
              </ul>
            </div>
          </Card>

          <!-- S3-2: hashes, integrity and the signature, out of the flow. -->
          <VerificationDetails :mismatch="mismatch">
            <dl class="space-y-1">
              <div class="flex gap-2 min-w-0">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('batch.hash') }}:
                </dt>
                <dd
                  class="mono text-sm min-w-0 break-all"
                  data-test="batch-hash"
                >
                  {{ batch.batchHash }}
                </dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('batch.integrity') }}:
                </dt>
                <dd
                  :class="
                    batch.integrity.ok
                      ? 'text-status-success-fg'
                      : 'text-status-danger-fg font-bold'
                  "
                >
                  {{
                    batch.integrity.ok
                      ? '✓ ' + t('batch.integrityOk')
                      : t('batch.integrityBad', {
                          problem: batch.integrity.problem ?? '',
                        })
                  }}
                </dd>
              </div>
            </dl>
            <ol class="text-xs space-y-1" data-test="item-hashes">
              <li
                v-for="item in batch.items ?? []"
                :key="item.position"
                class="flex gap-2 min-w-0"
              >
                <span class="flex-shrink-0"
                  >{{ item.position }}. {{ item.name }}</span
                >
                <span
                  class="mono min-w-0 break-all text-text-muted"
                  data-test="item-hash"
                  >{{ item.contentHash }}</span
                >
              </li>
            </ol>
            <DecisionRecord
              v-if="batch.decision"
              :decision="batch.decision"
              :drafted-by="batch.draftedBy"
              :also-made-by="batch.alsoMadeBy"
              :counted-by="batch.countedBy"
              :effective-status="batch.effectiveStatus"
              :again-via="batchAgainVia(batch)"
              :not-yet="heldReturns.length > 0"
              :till-session="tillSectionOf(batch.summary)?.session ?? null"
              :newer="batch.supersededBy ?? null"
            />
          </VerificationDetails>

          <!-- os1 (Product/UX S4-1): no empty side panel (superseded, or a
               viewer's undecided batch). -->
          <template v-if="batch.decision || (!reader && !superseded)" #aside>
            <AfterDecision
              v-if="batch.decision"
              :id="batch.id"
              :decision="batch.decision"
              :action="batch.action"
              batch
              :posted="allPosted(batch)"
              :documents="batch.documents - (batch.leftOut?.count ?? 0)"
              :effective-status="batch.effectiveStatus"
              :drafted-by="batch.draftedBy"
              :cant-post="!!stopShown.cantPost || causes.length > 0"
              :held="isHeldByRules(batch) || !!batch.leftOut?.nothingPosts"
              :others="!!batch.leftOut"
              :replayed="replayed"
              :next="batch.needsSecondApprover && !next ? null : next"
            />
            <!-- Issue 268: until it has posted, a person can stop it. -->
            <WithdrawPanel
              v-if="batch.decision && !reader"
              :id="batch.id"
              :offer="batch.withdraw"
              :action="batch.action"
              :till="!!tillSectionOf(batch.summary)"
              :states="batch.withdrawStates"
              :withdrawn="batch.withdrawn"
              :lapsed="!!batch.lapsed"
              :reread="rereadNow"
              @withdrawn="withdrawn"
            />
            <!-- Issue 321: the notice may be out of sight from here. -->
            <VatOnDirectSaleAbove
              v-if="!batch.decision && !reader && !superseded"
              :notes="batch.vatsOnDirectSales ?? []"
              :currency="companyCurrency"
            />
            <!-- Issue 317: the refunds to check, before deciding. -->
            <RefundCheckAbove
              v-if="!batch.decision && !reader && !superseded"
              :documents="batch.items ?? []"
              batch
            />
            <!-- Issue 325: the notices are far from here on a wide screen. -->
            <template v-if="!batch.decision && !reader && !superseded">
              <NoticeAbove
                v-if="batch.changedWhileOpen?.length"
                :title="t('tillPrices.open.title')"
                :text="
                  changedWhileOpenAbove(
                    batch.changedWhileOpen,
                    { t, tn },
                    companyCurrency
                  )
                "
                target="till-prices-open-heading"
              />
              <NoticeAbove
                v-if="batch.pricesPaid?.length && !blockers.length"
                :title="t('tillPrices.title')"
                :text="pricesPaidAbove(batch.pricesPaid, { t, tn })"
                target="till-prices-paid-heading"
              />
            </template>
            <!-- Issue 326: the notice is far from here on a wide screen. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.beforeItsBill?.length
              "
              :title="t(titleKey(batch.beforeItsBill))"
              :text="billsAbove(batch.beforeItsBill, t)"
              target="before-its-bill-heading"
            />
            <!-- Issue 340: one VAT invoice, a bill for each delivery. -->
            <template v-if="!batch.decision && !reader && !superseded">
              <NoticeAbove
                v-for="p in batch.partsOfInvoices ?? []"
                :key="p.parts[0]"
                :title="t(partsTitle(p))"
                :text="partsAbove(p, t)"
              />
              <NoticeAbove
                v-for="p in (batch.partsOfInvoices ?? []).filter(
                  (p) => p.toCome?.length
                )"
                :key="`to-come-${p.parts[0]}`"
                :title="t('partOfInvoice.toComeTitle')"
                :text="toComeAbove(p, t)"
              />
            </template>
            <!-- Issue 407: as issue 258's. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.exemptionsMoved?.length
              "
              :title="t('exemptionMoved.title')"
              :text="t('exemptionMoved.above')"
              target="exemption-moved-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.itemTaxesNow?.length
              "
              :title="t('itemTaxNow.title')"
              :text="
                t(
                  batch.itemTaxesNow.flatMap((n) => n.lines).length === 1
                    ? 'itemTaxNow.aboveOne'
                    : 'itemTaxNow.above'
                )
              "
              target="item-tax-now-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.taxesLeftOut?.length
              "
              :title="t('taxLeftOut.title')"
              :text="t('taxLeftOut.aboveBatch')"
              target="tax-left-out-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.exemptsTaxed?.length
              "
              :title="t('exemptTaxed.title')"
              :text="t('exemptTaxed.aboveBatch')"
              target="exempt-taxed-heading"
            />
            <!-- Issue 405: as issue 258's. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.maybeTwices?.length
              "
              :title="
                t(
                  batch.maybeTwices.every((n) => n.of === 'PurchaseReceipt')
                    ? 'maybeTwice.titleBought'
                    : 'maybeTwice.title'
                )
              "
              :text="t('maybeTwice.above')"
              target="maybe-twice-heading"
            />
            <!-- Issue 460: bills for goods that may have come in already. -->
            <NoticeAbove
              v-if="!batch.decision && !reader && !superseded && billsCameIn"
              :title="t('maybeTwice.titleBought')"
              :text="billsCameIn"
              target="vat-in-cost-heading"
            />
            <!-- Issue 472: as issue 258's. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.creditedBeforeSents?.length
              "
              :title="t('creditedUnits.title')"
              :text="t('creditedUnits.above')"
              target="credited-units-heading"
            />
            <!-- Issue 462: maybe fuel, on a sale from 1 January 2027. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.vatsNotDeclared?.length
              "
              :title="t('vatNotDeclared.title')"
              :text="
                fuelAbove(
                  batch.vatsNotDeclared.map((x) => x.name),
                  t
                )
              "
              target="vat-not-declared-heading"
            />
            <!-- Issue 460: at another price than their goods receipts. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.otherPrices?.length
              "
              :title="pricesTitle(batch.otherPrices, t)"
              :text="
                pricesAbove(
                  batch.otherPrices.map((x) => x.name ?? ''),
                  t
                )
              "
              target="other-price-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.orderVats?.length
              "
              :title="t('orderVat.title')"
              :text="
                t('orderVat.above', {
                  receipts: batch.orderVats.map((x) => x.name ?? '').join(', '),
                })
              "
              target="order-vat-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.leavesOuts?.length
              "
              :title="t('leavesOut.title')"
              :text="t('leavesOut.above')"
              target="leaves-out-heading"
            />
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.moreThanLefts?.length
              "
              :title="t(moreThanLeftTitle(batch.moreThanLefts))"
              :text="t(moreThanLeftAbove(batch.moreThanLefts))"
              target="more-than-left-heading"
            />
            <!-- Issue 258: the notice is far from here on a phone. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.billedTwices?.length
              "
              :title="t('billedTwice.title')"
              :text="t('billedTwice.above')"
              target="billed-twice-heading"
            />
            <!-- Issue 330: as issue 326's, when VAT can count twice. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.keptVats?.some((n) => n.unknown)
              "
              :title="t('keptVat.title')"
              :text="t('keptVat.above')"
              target="kept-vat-heading"
            />
            <!-- Issue 364: bills that have goods that went back already. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.goodsBacks?.some((n) => n.above)
              "
              :title="
                t(goodsBackAbove(...batch.goodsBacks.filter((n) => n.above)))
              "
              :text="
                batch.goodsBacks
                  .filter((n) => n.above)
                  .map((n) => goodsBackAboveText(n, session.lang))
                  .join(' ')
              "
              target="goods-back-heading"
            />
            <!-- Issue 384: a return that may give back a wrong amount. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.returnNotes?.some((n) => n.kind === 'charged')
              "
              :title="t('returnNote.title')"
              :text="t('returnNote.above')"
              target="return-note-heading"
            />
            <!-- Issue 319: what to do first, as issue 326's. -->
            <NoticeAbove
              v-if="!batch.decision && !reader && !superseded && stillSpread"
              :title="t('paidInAdvance.stillSpread')"
              :text="stillSpread"
              target="still-spread-heading"
            />
            <!-- Issue 382: the tax on this payment may be too high. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.fctGoods?.length
              "
              :title="t('fctGoods.draft.title')"
              :text="t('fctGoods.draft.above')"
              target="fct-goods-heading"
            />
            <!-- Issue 298: as issue 326's, VAT on contractors' bills. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.contractorVats?.length
              "
              :title="t('contractorVat.title')"
              :text="
                t('contractorVat.aboveBatch', {
                  count: String(batch.contractorVats.length),
                })
              "
              target="contractor-vat-heading"
            />
            <!-- Issue 383: some of it was rejected before. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.rejectedBefore
              "
              :title="t('rejectedBefore.batchTitle')"
              :text="batchRejectedAbove(batch.rejectedBefore, { t, tn })"
              target="rejected-in-batch-heading"
            />
            <!-- Issue 378: exchange rates to check, out of sight from here. -->
            <NoticeAbove
              v-if="!batch.decision && !reader && !superseded && ratesAbove"
              :title="t('rateCheck.titleAbove')"
              :text="ratesAbove.text"
              :target="ratesAbove.target"
            />
            <!-- Issue 398 (Product/UX): the notice is far from here. -->
            <NoticeAbove
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.openedWith &&
                !isUsualSignIn(batch.openedWith)
              "
              :title="t('openedWith.title')"
              :text="`${openedWithWords(batch.openedWith, t)} ${t(
                'openedWith.above'
              )}`"
              target="opened-with-heading"
            />
            <!-- Issues 245, 250: display only, never part of what is signed. -->
            <template v-if="!batch.decision && !reader && !superseded">
              <CountsAsPaidNotice
                v-if="batch.countAsPaid?.length"
                :documents="batch.countAsPaid"
              />
              <OpensOnlyInNotice
                v-if="batch.opensOnlyIn"
                :opens-only-in="batch.opensOnlyIn"
              />
              <WriteOffOntoNotice
                v-if="batch.writeOffsOnto?.length"
                :write-offs="batch.writeOffsOnto"
              />
              <DepreciationLeftOutNotice
                v-if="batch.depreciationsLeftOut?.length"
                :months="
                  batch.depreciationsLeftOut.map((d) => d.depreciationLeftOut)
                "
              />
              <PayrollMonthNotice
                v-if="batch.payrollMonths?.length"
                :entries="batch.payrollMonths"
              />
              <ForeignPaidBeforeNotice
                v-if="batch.foreignPaidBefores?.length"
                :entries="batch.foreignPaidBefores"
              />
              <HeldTaxNotesNotice
                v-if="batch.heldTaxNotesIn?.length"
                :documents="batch.heldTaxNotesIn"
              />
            </template>
            <!-- Issue 268: it was sent already, and what that asks for here. -->
            <NoticeAbove
              v-if="!batch.decision && !reader && !superseded && sentAbove"
              :title="t('withdrawn.above.title')"
              :text="sentAbove"
              target="after-withdrawal-heading"
            />
            <!-- Issue 293: bills the batch pays in cash. -->
            <CashCostNotice
              v-if="
                !batch.decision &&
                !reader &&
                !superseded &&
                batch.cashCosts?.length
              "
              :costs="batch.cashCosts.map((c) => c.cashCost)"
            />
            <!-- Task small75: they aren't those that were read. -->
            <NotesChanged
              v-if="notesChanged && !batch.decision"
              :changed="notesChanged"
            />
            <!-- Issue 310: what people answered; never part of what is signed. -->
            <Alert
              v-if="answerCame"
              tone="warn"
              tabindex="-1"
              data-test="answer-came"
              >{{ t('answers.cameIn') }}</Alert
            >
            <AnswersBeside
              v-if="batch.answersBeside"
              :beside="batch.answersBeside"
              :decided="!!batch.decision"
              :documents="batch.documents"
            />
            <!-- Issue 359: who can approve it under the owner's rules. -->
            <RulesOnRequest
              :view="batch"
              :decided="!!batch.decision"
              :said-above="heldAbove"
            />
            <!-- #95: a viewer reads; no decide panel (absent, not disabled). -->
            <DecidePanel
              v-if="
                !batch.decision &&
                !reader &&
                !batch.supersededBy &&
                batch.effectiveStatus !== 'superseded'
              "
              :id="batch.id"
              :status="batch.status"
              :blockers="blockers"
              :stop-above="stops.length > 0"
              :quick-reasons="quickReasons"
              :drafted-by="batch.draftedBy"
              :rejected-by-person="!!batch.needsPerson"
              :after-withdrawal="!!batch.afterWithdrawal"
              :exemption-moved="
                !!batch.exemptionsMoved?.some((n) => n.needsPerson)
              "
              :tax-left-out="!!batch.taxesLeftOut?.length"
              :by-rules="!!batch.rulesApply?.length"
              :rules-reason="
                rulesReason(batch, session.credential, {
                  t,
                  tn,
                  lang: session.lang,
                })
              "
              :also-made-by="batch.alsoMadeBy"
              :counted-by="batch.countedBy"
              :confirm="{
                kind: 'batch',
                documents: batch.documents,
                debit: batch.summary.totals.debit,
                credit: batch.summary.totals.credit,
              }"
              :before-approve="faCanReread ? faReread : null"
              :approve-status="faStatus"
              @decided="decided"
              @approve-stopped="faFocus"
              :answers-shown="batch.answersBeside?.shown"
              @answers-came="answersCame"
              :notes-shown="batch.notesShown"
              @notes-came="notesCame"
            />
          </template>
        </ReviewLayout>
      </div>
    </StateBlock>
  </main>
</template>
