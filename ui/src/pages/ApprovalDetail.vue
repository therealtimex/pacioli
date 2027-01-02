<script setup lang="ts">
import { focusAfter } from '../lib/focusHeading';
/**
 * One single-document approval: the stored snapshot, hash, state and
 * decision, and (r36) what it signed it posts, checked against the draft.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useDraftedFor } from '../lib/draftedFor';
import { RouterLink, useRoute } from 'vue-router';
import {
  approvalWontPost,
  approvalApproveBlockers,
  approvalImbalance,
  approvalOutOfDate,
  contentOf,
  foreignLinesState,
  hasWriteOff,
  cantPostWarning,
  disabledWarning,
  isLapsed,
  isHeldByRules,
  postingNotice,
  journalParty,
  signedPostingState,
  unusedWords,
  type Approval,
  waitsWordsKey,
} from '../lib/view';
import AverageRestNote from '../components/AverageRestNote.vue';
import RestStaysNotice from '../components/RestStaysNotice.vue';
import BeforeReturnNote from '../components/BeforeReturnNote.vue';
import ReturnPriceNote from '../components/ReturnPriceNote.vue';
import RelatedRecords from '../components/RelatedRecords.vue';
import {
  drafterOf,
  readRelated,
  relatedHint,
  relatedRows,
  signedLinks,
  type RelatedRecord,
} from '../lib/related';
import { documentState } from '../lib/views';
import { deciderName } from '../lib/decider';
import {
  isNamedApprover,
  isOwnerSignIn,
  session,
  t,
  tn,
} from '../lib/session';
import { moreThanLeftAbove, moreThanLeftTitle } from '../lib/moreThanLeft';
import {
  findingsLinkFor,
  otherFindings,
  shownFindings,
  shownUnavailable,
} from '../lib/controlFindings';
import { redirectFor } from '../lib/credentials';
import { documentTypeName, isCustomsPaper } from '../lib/docTypes';
import { usePageTitle } from '../lib/usePageTitle';
import { when } from '../lib/format';
import { ApiError, ownRefusal } from '../lib/api';
import { ADDRESS_GATE } from '../lib/apiError';
import {
  approvalAgainVia,
  approvalRulesNext,
  askedAgainWords,
  ownAgainKey,
  refusalText,
  requestAgainBody,
} from '../lib/ownDraft';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import RefusedLast from '../components/RefusedLast.vue';
import { refusedNow } from '../lib/refusals';
import { vatSideOwnerWords } from '../lib/vatSide';
import Badge from '../components/ui/Badge.vue';
import { useBackLink } from '../lib/backLink';
import { errorWords, recordState } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import RejectedBefore from '../components/RejectedBefore.vue';
import RulesOnRequest from '../components/RulesOnRequest.vue';
import { rulesBlockers, rulesReason } from '../lib/approvalRules';
import { rulesRefusal } from '../lib/rulesRefused';
import DecidePanel from '../components/DecidePanel.vue';
import DecisionRecord from '../components/DecisionRecord.vue';
import DocumentContent from '../components/DocumentContent.vue';
import ForeignLinesNote from '../components/ForeignLinesNote.vue';
import RateCheckNote from '../components/RateCheckNote.vue';
import SourceFiles from '../components/SourceFiles.vue';
import ClaimReceiptsNote from '../components/ClaimReceiptsNote.vue';
import { SOURCE_DOCUMENTS, signedSources } from '../lib/sources';
import type { EnteredUnit } from '../lib/catalog';
import { changedWords, useLookAgain } from '../lib/lookAgain';
import { focusFirstNote, useNotesChanged } from '../lib/notesShown';
import { fetchEntered } from '../lib/useEntered';
import StatusBadge from '../components/StatusBadge.vue';
import LapsedNote from '../components/LapsedNote.vue';
import SignedPosting from '../components/SignedPosting.vue';
import SignedPostingStop from '../components/SignedPostingStop.vue';
import ApprovalStop from '../components/ApprovalStop.vue';
import {
  blockersLeft,
  signedNotSaid,
  stopReasons,
} from '../lib/approvalStop';
import CantPostNow from '../components/CantPostNow.vue';
import StaleCauseNote from '../components/StaleCauseNote.vue';
import PostsToDisabled from '../components/PostsToDisabled.vue';
import OrderConfirmCard from '../components/OrderConfirmCard.vue';
import BudgetConfirmCard from '../components/BudgetConfirmCard.vue';
import CustomsConfirmCard from '../components/CustomsConfirmCard.vue';
import CustomsOfEntry from '../components/CustomsOfEntry.vue';
import ReviewLayout from '../components/ReviewLayout.vue';
import VerificationDetails from '../components/VerificationDetails.vue';
import AfterDecision from '../components/AfterDecision.vue';
import AfterWithdrawal from '../components/AfterWithdrawal.vue';
import MoneyLater from '../components/MoneyLater.vue';
import WithdrawPanel from '../components/WithdrawPanel.vue';
import WithdrawnNotice from '../components/WithdrawnNotice.vue';
import { moneyAbove, withdrawnAs, withdrawnBlockers } from '../lib/withdraw';
import { fetchNextRequest, type NextRequest } from '../lib/nextRequest';
import PaymentSettlesCard from '../components/PaymentSettlesCard.vue';
import FundTransferCard from '../components/FundTransferCard.vue';
import CostsNothingNote from '../components/CostsNothingNote.vue';
import KeepsCostNote from '../components/KeepsCostNote.vue';
import ReceiptDiscountNote from '../components/ReceiptDiscountNote.vue';
import ControlFindingsNote from '../components/ControlFindingsNote.vue';
import FixedAssetWarningsNote from '../components/FixedAssetWarningsNote.vue';
import GoodsBackNotice from '../components/GoodsBackNotice.vue';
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
import { goodsBackAbove } from '../lib/goodsBack';
import { partsAbove, partsTitle, toComeAbove } from '../lib/partOfInvoice';
import { rateAbove } from '../lib/rateCheck';
import { dateGoesAbove } from '../lib/dateGoes';
import {
  overruledWords,
  rejectedBeforeAbove,
  rejectedTitle,
} from '../lib/rejectedBefore';
import RefundCheckAbove from '../components/RefundCheckAbove.vue';
import RefundCheckNote from '../components/RefundCheckNote.vue';
import TaxChosenNote from '../components/TaxChosenNote.vue';
import {
  changeKind,
  warningIdentity,
  warningsOf,
} from '../lib/fixedAssetWarnings';
import PointsBackCard from '../components/PointsBackCard.vue';
import PointsSpentCard from '../components/PointsSpentCard.vue';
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
import RestrictionReleaseCard from '../components/RestrictionReleaseCard.vue';
import DistributionChecks from '../components/DistributionChecks.vue';
import CoopChecks from '../components/CoopChecks.vue';
import { distributionYearOfReference } from '../lib/incomeDistribution';
import { isCoopCheck } from '../lib/cooperative';
import CancelCompare from '../components/CancelCompare.vue';
import PaymentMoney from '../components/PaymentMoney.vue';
import { checkBuild } from '../lib/build';
import { cancelState, quickApproveFor } from '../lib/review';
import { amt, amtShort, day } from '../lib/format';
import { budgetYearLabel } from '../lib/budgets';

const props = defineProps<{ id: string }>();

const approval = ref<Approval | null>(null);
/** task k113: a cooperative's checks apart from issue 101's distribution checks. */
const coopChecks = computed(() =>
  (approval.value?.distributionChecks ?? []).filter(isCoopCheck)
);
/**
 * task d113 (Product/UX d113 S3-4): a cooperative's income distribution
 * draft links to the year's distribution, where each member's share is
 * worked out.
 */
const distributionYear = computed(() =>
  approval.value?.schemaName === 'JournalEntry'
    ? distributionYearOfReference(contentOf(approval.value.snapshot).referenceNumber)
    : null
);
const otherChecks = computed(() =>
  (approval.value?.distributionChecks ?? []).filter((c) => !isCoopCheck(c))
);
/** #95 P2: an agent's request, whom it was drafted for (as the owner said). */
const draftedFor = useDraftedFor(
  () => approval.value,
  () => api.credentials(token())
);
const error = ref('');
const loading = ref(false);
const notice = ref('');

// #17: the lines as entered, from the live document, only while the stored
// snapshot still describes it (useEntered); labelled "as entered, not signed".
const entered = ref<(EnteredUnit | null)[] | null>(null);
/**
 * #53: for a confirm approval, the sign-off threshold now (the approver's
 * setting; null: none), to set the order's company total against it;
 * undefined when not known (the settings didn't answer).
 */
const threshold = ref<string | null | undefined>(undefined);
const companyCurrency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);

/**
 * Issue 231 (Product/UX S2-1, S3-4): a journal entry's related records,
 * read from its page now, marked by what this approval signed.
 */
const liveRelated = ref<RelatedRecord[]>([]);
async function loadRelated() {
  const a = approval.value;
  if (!a || a.schemaName !== 'JournalEntry') {
    liveRelated.value = [];
    return;
  }
  try {
    const out = await api.view<{ document?: { related?: unknown } }>(
      token(),
      `document/JournalEntry/${encodeURIComponent(a.name)}`
    );
    liveRelated.value = readRelated(out.document?.related);
  } catch {
    liveRelated.value = [];
  }
}
watch(() => approval.value?.id ?? null, loadRelated);
const relRows = computed(() => {
  const a = approval.value;
  if (!a || a.schemaName !== 'JournalEntry') return [];
  return relatedRows(liveRelated.value, {
    entryParty: journalParty(a.snapshot),
    companyCurrency: companyCurrency.value,
    approval: { signed: signedLinks(a.snapshot) },
  });
});
/** S2-3: on the approval the hint states the fact and names who links. */
const relHint = computed(() => {
  const a = approval.value;
  if (!a) return null;
  const h = relatedHint({
    schemaName: a.schemaName,
    draft:
      a.action !== 'cancel' &&
      documentState(a.documentStatus ?? 'draft') === 'draft',
    content: a.snapshot,
    records: liveRelated.value,
    drafter: a.draftedBy
      ? { kind: 'person', name: a.draftedBy }
      : drafterOf(a.requestedBy),
    me: null,
    same: () => false,
  });
  if (!h) return null;
  if (h.kind === 'agent') return t('linkedRecords.hint.agent', { agent: h.agent });
  if (h.kind === 'person')
    return t('linkedRecords.hint.person', { person: h.person });
  return t('linkedRecords.hint.unknown');
});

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
  useNotesChanged(() => approval.value);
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
    approval.value = (await api.getApproval(token(), props.id)).approval;
    if (approval.value.action === 'confirm')
      threshold.value = await api
        .approvalSettings(token())
        .then((s) => s.settings.purchaseOrderApprovalAbove ?? null)
        .catch(() => undefined);
    entered.value = await fetchEntered(approval.value);
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

const unused = computed(() =>
  approval.value ? unusedWords(approval.value) : null
);
/** The document as named in the note: its type in words and its name. */
const unusedDoc = computed(() =>
  approval.value
    ? `${typeName(
        approval.value.schemaName,
        contentOf(approval.value.snapshot)
      )} ${approval.value.name}`
    : ''
);
/** Task 70b: the decision just sent was already recorded (a replay). */
const replayed = ref(false);
/** Task 70b (S2-3): the way on once decided: Next, or all caught up. */
const next = ref<NextRequest>(null);
let nextAsked = false;
watch(
  () => Boolean(approval.value?.decision),
  (decided) => {
    if (!decided || nextAsked) return;
    nextAsked = true;
    void fetchNextRequest(props.id).then((n) => (next.value = n));
  }
);
/**
 * Product/UX 237 r2 S4-3: when the checks could not run, the supplier's
 * statement to check by hand, if this sign-in may open it.
 */
const unavailableHere = computed(() =>
  shownUnavailable(
    approval.value?.schemaName,
    approval.value?.controlFindingsUnavailable
  )
);
const statementLink = computed(() =>
  unavailableHere.value &&
  facts.value?.party &&
  facts.value.date &&
  !redirectFor(session.role, isNamedApprover(), 'party-statement')
    ? { party: facts.value.party, date: facts.value.date }
    : null
);
/**
 * Issue 237 round 3 (Product/UX 237 r3 Q2, S3-4): the findings page for the
 * document's month, where this sign-in may open it.
 */
const findingsLink = computed(() =>
  findingsLinkFor(
    facts.value?.date,
    session.lang,
    !redirectFor(session.role, isNamedApprover(), 'control-findings')
  )
);
/** Task 70b: the document's lines (open at first: one document). */
const linesOpen = ref(true);
/** #70 B: what the document is (the server's facts, from what is signed). */
const facts = computed(() => {
  const a = approval.value;
  if (!a) return null;
  const c = contentOf(a.snapshot);
  const total = a.overview?.total ?? null;
  return {
    date: (c.date as string | undefined) ?? null,
    party: a.overview?.parties.first ?? ((c.party as string | undefined) || null),
    amount: total
      ? `${amtShort(total.amount, total.currency)} ${total.currency}`
      : '',
    // Task ac1 (issue 245): with a write-off, the money that moved comes first.
    payment: a.overview?.payment ?? null,
    // Issue 404: a return to a supplier that posts more than it credits.
    supplierCredit: a.overview?.supplierCredit ?? false,
    currency: total?.currency ?? null,
  };
});
/**
 * Task 70b (S3-2): Verification opens by itself when something doesn't
 * match: the snapshot, the draft against it, or the signature.
 */
const mismatch = computed(() => {
  const a = approval.value;
  if (!a) return false;
  const live =
    (a.status === 'pending' || a.status === 'approved') &&
    a.effectiveStatus !== 'unused';
  const d = a.decision;
  return (
    a.snapshotValid === false ||
    (live && (a.documentStatus === null || !a.current)) ||
    (d !== null &&
      (d.signatureValid === false ||
        d.signatureCheck === 'earlierKey' ||
        d.signatureCheck === 'noKey' ||
        d.signatureCheck === 'rulesDropped' ||
        d.signatureCheck === 'browserDropped'))
  );
});
const imbalance = computed(() => (approval.value ? approvalImbalance(approval.value) : null));
const blockers = computed(() =>
  approval.value
    ? [
        ...approvalApproveBlockers(approval.value),
        ...rulesBlockers(approval.value, session.credential),
        ...withdrawnBlockers(approval.value, isOwnerSignIn(), deciderName()),
      ]
    : []
);
/** Issue 268: above the decision, that its money was sent already. */
const sentAbove = computed(() =>
  moneyAbove(approval.value?.afterWithdrawal, t)
);
/**
 * Issue 233 round 2 (Product/UX S3-3): a budget's approve confirmation, one
 * sentence: what becomes official for which year, what is kept as
 * superseded, how many accounts change.
 */
/** Issue 403 (Vietnam): what they are, and that nothing is posted. */
const customsPapers = computed(() =>
  isCustomsPaper(approval.value?.schemaName)
);
/** The entry and the papers are two decisions: each button says which. */
const approveLabel = computed(() =>
  customsPapers.value
    ? t('customsApproval.button')
    : approval.value?.forCustoms
    ? t('customsOfEntry.button')
    : null
);
const customsApproveSentence = computed(() =>
  customsPapers.value && approval.value?.action === 'confirm'
    ? t('customsApproval.confirm', {
        no: approval.value.customs?.declarationNo ?? '',
      })
    : null
);
const budgetApproveSentence = computed(() => {
  const b = approval.value?.budget;
  if (!b) return null;
  const year = budgetYearLabel(b.fromDate, b.toDate);
  const changes = b.revises
    ? tn('budgets.accountsChange', b.accountsChanging)
    : tn('budgets.accounts', b.accountsChanging);
  return b.revises
    ? t('budgetApproval.confirmRevision', {
        name: b.name,
        year,
        base: b.revises.name,
        changes,
      })
    : t('budgetApproval.confirmNew', { name: b.name, year, changes });
});
/**
 * Task os1 (ga1 FU 1): the page's one stop: every reason it can't go ahead,
 * from the same conditions its separate boxes had, in lib/approvalStop's
 * order. Approve is still offered or withheld by `blockers` alone.
 */
const signedState = computed(() =>
  approval.value ? signedPostingState(approval.value) : 'none'
);
const stopShown = computed(() => {
  const a = approval.value;
  if (!a) return {};
  const s = signedState.value;
  return {
    integrity: a.snapshotValid === false,
    unbalancedDocs: Boolean(imbalance.value),
    // Issue 268: withdrawn is said by its own notice.
    lapsed: Boolean(a.lapsed) && !a.withdrawn,
    waitsForOwner: !a.lapsed && Boolean(a.waitsForOwner),
    vatWrongSide: Boolean(a.vatWrongSide),
    changed:
      (s === 'differs' && Boolean(a.postsDifferently)) ||
      s === 'pricing' ||
      Boolean(a.staleCause),
    closeStale:
      s === 'closing' || (s === 'distribution' && Boolean(a.distributionStale)),
    cantPost: Boolean(cantPostWarning(a, a.cantPost, 'Single')),
    postsToDisabled: Boolean(
      disabledWarning(a, a.postsToDisabled, false)
    ),
  };
});
/** Issue 359: held back by the approval rules: who asks for approval again. */
const rulesNext = computed(() =>
  approval.value
    ? approvalRulesNext(approval.value, !!newerRequest.value)
    : undefined
);
/** Said at the top. A draft made here says it there with its own button. */
const heldAbove = computed(() =>
  Boolean(
    approval.value?.decision && (approval.value.rulesUnverified || rulesNext.value)
  )
);
/** The decide panel's reasons no stop item says (its own words). */
const blockersOnly = computed(() =>
  blockersLeft(
    blockers.value,
    // Issue 215: the server says cantPost of a changed draft only when its
    // cost alone moved: then "can't post" says it (Product/UX).
    { ...stopShown.value, changed: stopShown.value.changed || stopShown.value.cantPost },
    signedNotSaid(signedState.value)
  )
);
const stops = computed(() =>
  stopReasons({
    ...stopShown.value,
    // Only where the decide panel is (undecided, not a viewer's), as its
    // own list is.
    approveBlocked:
      !approval.value?.decision &&
      !reader.value &&
      blockersOnly.value.length > 0,
  })
);
/** core2 r183: an older draft on the other side's VAT template, in words. */
const vatSideWords = computed(() =>
  approval.value?.vatWrongSide
    ? vatSideOwnerWords(
        approval.value.vatWrongSide,
        approval.value.schemaName,
        approval.value.status,
        t
      )
    : ''
);

/**
 * Task fa3 (issue 246; lead's amendment A, Product/UX fa3 S2): before
 * every Approve press, read the depreciation warning again. Changed
 * (appeared, changed, gone, or couldn't be checked): nothing is sent, the
 * note shows the new read, one status line says so and focus moves to it;
 * Approve stays, for a new press. The check time alone never stops it.
 */
const faStatus = ref('');
const faQuiet = ref(false);
/** Only where the server reads one: a submit of a journal entry draft. */
const faCanReread = computed(
  () =>
    approval.value?.action === 'submit' &&
    approval.value.schemaName === 'JournalEntry'
);
/** The line beside the buttons speaks of these. */
const faTitles = () =>
  ['fixedAssetWarning.title', 'fixedAssetWarning.titleBasis'].map((k) => t(k));
async function faReread(): Promise<boolean> {
  const shown = approval.value;
  if (!shown) return true;
  let gate = false;
  const read = await api
    .getApproval(token(), props.id)
    .then((r) => r.approval)
    .catch((err: unknown) => {
      gate = err instanceof ApiError && err.code === ADDRESS_GATE;
      return null;
    });
  // The web address in front answered, not Pacioli: nothing was checked or
  // sent, and the note stays as it was read; its words say what to do.
  if (gate) {
    faStatus.value = t('app.addressGate');
    return false;
  }
  const fresh = warningsOf(
    read ?? { fixedAssetWarningsUnavailable: { code: '' } }
  );
  const kind = changeKind(warningIdentity(shown), warningIdentity(fresh));
  // Task small75: stopped, so all of the page is read again with its mark.
  // Not stopped: the server stops it if another note has changed.
  const was = takeNotes();
  approval.value = kind && read ? read : { ...shown, ...fresh };
  if (kind && read) await sayNotes(was, 'stopped', faTitles());
  if (!kind) {
    faStatus.value = '';
    return true;
  }
  faQuiet.value = true;
  faStatus.value = t(`fixedAssetWarning.changed.${kind}`);
  return false;
}
/** S2: the note's heading; the status line when the note is gone. */
async function faFocus() {
  await nextTick();
  (
    document.querySelector<HTMLElement>(
      '[data-test=fa-warnings-heading], [data-test=fa-warnings-unavailable-heading]'
    ) ?? document.querySelector<HTMLElement>('[data-test=approve-status]')
  )?.focus();
}

/** Issue 268: what it is now, with the form left standing. */
async function rereadNow() {
  approval.value = (await api.getApproval(token(), props.id)).approval;
}
async function withdrawn() {
  stopPolling();
  await load();
  await focusAfter('[data-test=withdrawn]');
}
async function decided(wasReplayed: boolean) {
  faStatus.value = '';
  await load();
  replayed.value = wasReplayed;
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=decision-status]')?.focus();
  watchPosting();
}

/**
 * Task 70b (S2-3): approved, the agent's step next: re-read the approval
 * every few seconds, so the status line says Posted on its own (no Check
 * again), for up to ten minutes, as a batch's page does.
 */
const POLL_MS = 5000;
const POLL_FOR_MS = 10 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | null = null;
let pollUntil = 0;
let polling = false;
function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}
async function checkPosting() {
  if (polling || !approval.value) return;
  polling = true;
  try {
    approval.value = (await api.getApproval(token(), props.id)).approval;
  } catch (err) {
    error.value = handleError(err);
    stopPolling();
  } finally {
    polling = false;
  }
  if (!posting.value) stopPolling();
}
function watchPosting() {
  stopPolling();
  if (!posting.value) return;
  pollUntil = Date.now() + POLL_FOR_MS;
  timer = setInterval(() => {
    if (Date.now() > pollUntil) return stopPolling();
    if (!document.hidden) {
      void checkPosting();
      void checkBuild();
    }
  }, POLL_MS);
}
onUnmounted(stopPolling);

/**
 * #11: approved, not posted, drafted in the UI: posted from here (the core's
 * post route and posting gate), by the signed-in person.
 */
/**
 * #95: a viewer's sign-in reads the request and changes nothing: no
 * decide panel, Post or Ask again (absent, not disabled).
 */
const reader = computed(() => session.role === 'viewer');
const ownPost = computed(() => {
  const a = approval.value;
  return Boolean(
    !reader.value &&
      // Issue 360: a person's own device only decides.
      !session.device &&
      a?.draftedBy &&
      // r36: it would be refused at posting (SignedPosting says why).
      !a.postsDifferently &&
      // r39: an unused approval authorises nothing.
      a.effectiveStatus !== 'unused' &&
      // #87: nor one decided under a key today's can't check.
      a.effectiveStatus !== 'unverifiable' &&
      // Issue 359: nor what the approval rules hold back.
      !a.rulesNotMet &&
      !a.rulesUnverified &&
      a.action === 'submit' &&
      a.decision?.decision === 'approve' &&
      !a.posted &&
      !isLapsed(a)
  );
});
const postingOwn = ref(false);
const postError = ref('');

async function postOwn() {
  const a = approval.value;
  if (!a) return;
  postingOwn.value = true;
  postError.value = '';
  try {
    await api.postApproval(token(), a.id, session.name);
    await load();
    notice.value = t('own.postedHere', { name: a.name });
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=notice]')?.focus();
  } catch (err) {
    postError.value =
      ownRefusal(err)
        ? refusalText(err, 'own.failed', t)
        : handleError(err);
    // Issue 359: the rules changed since the page was read: read again, it
    // says so itself and offers the way on.
    if (err instanceof ApiError && rulesRefusal(err, '')) {
      await load();
      if (ownAgain.value) {
        postError.value = '';
        void focusAfter('[data-test="own-request-again"]');
      }
    }
  } finally {
    postingOwn.value = false;
  }
}

/**
 * #87 (verifier-2 r117 note 2): drafted here and approved under an approver
 * key replaced since: asked for again from here (ownAgainKey: and why else).
 */
const ownAgain = computed(() =>
  approval.value && !reader.value && !session.device
    ? ownAgainKey(approval.value)
    : null
);
const askingAgain = ref(false);
const askAgainError = ref('');
const askedAgain = ref<Approval | null>(null);
/**
 * #87 S3-4 (Product/UX r168): the newer request for this document, asked
 * for here just now or before (the server's askedAgainAs): linked in the
 * place of the button.
 */
const newerRequest = computed(
  () => askedAgain.value?.id ?? approval.value?.askedAgainAs ?? null
);
/** #87 (Product/UX r168): who asked again, for whose draft, after which. */
const askedAgainText = computed(() => {
  const g = approval.value?.askedAgain;
  return g ? askedAgainWords(g, t, when) : '';
});

async function requestOwnAgain() {
  const a = approval.value;
  if (!a?.draftedBy) return;
  askingAgain.value = true;
  askAgainError.value = '';
  try {
    // #87 (verifier-2 r118): the draft's maker, not whoever asks.
    askedAgain.value = (
      await api.requestApproval(
        token(),
        requestAgainBody({ ...a, draftedBy: a.draftedBy }, session.name)
      )
    ).approval;
    // S3-4: focus goes to the line that says so, not the page body.
    void focusAfter('[data-test="own-requested-again"]');
  } catch (err) {
    askAgainError.value =
      ownRefusal(err)
        ? refusalText(err, 'own.requestFailed', t)
        : handleError(err);
  } finally {
    askingAgain.value = false;
  }
}

/**
 * Issue 416: an approved payment that posting refuses, as it pays more than
 * is owed now: something settled the invoice, or an update put its amount
 * right.
 */
const paysTooMuch = computed(() => {
  const a = approval.value;
  return Boolean(
    a?.schemaName === 'Payment' &&
      a.action === 'submit' &&
      a.effectiveStatus === 'approved' &&
      a.settles?.some((s) => s.overpayment && !s.isReturn)
  );
});

/** v0.4.100: approved, and refused at the last try to post or cancel it. */
const refusedLast = computed(() =>
  approval.value ? refusedNow(approval.value) : []
);

/**
 * Approved, not done yet: the agent's step is still to come, so the page
 * polls (the status line's words are AfterDecision's; v2, verifier note 5).
 */
const posting = computed(() => {
  const a = approval.value;
  if (!a || a.draftedBy) return false;
  // r36: posting would be refused: no "the agent posts it next".
  if (a.postsDifferently || paysTooMuch.value) return false;
  return Boolean(
    postingNotice({
      decision: a.decision,
      posted: a.posted ? 1 : 0,
      documents: 1,
      effectiveStatus: a.effectiveStatus,
      lapsed: a.lapsed,
      rulesNotMet: a.rulesNotMet,
      rulesUnverified: a.rulesUnverified,
      overruled: a.overruled,
    })
  );
});

/** v2 (Product/UX S2): where a cancel request stands; null for any other. */
const cancelStands = computed(() => {
  const a = approval.value;
  return a?.action === 'cancel' ? cancelState(a) : null;
});
/** S4 7: a done cancel's badge reads Cancelled, not Posted. */
const badgeEffective = computed(() =>
  cancelStands.value === 'cancelled'
    ? 'cancelled'
    : approval.value?.effectiveStatus
);
/** S4 1: the one-tap reasons for this request. */
const quickReasons = computed(() =>
  quickApproveFor({
    approveOffered: blockers.value.length === 0,
    moneyMoved: approval.value?.schemaName === 'Payment',
  })
);

const route = useRoute();
onMounted(async () => {
  await load();
  watchPosting();
  // Task small75: sent here to read what stands beside it.
  if (route.query.at === 'notes') await focusFirstNote();
});
/** Opened in a tab before: decided or lapsed since. */
const nowIs = ref('');
useLookAgain(
  () => approval.value,
  () =>
    Boolean(approval.value) &&
    (!approval.value?.decision || Boolean(posting.value)),
  async () => {
    try {
      const fresh = (await api.getApproval(token(), props.id)).approval;
      if (JSON.stringify(fresh) === JSON.stringify(approval.value)) return;
      const lines = await fetchEntered(fresh);
      return () => {
        nowIs.value = changedWords(approval.value, fresh);
        const was = takeNotes();
        approval.value = fresh;
        entered.value = lines;
        watchPosting();
        void sayNotes(was, 'seen');
      };
    } catch (err) {
      // What was read stays; the next return asks again.
      handleError(err);
    }
  }
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
/**
 * Task ga1 (Product/UX ga1 1): back where it was opened from (a document's
 * History, the inbox on its tab and page), else Approvals.
 */
const { back } = useBackLink(() => ({ to: '/approvals', label: t('app.back') }));
/** Task ga1: loading, failed (nothing read yet), or the request. */
const block = computed(() => recordState(Boolean(approval.value), error.value));
/** The document by its kind and number: "Credit note SINV-1002". */
const documentName = (a: Approval) =>
  `${typeName(a.schemaName, contentOf(a.snapshot))} ${a.name}`;
usePageTitle(() => (approval.value ? documentName(approval.value) : null));

/** Issue 378: the documents whose exchange rate to check first. */
/** Issue 460: above the decision, that the bill's goods may be in already. */
const billCameIn = computed(() => {
  const a = approval.value;
  return a?.vatInCost
    ? cameInAbove([{ ...a.vatInCost, name: a.name }], false, t)
    : '';
});
/** Issue 319: what to do before a return is approved, above the decision. */
const stillSpread = computed(() =>
  stillSpreadAbove(
    approval.value?.returnedMonths,
    approval.value ? documentName(approval.value) : '',
    t
  )
);
const ratesAbove = computed(
  () => approval.value && rateAbove([approval.value], t)
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4">
    <p class="sr-only" role="status" data-test="looked-again">{{ nowIs }}</p>
    <!-- Task ga1 (G3 area 1, issue 131): the Document template. The title
         is the request's id from the address, so it shows while loading. -->
    <PageHeader
      :title="t('single.title', { id: approval?.id ?? id })"
      :back="back"
    >
      <template v-if="approval" #status>
        <StatusBadge
          :status="approval.status"
          :effective-status="badgeEffective"
          :asked-again-as="newerRequest"
          :out-of-date="approvalOutOfDate(approval)"
          :overruled="!!approval.overruled && approval.action === 'cancel'"
          :wont-post="approvalWontPost(approval)"
          :withdrawn="withdrawnAs(approval)"
          :budget="approval.schemaName === 'Budget'"
          :customs="customsPapers && approval.action === 'confirm'"
        />{{ ' '
        }}<Badge
          v-if="approval.action === 'cancel'"
          variant="danger"
          data-test="action-cancel"
        >
          {{ t('action.cancelRequest') }}
        </Badge>
        <!-- Issue 233 round 2: a budget's approval makes it official. -->
        <Badge
          v-else-if="approval.schemaName === 'Budget'"
          variant="info"
          data-test="action-budget"
        >
          {{ t('budgetApproval.badge') }}
        </Badge>
        <!-- Issue 403: customs papers are confirmed, and post nothing. -->
        <Badge
          v-else-if="customsPapers"
          variant="info"
          data-test="action-customs"
        >
          {{ t('customsApproval.badge') }}
        </Badge>
        <Badge
          v-else-if="approval.action === 'confirm'"
          variant="info"
          data-test="action-confirm"
        >
          {{ t('action.confirm') }}
        </Badge>
      </template>
    </PageHeader>
    <!-- A read again after a decision that failed: the request stays. -->
    <Alert v-if="error && approval" tone="error">{{ errorWords(error) }}</Alert>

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
      <div v-if="approval" class="space-y-4">
        <!-- Issue 359 (Product/UX): on a phone the rules' card is far below. -->
        <RulesOnRequest
          v-if="heldAbove"
          :view="approval"
          :next="rulesNext"
          decided
          top
        />
        <!-- Issue 268: a person withdrew it, or it was asked for after that. -->
        <WithdrawnNotice
          v-if="approval.withdrawn"
          :withdrawn="approval.withdrawn"
          :action="approval.action"
        />
        <MoneyLater
          v-if="approval.moneyLater"
          :id="props.id"
          :asked="approval.moneyLater"
          :currency="companyCurrency"
          :reread="rereadNow"
        />
        <AfterWithdrawal
          v-if="approval.afterWithdrawal || approval.withdrawnNearby"
          :after="approval.afterWithdrawal"
          :nearby="approval.withdrawnNearby"
          :requested-at="approval.requestedAt"
        />
        <!-- Issues 328, 383: approved, but a rejection counts instead. -->
        <Notice
          v-if="approval.overruled && !approval.withdrawn"
          level="attention"
          data-test="cancel-overruled"
          >{{
            overruledWords(
              approval.overruled,
              t,
              newerRequest,
              approval.action !== 'cancel'
            )
          }}
          <router-link
            v-if="approval.action !== 'cancel'"
            :to="{ name: 'detail', params: { id: approval.overruled.by } }"
            class="link"
            data-test="overruled-by"
            >{{
              t('rejectedBefore.see', { id: approval.overruled.by })
            }}</router-link
          ></Notice
        >
        <!-- v0.4.100: approved, tried and refused: why nothing happened. -->
        <RefusedLast
          v-if="refusedLast.length"
          :refusals="refusedLast"
          :cancel="approval.action === 'cancel'"
          :by-agent="!approval.draftedBy"
        />
        <!-- Task os1 (ga1 FU 1): one stop, every reason, most serious
           first (lib/approvalStop); each reason's words as its own box had
           them. -->
        <ApprovalStop :reasons="stops">
          <template #reason="{ id: r }">
            <p v-if="r === 'integrity'" data-test="integrity-bad">
              <strong>{{ t('single.integrityBad') }}</strong>
            </p>
            <div
              v-else-if="r === 'unbalancedDocs' && imbalance"
              data-test="doc-unbalanced"
            >
              <strong>{{
                t('doc.unbalanced', {
                  debit: amt(imbalance.debit),
                  credit: amt(imbalance.credit),
                })
              }}</strong>
              <span v-if="imbalance.cause" class="block mt-1">{{
                imbalance.cause
              }}</span>
            </div>
            <LapsedNote
              v-else-if="r === 'lapsed'"
              :lapsed="approval.lapsed"
              :refusals="approval.submitRefusals ?? []"
              :again="newerRequest ? null : approvalAgainVia(approval)"
            />
            <!-- Issue 414 (339177b3's S3-3): whom it waits for, and how. -->
            <p
              v-else-if="r === 'waitsForOwner' && approval.waitsForOwner"
              data-test="waits-for-owner"
              :data-why="approval.waitsForOwner.why"
            >
              {{
                t(`approval.waitsForOwner.${waitsWordsKey(approval.waitsForOwner)}`, {
                  approver:
                    approval.waitsForOwner.approver ?? t('approval.anApprover'),
                })
              }}
            </p>
            <!-- core2 r183 (Product/UX words-core2-r183, words-vatws): an
               older draft on the other side's VAT template: what's wrong and
               the way out, in the reader's words; Approve is withheld
               (blockers). -->
            <p v-else-if="r === 'vatWrongSide'" data-test="vat-wrong-side">
              {{ vatSideWords }}
            </p>
            <!-- Issue 354: nobody edited it: say what moved. -->
            <StaleCauseNote
              v-else-if="r === 'changed' && approval.staleCause"
              :cause="approval.staleCause"
              :dates="approval.staleDates"
              :exemption="approval.staleExemption"
              :customer="approval.staleCustomer"
              :left="approval.staleLeft"
              :rest="approval.staleRest"
            />
            <SignedPostingStop
              v-else-if="r === 'changed' || r === 'closeStale'"
              :approval="approval"
            />
            <!-- Issue 215: why it can't post now; Reject and Post stay. -->
            <CantPostNow
              v-else-if="r === 'cantPost'"
              :record="approval"
              :items="approval.cantPost"
            />
            <!-- r52 (agent-dev r59, master 4ca54636): the single approval's
               postsToDisabled, as on a batch (r45): by its effective state;
               Post stays. -->
            <PostsToDisabled
              v-else-if="r === 'postsToDisabled'"
              :record="approval"
              :items="approval.postsToDisabled"
            />
            <div v-else-if="r === 'approveBlocked'" data-test="stop-blockers">
              <p class="font-semibold">{{ t('decide.blocked') }}</p>
              <ul class="list-disc pl-5">
                <li v-for="b in blockersOnly" :key="b">{{ t(b) }}</li>
              </ul>
            </div>
          </template>
        </ApprovalStop>
        <!-- r39: approved, never used: it authorises nothing now. -->
        <Alert v-if="unused" tone="info" data-test="unused">
          {{ t(unused.key, { document: unusedDoc, by: unused.by ?? '' }) }}
          {{ ' ' }}{{ t('unused.nothing') }}
          <template v-if="unused.by">
            {{ ' ' }}
            <router-link
              class="link"
              :to="{ name: 'detail', params: { id: unused.by } }"
              data-test="unused-by"
              >{{ t('unused.open', { id: unused.by }) }}</router-link
            >
          </template>
        </Alert>

        <Alert v-if="notice" tone="ok" tabindex="-1" data-test="notice">{{
          notice
        }}</Alert>
        <Alert v-if="ownPost" tone="info" data-test="own-post">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ t('own.readyToPost') }}</span>
            <Button
              size="sm"
              :loading="postingOwn"
              data-test="own-post-send"
              @click="postOwn"
            >
              {{ t('own.postNow') }}
            </Button>
          </div>
        </Alert>
        <Alert v-if="askedAgainText" tone="info" data-test="asked-again-by">{{
          askedAgainText
        }}</Alert>
        <Alert
          v-if="ownAgain && !newerRequest"
          tone="warn"
          tabindex="-1"
          data-test="own-request-again"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ t(ownAgain) }}</span>
            <Button
              size="sm"
              :loading="askingAgain"
              data-test="own-request-again-send"
              @click="requestOwnAgain"
            >
              {{ t('own.requestAgain') }}
            </Button>
          </div>
        </Alert>
        <Alert
          v-if="newerRequest"
          :tone="askedAgain ? 'ok' : 'info'"
          tabindex="-1"
          data-test="own-requested-again"
        >
          {{ t('own.requestedAgain') }}
          <RouterLink
            :to="{ name: 'detail', params: { id: newerRequest } }"
            class="underline"
            data-test="own-requested-again-link"
            >{{ newerRequest }}</RouterLink
          >
        </Alert>
        <Alert
          v-if="askAgainError"
          tone="error"
          data-test="own-request-again-error"
          >{{ askAgainError }}</Alert
        >
        <Alert v-if="postError" tone="error" data-test="own-post-error">{{
          postError
        }}</Alert>

        <!-- Task 70b (#70): summary, document, what posts, Verification; the
           decision beside them (ReviewLayout, as a batch's page). -->
        <ReviewLayout fit="content">
          <Card class="p-4 sm:p-6 space-y-2" data-test="review-summary">
            <p class="text-lg font-medium">
              {{ typeName(approval.schemaName, contentOf(approval.snapshot)) }}
              <span class="id whitespace-nowrap">{{ approval.name }}</span>
            </p>
            <!-- v2 (Product/UX S3 5): a cancel's words are its panel's. ui
               r185 (Product/UX's v0.4.16 check): an out-of-date close
               can't be approved, so no "Approving posts …" line. Issue 383:
               nor an approval that a later rejection took back. -->
            <p
              v-if="
                approval.action !== 'cancel' &&
                !approvalOutOfDate(approval) &&
                !approval.vatWrongSide &&
                !approval.overruled
              "
              class="font-medium"
              data-test="approving-posts"
            >
              {{
                approval.schemaName === 'Budget'
                  ? t('doc.confirmBudget')
                  : customsPapers
                  ? t('customsApproval.approving')
                  : approval.action === 'confirm'
                  ? t('doc.confirm')
                  : t('doc.post')
              }}
            </p>
            <p class="text-text-muted" data-test="requested">
              {{
                t('batch.requested', {
                  who: approval.requestedBy,
                  at: when(approval.requestedAt),
                })
              }}
            </p>
            <p
              v-if="approval.draftedBy"
              class="font-medium"
              data-test="drafted-by"
            >
              {{ t('own.draftedBy', { name: approval.draftedBy }) }}
            </p>
            <p
              v-if="draftedFor"
              class="text-text-muted"
              :data-for="approval.draftedFor ?? ''"
              data-test="drafted-for"
            >
              {{ t(draftedFor.key, draftedFor.params) }}
            </p>
            <p class="break-words">
              <span class="text-text-muted"
                >{{
                  t(approval.draftedBy ? 'own.reasonLabel' : 'batch.reason')
                }}:</span
              >
              {{ approval.requestReason }}
            </p>
            <!-- #70 S2-5: a cancel: the danger panel and the replacement. -->
            <CancelCompare
              v-if="cancelStands && approval.cancels"
              :cancels="approval.cancels"
              :replacement="approval.replacement ?? null"
              :state="cancelStands"
              :waiting="!approval.decision && approval.status === 'pending'"
            />
          </Card>

          <!-- Issues 328, 383: who rejected it before, and why. -->
          <RejectedBefore
            v-if="approval.rejectedBefore"
            :rejected="approval.rejectedBefore"
            :draft="approval.action !== 'cancel'"
          />

          <Card class="p-4 sm:p-6 space-y-3" data-test="review-documents">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-semibold text-lg">{{ t('review.documents') }}</h2>
            </div>
            <div
              class="flex flex-wrap items-center gap-x-3 gap-y-1"
              data-test="review-doc"
            >
              <span class="font-medium"
                >{{
                  typeName(approval.schemaName, contentOf(approval.snapshot))
                }}
                <router-link
                  class="link id whitespace-nowrap"
                  :to="{
                    name: 'document',
                    params: {
                      schemaName: approval.schemaName,
                      name: approval.name,
                    },
                  }"
                  data-test="doc-number"
                  >{{ approval.name }}</router-link
                ></span
              >
              <span
                v-if="facts?.date"
                class="whitespace-nowrap text-text-muted tnum"
                data-test="doc-date"
                >{{ day(facts.date) }}</span
              >
              <span
                v-if="facts?.party"
                class="min-w-0 break-words"
                data-test="doc-party"
                >{{ facts.party }}</span
              >
              <span
                v-if="facts?.amount"
                class="ml-auto num font-medium"
                :class="facts.payment ? '' : 'whitespace-nowrap'"
                data-test="doc-amount"
                ><PaymentMoney
                  v-if="facts.payment"
                  :payment="facts.payment"
                  :currency="facts.currency"
                /><template v-else
                  ><span
                    v-if="facts.supplierCredit"
                    class="font-normal text-text-muted"
                    data-test="supplier-credit"
                    >{{ t('summary.supplierCredit') }}{{ ' ' }}</span
                  >{{ facts.amount }}</template
                ></span
              >
              <Button
                variant="link"
                size="sm"
                :aria-expanded="linesOpen"
                data-test="doc-toggle"
                @click="linesOpen = !linesOpen"
                >{{
                  linesOpen ? t('review.hideLines') : t('review.showLines')
                }}</Button
              >
            </div>
            <!-- #70 B: a payment's invoices, owed now and after. -->
            <PaymentSettlesCard
              v-if="approval.settles?.length"
              :settles="approval.settles"
              :written-off="hasWriteOff(approval.snapshot)"
              :approved="paysTooMuch"
            />
            <!-- Issue 317: other refunds that could be this one, read live. -->
            <RefundCheckNote
              v-if="approval.refundChecks?.length"
              :checks="approval.refundChecks"
              :currency="companyCurrency"
            />
            <!-- ui r172 (core2 r169, #90 P5): a release, what it does. -->
            <RestrictionReleaseCard
              v-if="approval.restrictionRelease"
              :release="approval.restrictionRelease"
              :currency="companyCurrency"
            />
            <!-- ui r184 (issue 104 P2): a transfer between the association's funds. -->
            <FundTransferCard
              v-if="approval.fundTransfer"
              :transfer="approval.fundTransfer"
              :currency="companyCurrency"
            />
            <!-- Issue 201: the loyalty points a return gives back. -->
            <PointsBackCard
              v-if="approval.pointsBack"
              :back="approval.pointsBack"
              :total="contentOf(approval.snapshot).grandTotal"
              :currency="companyCurrency"
              :cancels="approval.action === 'cancel'"
              :settled="Boolean(approval.decision || approval.posted)"
            />
            <!-- Issue 197: points it earned that later sales used. -->
            <PointsSpentCard
              v-if="approval.pointsSpent"
              :spent="approval.pointsSpent"
              :currency="companyCurrency"
              :cancels="approval.action === 'cancel'"
            />
            <!-- Issue 208: goods out at a cost of 0, and why. -->
            <CostsNothingNote
              v-if="approval.costsNothing"
              :rows="approval.costsNothing"
              :content="contentOf(approval.snapshot)"
              :currency="companyCurrency"
            />
            <!-- Issue 440: what can stay on the cost of goods sold;
                 of other sales only, it has a title, and folds. -->
            <RestStaysNotice
              v-if="approval.restStays"
              :rests="approval.restStays"
              :folds="!!approval.restStays.title"
            />
            <!-- The same beside the cancel of a stock issue or production. -->
            <RestStaysNotice
              v-if="approval.usedStays"
              :rests="approval.usedStays"
              :title="t('usedStays.title')"
              folds
              data-test="used-stays"
            />
            <!-- Issue 281: later documents this cancel leaves at their cost;
                 after a warning of the two above (issue 440). -->
            <KeepsCostNote
              v-if="approval.keepsCost"
              :rows="approval.keepsCost"
              :count="approval.keepsCostCount"
              :off="approval.keepsCostOff"
              :schema-name="approval.schemaName"
              :name="approval.name"
              :currency="companyCurrency"
              :cancelled-at="approval.keepsCostAt"
              :folds="!!(approval.restStays || approval.usedStays)"
            />
            <!-- Issue 221: why a purchase invoice posts to stock and 632. -->
            <ReceiptDiscountNote
              v-if="approval.receiptDiscount"
              :discount="approval.receiptDiscount"
              :currency="companyCurrency"
            />
            <!-- An invoice of a closed order, or its cancel. -->
            <RestStaysNotice
              v-if="approval.closedOrder"
              :rests="approval.closedOrder"
              :title="t(`closedOrder.${approval.closedOrder.kind}`)"
              data-test="closed-order"
            />
            <!-- Issue 489: a return that posts another amount than its prices. -->
            <ReturnPriceNote
              v-if="approval.returnPrice"
              :rows="approval.returnPrice"
              :currency="companyCurrency"
            />
            <!-- Issue 478: dated before a goods return in the books. -->
            <BeforeReturnNote
              v-if="approval.beforeReturn"
              :rows="approval.beforeReturn"
            />
            <!-- Issue 404: goods sent back at average cost. -->
            <AverageRestNote
              v-if="approval.averageRest"
              :rests="approval.averageRest"
              :currency="companyCurrency"
            />
            <!-- Issue 256: a tax Pacioli chose, for the approver to check. -->
            <TaxChosenNote
              :chosen="approval.taxChosen"
              :schema-name="approval.schemaName"
            />
            <!-- Issue 237: a possible duplicate; a warning, approve stays. -->
            <ControlFindingsNote
              v-if="
                (approval.controlFindings ?? []).length ||
                (approval.controlFindingsDismissed ?? []).length ||
                unavailableHere
              "
              :findings="shownFindings(approval.controlFindings)"
              :others="otherFindings(approval.controlFindings)"
              :dismissed="approval.controlFindingsDismissed ?? []"
              :findings-link="findingsLink"
              :unavailable="unavailableHere"
              :statement="statementLink"
            />
            <!-- Task fa3 (issue 246; Product/UX fa3): depreciation this
               draft may book twice, read live; Approve reads it again. -->
            <FixedAssetWarningsNote
              :warnings="approval.fixedAssetWarnings"
              :checked-at="approval.fixedAssetWarningsCheckedAt"
              :unavailable="Boolean(approval.fixedAssetWarningsUnavailable)"
              :currency="companyCurrency"
              :quiet="faQuiet"
              context="approval"
            />
            <!-- Issue 326: dated before a bill that was entered earlier. -->
            <BeforeItsBillNotice
              v-if="
                approval.beforeItsBill &&
                approval.decision?.decision !== 'reject'
              "
              :bills="approval.beforeItsBill"
            />
            <!-- Issue 258: 8 % VAT after that rate ended. Approve stays. -->
            <VatCutNotice v-if="approval.vatCut" :cut="approval.vatCut" />
            <!-- Lines without tax whose item has one now; also once approved,
                 until it is posted. -->
            <ItemTaxNowNotice
              v-if="
                approval.itemTaxNow &&
                approval.decision?.decision !== 'reject'
              "
              :notes="[approval.itemTaxNow]"
            />
            <!-- Issue 462: maybe fuel, on a sale from 1 January 2027. -->
            <FuelNotice
              v-if="approval.vatNotDeclared"
              :notes="[approval.vatNotDeclared]"
            />
            <!-- Issue 264: goods that left at 8 %, on lines at 10 %. -->
            <VatCutNotice
              v-if="approval.vatCutLeft"
              :left="approval.vatCutLeft"
              context="approval"
            />
            <!-- Issue 330: VAT a sale kept from a cancelled bill. -->
            <KeptVatNotice
              v-if="approval.keptVat"
              :notes="[approval.keptVat]"
            />
            <!-- Issue 422: free goods that the bill leaves out. -->
            <FreeGoodsNotice
              v-if="approval.freeGoods"
              :notes="[approval.freeGoods]"
            />
            <!-- Issue 460: at another price than its goods receipt. -->
            <OtherPriceNotice
              v-if="approval.otherPrice"
              :notes="[approval.otherPrice]"
            />
            <!-- Issue 474: a bill of the same order has these goods. -->
            <OtherPriceNotice
              v-if="approval.orderVat"
              :order-vats="[approval.orderVat]"
            />
            <!-- Issue 298: VAT on a foreign contractor's bill. -->
            <ContractorVatNotice
              v-if="approval.contractorVat"
              :notes="[approval.contractorVat]"
            />
            <!-- Issue 407: its customer's sales tax exemption is another now. -->
            <ExemptionMovedNotice
              v-if="approval.exemptionMoved"
              :notes="[approval.exemptionMoved]"
            />
            <!-- Issue 407: its lines without their item's usual tax. -->
            <TaxLeftOutNotice
              v-if="approval.taxLeftOut"
              :notes="[approval.taxLeftOut]"
              :decided="!!approval.decision"
            />
            <!-- Issue 407: its lines with sales tax, though it is exempt. -->
            <TaxLeftOutNotice
              v-if="!approval.decision && approval.exemptTaxed"
              :notes="[approval.exemptTaxed]"
              taxed
            />
            <!-- Task small75: with its invoice's date, as nobody gave one. -->
            <DatedAsInvoiceNote
              v-if="!approval.decision && approval.datedAsInvoice"
              :notes="[approval.datedAsInvoice]"
            />
            <!-- Issue 405: its goods may be invoiced or shipped already. -->
            <MaybeTwiceNotice
              v-if="approval.maybeTwice"
              :notes="[approval.maybeTwice]"
            />
            <!-- Issue 472: units that a credit or debit note took off. -->
            <CreditedUnitsNotice
              v-if="approval.creditedBeforeSent"
              :notes="[approval.creditedBeforeSent]"
            />
            <!-- Goods of its shipment that aren't on the invoice. -->
            <LeavesOutNotice
              v-if="approval.leavesOut"
              :notes="[approval.leavesOut]"
            />
            <!-- More of them than the whole order has left to invoice. -->
            <MoreThanLeftNotice
              v-if="approval.moreThanLeft"
              :notes="[approval.moreThanLeft]"
            />
            <!-- Issue 258: a recurring sale's period billed by hand too. -->
            <BilledTwiceNotice
              v-if="approval.billedTwice"
              :notes="[approval.billedTwice]"
            />
            <!-- Issue 343: units a debit note took off, billed again. -->
            <BilledAgainNotice
              v-if="approval.billedAgain"
              :notes="[approval.billedAgain]"
            />
            <!-- Issue 364: goods that go back, or went back before it. -->
            <GoodsBackNotice
              v-if="approval.goodsBack"
              :notes="[approval.goodsBack]"
            />
            <!-- Issue 382: a foreign contractor's tax on goods. -->
            <FctGoodsNotice
              v-if="approval.fctGoods"
              :notes="[approval.fctGoods]"
              :currency="companyCurrency"
            />
            <!-- Issue 384: what a return gives back beside what was charged. -->
            <ReturnNotice
              v-if="approval.returnNote"
              :notes="[approval.returnNote]"
            />
            <!-- Issue 319: costs paid in advance, and their months. -->
            <PaidInAdvanceNotice
              v-if="
                approval.prepaidLines ||
                approval.deferredLines ||
                approval.allocationMonths ||
                approval.returnedMonths
              "
              :lines="approval.prepaidLines"
              :income="approval.deferredLines"
              :months="approval.allocationMonths"
              :returned="approval.returnedMonths"
            />
            <!-- Issue 287: a bill's VAT that is part of the cost. -->
            <VatInCostNotice
              v-if="approval.vatInCost"
              :notes="[approval.vatInCost]"
              :status="approval.status"
              :currency="companyCurrency"
              context="approval"
            />
            <!-- Issue 287: VAT on 133 this company can't deduct. -->
            <VatNotDeductedNotice
              v-if="approval.vatNotDeducted"
              :notes="[approval.vatNotDeducted]"
              :status="approval.status"
              :currency="companyCurrency"
              context="approval"
            />
            <!-- Issue 321: VAT on a sale, though it is paid on revenue. -->
            <VatOnDirectSaleNotice
              v-if="approval.vatOnDirectSale"
              :notes="[approval.vatOnDirectSale]"
              :status="approval.status"
              :currency="companyCurrency"
              context="approval"
            />
            <!-- Task vn12 (issue 116): another opening entry exists, or its
               stock was received by item too. Approve stays. -->
            <OpeningBesideNotice
              v-if="approval.openingBeside"
              :beside="approval.openingBeside"
              :currency="companyCurrency"
              :reader="reader"
            />
            <!-- Issue 265: a cooperative's distribution, its split to be
               checked by an accountant first. Approve stays. -->
            <DistributionSplitNotice
              v-if="
                approval.distributionSplit &&
                !approval.distributionSplit.outOfDate
              "
              context="approval"
              :year="approval.distributionSplit.fiscalYear"
              :not-separable="approval.distributionSplit.notSeparable"
              :approved="approval.status === 'approved'"
              :reader="reader"
            />
            <!-- Issue 265: a sale with a member, and the written agreement
               it counts under, or that there is none. Approve stays. -->
            <MemberAgreementNotice
              v-if="approval.memberAgreement"
              v-bind="approval.memberAgreement"
            />
            <!-- Issue 120 SG9a part 2: a Singapore sale's SRCA-S lines at
               S$10,000 or less (the view's, display only): beside its lines;
               the owner's step only for those who approve; Approve stays. -->
            <Notice
              v-if="approval.customerAccountingNotOverThreshold"
              level="attention"
              :title="t('review.caNotOverThreshold.title')"
              data-test="ca-not-over-threshold"
            >
              <p data-test="ca-not-over-threshold-fact">
                {{
                  t('review.caNotOverThreshold.factOption', {
                    value: amt(
                      approval.customerAccountingNotOverThreshold.value,
                      'SGD'
                    ),
                  })
                }}
              </p>
              <p v-if="!reader" data-test="ca-not-over-threshold-step">
                {{ t('review.caNotOverThreshold.step') }}
              </p>
            </Notice>
            <CustomsOfEntry
              v-if="approval.forCustoms"
              :papers="approval.forCustoms"
            />
            <template v-if="linesOpen">
              <!-- #53: an order's confirmation: the order as signed, its total
                 against the threshold; it posts nothing. -->
              <!-- Issue 233 round 2: a budget's card (what changes). -->
              <BudgetConfirmCard
                v-if="approval.schemaName === 'Budget' && approval.budget"
                :approval="approval"
              />
              <CustomsConfirmCard
                v-else-if="customsPapers && approval.customs"
                :approval="approval"
              />
              <OrderConfirmCard
                v-else-if="approval.action === 'confirm'"
                :approval="approval"
                :threshold="threshold"
                :company-currency="companyCurrency"
              />
              <!-- S3-1: the ledger lines once: as signed (What posts to the
                 ledger), else derived here. -->
              <DocumentContent
                v-else
                :snapshot="approval.snapshot"
                :warning="null"
                :entered="entered"
                :tax-rates="approval.taxRates"
                :after-tax-discount="approval.afterTaxDiscount"
                :tax-chosen="approval.taxChosen"
                :asked-dates="approval.staleDates"
                :asked-exemption="approval.staleExemption"
                :lines="!approval.posting?.length"
                :cancel-note="false"
                entered-on-approval
                on-approval
              >
                <!-- #96 (Product/UX r175 S3 1): just under the Remark it points
                   to; outside what is signed. -->
                <template #after-fields>
                  <ClaimReceiptsNote :claim="approval.claimReceipts" />
                </template>
              </DocumentContent>
            </template>
            <!-- Issue 318: the bank's amount and the rate, as signed. -->
            <ForeignLinesNote
              v-if="approval.foreignLines"
              :lines="approval.foreignLines"
              :currency="companyCurrency"
              :state="
                foreignLinesState(
                  approval.effectiveStatus ?? approval.status,
                  Boolean(approval.posted),
                  Boolean(approval.cantPost?.length)
                )
              "
              :cancel="approval.action === 'cancel'"
            />
            <!-- Issue 378: its rate beside the books', before the decision. -->
            <RateCheckNote
              v-if="approval.rateCheck || approval.rateCheckUnavailable"
              :rates="approval.rateCheck ?? []"
              :unavailable="approval.rateCheckUnavailable"
              :currency="companyCurrency"
            />
            <!-- Issue 231: what the entry is related to; the rows this
               approval signs are marked, the others said not to be. -->
            <RelatedRecords
              v-if="relRows.length || relHint"
              :rows="relRows"
              :reader="reader"
              :hint="relHint"
              :boxed="false"
              approval
            />
            <!-- #36: the files the draft was made from; part of what is
               approved when the snapshot signed them. -->
            <SourceFiles
              v-if="SOURCE_DOCUMENTS.includes(approval.schemaName)"
              :schema-name="approval.schemaName"
              :name="approval.name"
              :signed="signedSources(approval.snapshot)"
              on-approval
            />
          </Card>

          <!-- r36: what it posts, as signed; checked against the draft now. -->
          <div class="space-y-4" data-test="review-posts">
            <p v-if="distributionYear" data-test="distribution-link">
              <router-link
                class="link"
                :to="{
                  name: 'income-distribution',
                  query: { year: distributionYear },
                }"
                >{{
                  t('dist.approval.link', { year: distributionYear })
                }}</router-link
              >
            </p>
            <SignedPosting :approval="approval" />
            <!-- issue 101 part 3 (Product/UX r203b S3-2): a shareholder
               distribution's checks, under the ledger rows. -->
            <DistributionChecks
              v-if="otherChecks.length"
              :checks="otherChecks"
              :currency="companyCurrency"
            />
            <!-- task k113 (issue 113 C7): a cooperative's checks, in the same
               display-only column, under the ledger rows. -->
            <CoopChecks
              v-if="coopChecks.length"
              :checks="coopChecks"
              :currency="companyCurrency"
            />
          </div>

          <!-- S3-2: the hash, the checks and the signature, out of the flow. -->
          <VerificationDetails :mismatch="mismatch">
            <dl class="space-y-1">
              <div class="flex gap-2 min-w-0">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('single.hash') }}:
                </dt>
                <dd
                  class="mono text-sm min-w-0 break-all"
                  data-test="content-hash"
                >
                  {{ approval.contentHash }}
                </dd>
              </div>
              <div
                v-if="approval.snapshotValid !== false"
                class="text-status-success-fg"
              >
                ✓ {{ t('single.integrityOk') }}
              </div>
              <!-- r39: not for an unused approval (it is not live). -->
              <div
                v-if="
                  (approval.status === 'pending' ||
                    approval.status === 'approved') &&
                  approval.effectiveStatus !== 'unused'
                "
                class="flex gap-2"
                data-test="current-check"
              >
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('single.current') }}:
                </dt>
                <dd
                  v-if="approval.documentStatus === null"
                  class="text-status-danger-fg font-semibold"
                >
                  {{ t('single.currentMissing') }}
                </dd>
                <dd v-else-if="approval.current">
                  {{
                    t('single.currentSame', { status: approval.documentStatus })
                  }}
                </dd>
                <dd v-else class="text-status-danger-fg font-semibold">
                  {{
                    t(
                      approval.staleCause
                        ? 'single.currentNotCovered'
                        : 'single.currentChanged',
                      { status: approval.documentStatus }
                    )
                  }}
                </dd>
              </div>
            </dl>
            <DecisionRecord
              v-if="approval.decision"
              :decision="approval.decision"
              :posted="approval.posted"
              :drafted-by="approval.draftedBy"
              :effective-status="approval.effectiveStatus"
              :again-via="approvalAgainVia(approval)"
              :newer="newerRequest"
            />
          </VerificationDetails>

          <!-- os1 (Product/UX S4-1): no empty side panel for a viewer. -->
          <template v-if="approval.decision || !reader" #aside>
            <AfterDecision
              v-if="approval.decision"
              :id="approval.id"
              :decision="approval.decision"
              :action="approval.action"
              :batch="false"
              :posted="approval.posted ? 1 : 0"
              :documents="1"
              :effective-status="approval.effectiveStatus"
              :drafted-by="approval.draftedBy"
              :cant-post="
                !!approval.vatWrongSide || !!stopShown.cantPost || paysTooMuch
              "
              :held="isHeldByRules(approval) || !!approval.overruled"
              :replayed="replayed"
              :next="next"
            />
            <!-- Issue 268: until it has posted, a person can stop it. -->
            <WithdrawPanel
              v-if="approval.decision && !reader"
              :id="approval.id"
              :offer="approval.withdraw"
              :action="approval.action"
              :states="approval.withdrawStates"
              :withdrawn="approval.withdrawn"
              :lapsed="!!approval.lapsed"
              :reread="rereadNow"
              @withdrawn="withdrawn"
            />
            <!-- Issue 321: the notice may be out of sight from here. -->
            <VatOnDirectSaleAbove
              v-if="!approval.decision && !reader && approval.vatOnDirectSale"
              :notes="[approval.vatOnDirectSale]"
              :currency="companyCurrency"
            />
            <!-- Issue 317: what to check about a refund, before deciding. -->
            <RefundCheckAbove
              v-if="!approval.decision && !reader"
              :documents="[approval]"
            />
            <!-- Issue 326: the notice is far from here on a wide screen. -->
            <NoticeAbove
              v-if="
                !approval.decision && !reader && approval.beforeItsBill?.length
              "
              :title="t(titleKey(approval.beforeItsBill))"
              :text="billsAbove(approval.beforeItsBill, t)"
              target="before-its-bill-heading"
            />
            <!-- Issue 378: exchange rates to check, out of sight from here. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && ratesAbove"
              :title="t('rateCheck.titleAbove')"
              :text="ratesAbove.text"
              :target="ratesAbove.target"
            />
            <!-- Issue 407: as issue 258's. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.exemptionMoved"
              :title="t('exemptionMoved.title')"
              :text="t('exemptionMoved.above')"
              target="exemption-moved-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.taxLeftOut"
              :title="t('taxLeftOut.title')"
              :text="t('taxLeftOut.above')"
              target="tax-left-out-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.exemptTaxed"
              :title="t('exemptTaxed.title')"
              :text="t('exemptTaxed.above')"
              target="exempt-taxed-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.itemTaxNow"
              :title="t('itemTaxNow.title')"
              :text="
                t(
                  approval.itemTaxNow.lines.length === 1
                    ? 'itemTaxNow.aboveOne'
                    : 'itemTaxNow.above'
                )
              "
              target="item-tax-now-heading"
            />
            <!-- Issue 405: as issue 258's. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.maybeTwice"
              :title="
                t(
                  approval.maybeTwice.of === 'PurchaseReceipt'
                    ? 'maybeTwice.titleBought'
                    : 'maybeTwice.title'
                )
              "
              :text="t('maybeTwice.above')"
              target="maybe-twice-heading"
            />
            <!-- Issue 460: a bill for goods that may have come in already. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && billCameIn"
              :title="t('maybeTwice.titleBought')"
              :text="billCameIn"
              target="vat-in-cost-heading"
            />
            <!-- Issue 472: as issue 258's. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.creditedBeforeSent"
              :title="t('creditedUnits.title')"
              :text="t('creditedUnits.above')"
              target="credited-units-heading"
            />
            <!-- Issue 462: maybe fuel, on a sale from 1 January 2027. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.vatNotDeclared"
              :title="t('vatNotDeclared.title')"
              :text="fuelAbove([approval.name], t)"
              target="vat-not-declared-heading"
            />
            <!-- Issue 460: at another price than its goods receipt. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.otherPrice"
              :title="pricesTitle([approval.otherPrice], t)"
              :text="pricesAbove([approval.name], t)"
              target="other-price-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.orderVat"
              :title="t('orderVat.title')"
              :text="t('orderVat.above', { receipts: approval.name })"
              target="order-vat-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.leavesOut"
              :title="t('leavesOut.title')"
              :text="t('leavesOut.above')"
              target="leaves-out-heading"
            />
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.moreThanLeft"
              :title="t(moreThanLeftTitle([approval.moreThanLeft]))"
              :text="t(moreThanLeftAbove([approval.moreThanLeft]))"
              target="more-than-left-heading"
            />
            <!-- Issue 258: the notice is far from here on a phone. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.billedTwice"
              :title="t('billedTwice.title')"
              :text="t('billedTwice.above')"
              target="billed-twice-heading"
            />
            <!-- Issue 330: as issue 326's, when VAT can count twice. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.keptVat?.unknown"
              :title="t('keptVat.title')"
              :text="t('keptVat.above')"
              target="kept-vat-heading"
            />
            <!-- Issue 298: as issue 326's, VAT on a contractor's bill. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.contractorVat"
              :title="t('contractorVat.title')"
              :text="t('contractorVat.above')"
              target="contractor-vat-heading"
            />
            <!-- Issue 340: one VAT invoice, a bill for each delivery. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.partOfInvoice"
              :title="t(partsTitle(approval.partOfInvoice))"
              :text="partsAbove(approval.partOfInvoice, t)"
            />
            <NoticeAbove
              v-if="
                !approval.decision &&
                !reader &&
                approval.partOfInvoice?.toCome?.length
              "
              :title="t('partOfInvoice.toComeTitle')"
              :text="toComeAbove(approval.partOfInvoice, t)"
            />
            <!-- Issue 364: it bills goods that went back already. Issue 379:
                 a debit note and a return, perhaps of the same goods. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.goodsBack?.above"
              :title="t(goodsBackAbove(approval.goodsBack))"
              :text="
                approval.goodsBack.above[session.lang] ??
                approval.goodsBack.above.en
              "
              target="goods-back-heading"
            />
            <!-- Issue 384: this return may give back a wrong amount. -->
            <NoticeAbove
              v-if="
                !approval.decision &&
                !reader &&
                approval.returnNote?.kind === 'charged'
              "
              :title="t('returnNote.title')"
              :text="t('returnNote.above')"
              target="return-note-heading"
            />
            <!-- Issue 319: what to do first, as issue 326's. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && stillSpread"
              :title="t('paidInAdvance.stillSpread')"
              :text="stillSpread"
              target="still-spread-heading"
            />
            <!-- Issue 382: the tax on this payment may be too high. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.fctGoods"
              :title="t('fctGoods.draft.title')"
              :text="t('fctGoods.draft.above')"
              target="fct-goods-heading"
            />
            <!-- Issue 335: a cancelled bill's discount can't come back yet. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.discountGoes"
              :title="t('discountGoes.title')"
              :text="
                approval.discountGoes.why === 'more'
                  ? t('discountGoes.more')
                  : approval.discountGoes.why
                  ? t('discountGoes.refused')
                  : t('discountGoes.above')
              "
            />
            <!-- Issue 345: a cancelled entry can't be entered on its date. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.dateGoes"
              :title="t('dateGoes.title')"
              :text="dateGoesAbove(approval.dateGoes, t)"
            />
            <!-- Issues 328, 383: it was rejected before. -->
            <NoticeAbove
              v-if="!approval.decision && !reader && approval.rejectedBefore"
              :title="
                rejectedTitle(
                  approval.rejectedBefore,
                  approval.action !== 'cancel',
                  t
                )
              "
              :text="
                rejectedBeforeAbove(
                  approval.rejectedBefore,
                  approval.requestReason,
                  { t, tn },
                  documentName(approval)
                )
              "
              target="rejected-before-heading"
            />
            <!-- Issues 245, 250: display only, never part of what is signed. -->
            <CountsAsPaidNotice
              v-if="!approval.decision && !reader && approval.countsAsPaid"
              :documents="[{ countsAsPaid: approval.countsAsPaid }]"
            />
            <OpensOnlyInNotice
              v-if="!approval.decision && !reader && approval.opensOnlyIn"
              :opens-only-in="approval.opensOnlyIn"
            />
            <ForeignPaidBeforeNotice
              v-if="
                !approval.decision && !reader && approval.foreignPaidBefore
              "
              :entries="[{ foreignPaidBefore: approval.foreignPaidBefore }]"
            />
            <HeldTaxNotesNotice
              v-if="!approval.decision && !reader && approval.heldTaxNotes"
              :documents="[{ heldTaxNotes: approval.heldTaxNotes }]"
            />
            <WriteOffOntoNotice
              v-if="!approval.decision && !reader && approval.writeOffOnto"
              :write-offs="[{ writeOffOnto: approval.writeOffOnto }]"
            />
            <DepreciationLeftOutNotice
              v-if="
                !approval.decision && !reader && approval.depreciationLeftOut
              "
              :months="[approval.depreciationLeftOut]"
            />
            <PayrollMonthNotice
              v-if="!approval.decision && !reader && approval.payrollMonth"
              :entries="[{ payrollMonth: approval.payrollMonth }]"
            />
            <!-- Issue 268: it was sent already, and what that asks for here. -->
            <NoticeAbove
              v-if="
                !approval.decision &&
                !reader &&
                sentAbove
              "
              :title="t('withdrawn.above.title')"
              :text="sentAbove"
              target="after-withdrawal-heading"
            />
            <!-- Issue 293: what paying these bills in cash may cost. -->
            <CashCostNotice
              v-if="!approval.decision && !reader && approval.cashCost"
              :costs="[approval.cashCost]"
            />
            <!-- Task small75: they aren't those that were read. -->
            <NotesChanged
              v-if="notesChanged && !approval.decision"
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
              v-if="approval.answersBeside"
              :beside="approval.answersBeside"
              :decided="!!approval.decision"
            />
            <!-- Issue 359: who can approve it under the owner's rules. -->
            <RulesOnRequest
              :view="approval"
              :decided="!!approval.decision"
              :said-above="heldAbove"
            />
            <!-- #95: a viewer reads; no decide panel (absent, not disabled). -->
            <DecidePanel
              v-if="!approval.decision && !reader"
              :id="approval.id"
              :status="approval.status"
              :blockers="blockers"
              :stop-above="stops.length > 0"
              :drafted-by="approval.draftedBy"
              :cancel="approval.action === 'cancel'"
              :person-only="approval.schemaName === 'Budget' || customsPapers"
              :rejected-by-person="!!approval.needsPerson"
              :after-withdrawal="!!approval.afterWithdrawal"
              :exemption-moved="!!approval.exemptionMoved?.needsPerson"
              :tax-left-out="!!approval.taxLeftOut"
              :by-rules="!!approval.rulesApply?.length"
              :rules-reason="
                rulesReason(approval, session.credential, {
                  t,
                  tn,
                  lang: session.lang,
                })
              "
              :approve-sentence="
                budgetApproveSentence ?? customsApproveSentence
              "
              :approve-label="approveLabel"
              :quick-reasons="quickReasons"
              :confirm="{
                kind: 'single',
                schemaName: approval.schemaName,
                name: approval.name,
                content: contentOf(approval.snapshot),
              }"
              :before-approve="faCanReread ? faReread : null"
              :approve-status="faStatus"
              @decided="decided"
              @approve-stopped="faFocus"
              :answers-shown="approval.answersBeside?.shown"
              @answers-came="answersCame"
              :notes-shown="approval.notesShown"
              @notes-came="notesCame"
            />
          </template>
        </ReviewLayout>
      </div>
    </StateBlock>
  </main>
</template>
