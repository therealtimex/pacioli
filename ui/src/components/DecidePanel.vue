<script setup lang="ts">
/**
 * Approve or reject with a required reason and a confirmation that repeats
 * the id, the totals and who decides. "Deciding as": the signed-in Human
 * (default), or a Delegate with its own id, whose reason starts by saying on
 * whose authority. Same token either way; the server checks everything again.
 *
 * Task 70b (#70 S3-3, S3-4, S2-5): "Deciding as <name>" (deciderName, the one
 * place the name comes from), the Delegate behind "Deciding for someone
 * else?"; one-tap reasons, recorded word for word (the reason is still
 * required, here and by the server); Reject wants a reason of one's own. A
 * cancel request: a destructive Approve the cancellation and a safe Keep the
 * invoice (a rejection), with its own one-tap reason.
 */
import { computed, nextTick, onMounted, ref, watch, watchEffect } from 'vue';
import { isNamedApprover, isPasswordSignIn, session, t, tn } from '../lib/session';
import { documentTypeName, isCustomsPaper } from '../lib/docTypes';
import { amt, today, zone } from '../lib/format';
import {
  alreadyDecidedOf,
  alreadyDecidedWords,
  type AlreadyDecided,
} from '../lib/alreadyDecided';
import {
  decisionInput,
  looksLikeAgentId,
  missingFields,
  type DecideField as Field,
} from '../lib/view';
import { api, handleError, token } from '../lib/useApi';
import { ApiError, ownRefusal } from '../lib/api';
import { cashierName, isCashierWho } from '../lib/cashierNames';
import { ownDraftNote, refusalText } from '../lib/ownDraft';
import { samePerson } from '../lib/till';
import { deciderName } from '../lib/decider';
import { offered, rememberUsed, usablePasskeys } from '../lib/device';
import { signOnDevice } from '../lib/webauthn';
import { noAnswerOf } from '../lib/noAnswer';
import {
  isRefusalReason,
  postingRefusedOf,
  postingRefusedWords,
  refusalReason,
} from '../lib/postingRefused';
import { QUICK_APPROVE, QUICK_KEEP, isQuickApproveReason } from '../lib/review';
import { focusAfter } from '../lib/focusHeading';
import Alert from './ui/Alert.vue';
import Notice from './ui/Notice.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import { isNotesChanged } from '../lib/notesShown';
import type { NotesShown } from '../lib/notesShown';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  id: string;
  status: string;
  blockers: string[];
  confirm:
    | { kind: 'batch'; documents: number; debit: string; credit: string }
    | {
        kind: 'single';
        schemaName: string;
        name: string;
        /** The stored snapshot's content: names the type (r23). */
        content?: Record<string, unknown> | null;
      };
  /** #11: who drafted it in the approval UI; null for an agent's request. */
  draftedBy?: string | null;
  /** Issue 182: a till batch's second maker. */
  alsoMadeBy?: string | null;
  /** Issue 199: the approver who counted a cashier's session. */
  countedBy?: string | null;
  /** Task 70b: a cancel request (Approve the cancellation, Keep this document). */
  cancel?: boolean;
  /**
   * v2 (Product/UX S4 1): Approve's one-tap reasons for this request
   * (quickApproveFor); left out: all of them while Approve is offered.
   */
  quickReasons?: string[];
  /**
   * Task os1 (Product/UX os1 S3-1, lead LEAD-S3-1): the page's stop at the
   * top already lists every reason Approve isn't offered, so the panel says
   * one muted line pointing to it, not a second announced red box. Display
   * only: whether Approve is offered (`blockers`) is as before.
   */
  stopAbove?: boolean;
  /**
   * Issue 233 round 2 (lead L-2; Product/UX S3-3): approved by a person
   * only (a budget). When deciding as a Delegate, Approve is not offered
   * and one line says why; Reject stays. The server refuses it anyway.
   */
  personOnly?: boolean;
  /**
   * Issues 328, 383: a person rejected this cancel, or a draft as it is,
   * before: as `personOnly`.
   */
  rejectedByPerson?: boolean;
  /** Issue 268: its approval was withdrawn: likewise. */
  afterWithdrawal?: boolean;
  /** Issue 407: a sale has an exemption that its customer doesn't: likewise. */
  exemptionMoved?: boolean;
  /** Issue 407: a sale leaves out an item's usual sales tax: likewise. */
  taxLeftOut?: boolean;
  /**
   * Issue 359: an approval rule applies: a Delegate meets none, so Approve
   * isn't offered to one either, with its own words.
   */
  byRules?: boolean;
  /**
   * Issue 359 (Product/UX): why the approval rules don't let this person
   * approve, said here too, where the decision is made.
   */
  rulesReason?: string | null;
  /**
   * Issue 233 round 2 (Product/UX S3-3): the approve confirmation's own
   * sentence (a budget: what becomes official, what is kept, how many
   * accounts change), in place of the type and name.
   */
  approveSentence?: string | null;
  /** Issue 403: on the button, what approving does, where two decide. */
  approveLabel?: string | null;
  /**
   * Task fa3 (issue 246; lead's amendment A, Product/UX fa3 S2): read the
   * page's live warnings again before every Approve press (the one that
   * opens the confirmation, and Confirm). False: nothing is sent, the
   * confirmation closes, and `approve-stopped` lets the page move focus to
   * what changed. A client step only: what is signed doesn't change.
   */
  beforeApprove?: (() => Promise<boolean>) | null;
  /** Task fa3: the page's one status line beside the buttons (role status). */
  approveStatus?: string;
  /**
   * Issue 310: the answers that stand open beside it on this page; left out
   * where nobody was asked. Only an answer the decision names counts as seen.
   */
  answersShown?: number[];
  /** Task small75: the mark of the notes on this page, as it was read. */
  notesShown?: NotesShown;
}>();

const emit = defineEmits<{
  (e: 'decided', replayed: boolean): void;
  (e: 'approve-stopped'): void;
  /** Another answer came in: the page reads them again. */
  (e: 'answers-came'): void;
  /** Task small75: the notes are others now: likewise. */
  (e: 'notes-came'): void;
}>();
/** Task fa3: the warnings are being read again; Approve waits. */
const rechecking = ref(false);
/** Task fa3: read again before Approve; false: stopped (see the prop). */
async function approveStillCurrent(): Promise<boolean> {
  if (!props.beforeApprove) return true;
  rechecking.value = true;
  try {
    return await props.beforeApprove();
  } finally {
    rechecking.value = false;
  }
}
/** After the confirmation's own focus return (Dialog: one tick later). */
async function stopped() {
  await nextTick();
  await nextTick();
  emit('approve-stopped');
}

const reason = ref('');
// Kept for this tab's session with the Delegate's id and authority, so
// deciding a run of batches (or reloading) keeps the choice whole.
/**
 * #95: a named approver's sign-in (lib/session isNamedApprover); issue 414: or
 * the owner's with their password. Both decide as themselves only.
 */
const named = computed(() => isNamedApprover() || isPasswordSignIn());
const decider = session.decider;
// ... and only as a Human (the server refuses a Delegate from it): a choice
// kept from before can't carry over.
watchEffect(() => {
  if (named.value && decider.kind !== 'human') decider.kind = 'human';
});
const choice = ref<'approve' | 'reject' | null>(null);
/**
 * Task 70b (S3-3): the Delegate choice, shown once asked for ("Deciding for
 * someone else?"), or when this tab already decides as a Delegate.
 */
const showOther = ref(decider.kind === 'delegate');
/**
 * v2 (Product/UX S3 3): each link removes itself, so focus moves on: to the
 * Human choice on opening, back to the link on Decide as myself.
 */
function decideForOther() {
  showOther.value = true;
  void focusAfter('[data-test="as-human"]');
}
function decideAsMyself() {
  decider.kind = 'human';
  showOther.value = false;
  void focusAfter('[data-test="deciding-for-other"]');
}
function tap(key: string) {
  reason.value = t(key);
  edited('reason');
}
/**
 * S3-4: a one-tap reason given to the other button: the error's key
 * (Reject or Keep with an Approve phrase; Approve with Keep's), else ''.
 */
const ownReasonNeeded = ref('');
const sending = ref(false);
const error = ref('');
/** Issue 259: the reason for a rejection, when posting refused it. */
const refusedToPost = ref('');
/**
 * Set by going back from that refusal. Rejecting is then the clear next step;
 * Approve stays, plainer, for an owner who has put it right elsewhere.
 */
const wasRefused = ref(false);
watch(
  () => props.id,
  () => {
    wasRefused.value = false;
  }
);
/** Issue 403: by a person too, in words of their own. */
const customsPapers = computed(
  () =>
    props.confirm.kind === 'single' && isCustomsPaper(props.confirm.schemaName)
);
/** Approving tries the posting, or the cancel, first; a sign-off has none. */
const triesPosting = computed(
  () =>
    choice.value === 'approve' &&
    (props.confirm.kind === 'batch' ||
      (!['PurchaseOrder', 'Budget'].includes(props.confirm.schemaName) &&
        !isCustomsPaper(props.confirm.schemaName)))
);
/**
 * Back from the confirmation. After posting's refusal the reason for a
 * rejection is filled in, to send or to change: the agent reads it there.
 */
function goBack() {
  choice.value = null;
  if (!refusedToPost.value) return;
  // Issue 328: a refused cancel is left waiting. A rejected one can't be
  // asked for again, so nothing is filled in for that.
  if (props.cancel) {
    refusedToPost.value = '';
    error.value = '';
    return;
  }
  reason.value = refusedToPost.value.slice(0, 2000);
  refusedToPost.value = '';
  wasRefused.value = true;
  error.value = '';
  edited('reason');
  // Product/UX (issue 259): on a phone the filled-in reason was cut off.
  void nextTick(() => fieldRefs.reason?.grow?.());
  // After the dialog has put it back on Approve.
  void focusAfter('[data-test=reject]');
}
/**
 * ui r153 (issue 70): the request was already decided, on another screen
 * or by someone else: said in words, and the dialog's one way on is
 * "Show the decision" (nothing else can be sent from it).
 */
const decidedElsewhere = ref<AlreadyDecided | null>(null);
/** Reread the request and the waiting count; the dialog closes. */
function showDecision() {
  decidedElsewhere.value = null;
  error.value = '';
  choice.value = null;
  api.approvalsChangedElsewhere?.();
  emit('decided', false);
}
/**
 * Issue 259: the connection ended before the answer came, which can happen
 * when approving takes minutes. The server goes on, so nothing can be sent
 * again until what was decided is read. That reading waits its turn behind
 * the decision, so what it finds is final.
 */
const unanswered = ref(false);
async function readDecision() {
  sending.value = true;
  error.value = '';
  try {
    const status =
      props.confirm.kind === 'batch'
        ? (await api.getBatchItems(token(), props.id)).batch.status
        : (await api.getApproval(token(), props.id)).approval.status;
    unanswered.value = false;
    if (status !== 'pending') showDecision();
    else error.value = t('decide.stillWaiting', { id: props.id });
  } catch (err) {
    error.value = noAnswerOf(err)
      ? t('decide.noAnswer', { id: props.id })
      : handleError(err);
  } finally {
    sending.value = false;
  }
  await focusError();
}
/** Confirm was busy (disabled), so focus was lost: put it on the error. */
async function focusError() {
  if (!error.value || !choice.value) return;
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=confirm-error]')?.focus();
}
/** Required fields left empty at the last Approve or Reject. */
const missing = ref<Set<Field>>(new Set());
type Focusable = { focus(): void; grow?(): void } | null;
const fieldRefs: Partial<Record<Field, Focusable>> = {};

const canApprove = computed(() => props.blockers.length === 0);
/** The one-tap reasons offered: Approve's (none when it isn't offered). */
const quickApprove = computed(() =>
  canApprove.value &&
    !personOnlyHidesApprove.value
    ? props.quickReasons ?? QUICK_APPROVE
    : []
);
/**
 * The draft changed after the request (stale; a batch's item not current):
 * approving would be refused, so Approve is not offered at all. Reject
 * stays, under the line that says why.
 */
const staleHidesApprove = computed(
  () =>
    props.blockers.some(
      (b) => b === 'block.stale' || b === 'block.notCurrent'
    ) || personOnlyHidesApprove.value
);
/** Issue 233 round 2: a Delegate never approves what a person must. */
const personOnlyHidesApprove = computed(
  () =>
    Boolean(
      props.personOnly ||
        props.rejectedByPerson ||
        props.afterWithdrawal ||
        props.exemptionMoved ||
        props.taxLeftOut ||
        props.byRules
    ) &&
    decider.kind === 'delegate'
);

/**
 * #11: deciding on a draft you made in the UI. Said before you decide (the
 * core decides: a Human's approval is recorded as self-approved; a Delegate,
 * or anyone while a second approver is required, is refused).
 */
const secondRequired = ref(false);
onMounted(async () => {
  if (!props.draftedBy) return;
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch {
    /* the note then leaves the setting out; the core still decides */
  }
});
const ownNote = computed(() =>
  ownDraftNote({
    draftedBy: props.draftedBy,
    alsoMadeBy: props.alsoMadeBy,
    countedBy: props.countedBy,
    cashiers: isCashierWho(props.draftedBy),
    approverKind: decider.kind,
    approverId:
      decider.kind === 'delegate' ? decider.delegateId : deciderName(),
    requireSecondApprover: secondRequired.value,
  })
);
/**
 * Issue 199: the way out of a cashier's session you may not approve. One
 * approver counted and another asked: neither can, until the cashier or the
 * one who counted asks (Product/UX, ask 5).
 */
const cashiersWayOut = computed(() => {
  const { countedBy, alsoMadeBy } = props;
  if (!countedBy) return 'own.note.cashiersWayOut';
  if (!alsoMadeBy || samePerson(countedBy, alsoMadeBy))
    return 'own.note.countedWayOut';
  return samePerson(countedBy, deciderName())
    ? 'own.note.bothWayOutCounted'
    : 'own.note.bothWayOutAsked';
});
/** The sign-in name reads like an agent's id: say what a Human decision records. */
const nameWarning = computed(
  () => decider.kind === 'human' && looksLikeAgentId(deciderName())
);

const input = computed(() =>
  decisionInput({
    kind: decider.kind,
    humanName: deciderName(),
    delegateId: decider.delegateId,
    authority: decider.authority,
    reason: reason.value,
  })
);

const FIELD_ERROR: Record<Field, string> = {
  delegateId: 'decide.needDelegateId',
  authority: 'decide.needAuthority',
  reason: 'decide.needReason',
  name: 'decide.needName',
};

async function ask(decision: 'approve' | 'reject') {
  error.value = '';
  const fields = new Set(
    missingFields({
      kind: decider.kind,
      humanName: deciderName(),
      delegateId: decider.delegateId,
      authority: decider.authority,
      reason: reason.value,
    })
  );
  // S3-4: a rejection is said in the decider's own words (a cancel's Keep
  // this document may take its own one-tap reason); an approval isn't given
  // Keep this document's, nor posting's refusal (issue 259).
  ownReasonNeeded.value = fields.has('reason')
    ? ''
    : decision === 'reject'
    ? isQuickApproveReason(t, reason.value)
      ? props.cancel
        ? 'decide.needKeepReason'
        : 'decide.needRejectReason'
      : ''
    : reason.value.trim() === t(QUICK_KEEP)
    ? 'decide.keepReasonOnApprove'
    : isRefusalReason(reason.value, t)
    ? 'decide.refusalReasonOnApprove'
    : '';
  if (ownReasonNeeded.value) fields.add('reason');
  missing.value = fields;
  if (missing.value.size || !input.value) {
    // Never silent: say what is missing, and go to the first such field.
    if (!missing.value.size) error.value = t('decide.incomplete');
    await nextTick();
    const first = [...missing.value][0];
    fieldRefs[first]?.focus();
    return;
  }
  // Task fa3: a warning that changed since it was shown stops the press.
  if (decision === 'approve' && !(await approveStillCurrent())) {
    await stopped();
    return;
  }
  // The confirmation is a modal dialog (ui/Dialog.vue): focus moves into
  // it, and only its own buttons close it.
  choice.value = decision;
}

function edited(f: Field) {
  if (f === 'reason') ownReasonNeeded.value = '';
  if (!missing.value.has(f)) return;
  const next = new Set(missing.value);
  next.delete(f);
  missing.value = next;
}

/** The confirmation's words: a cancel's own (Approve the cancellation…). */
const choiceWords = computed(() =>
  props.cancel
    ? choice.value === 'reject'
      ? 'decide.keepDocument'
      : 'decide.approveCancel'
    : `decide.${choice.value ?? 'approve'}`
);
const confirmWords = computed(() =>
  props.cancel
    ? choice.value === 'reject'
      ? 'decide.confirmKeep'
      : 'decide.confirmApproveCancel'
    : choice.value === 'reject'
    ? 'decide.confirmReject'
    : 'decide.confirmApprove'
);
/** The destructive one: Reject, or approving a cancellation. */
const confirmDanger = computed(() =>
  props.cancel ? choice.value === 'approve' : choice.value === 'reject'
);

/**
 * Issue 360: on the person's own device an approval is signed with their
 * passkey. The server says what is signed, and approves nothing else.
 */
const passkeys = ref<{ name: string; deviceName: string }[]>([]);
const passkey = ref('');
const passkeysError = ref('');
onMounted(async () => {
  if (!session.device || props.status !== 'pending') return;
  try {
    passkeys.value = usablePasskeys(await api.device(token()));
    passkey.value = offered(passkeys.value.map((p) => p.name)) ?? '';
    if (!passkey.value) passkeysError.value = t('device.noneHere');
  } catch (err) {
    passkeysError.value = handleError(err);
  }
});
async function approveHere(why: string): Promise<boolean> {
  const by = passkey.value;
  if (!by) throw new Error(passkeysError.value || t('device.noneHere'));
  const { answersShown, notesShown } = props;
  const { ceremony, options } = await api.startOnDevice(token(), props.id, {
    by,
    reason: why,
    notesShown,
  });
  const signature = await signOnDevice(options);
  await api.approveOnDevice(token(), ceremony, {
    ...signature,
    ...(answersShown ? { answersShown } : {}),
    ...(notesShown ? { notesShown } : {}),
  });
  rememberUsed(by);
  return false;
}

async function send() {
  const decided = input.value;
  if (!choice.value || !decided || sending.value || unanswered.value) return;
  // Task fa3: read again at Confirm too; changed: close, send nothing.
  if (choice.value === 'approve' && props.beforeApprove) {
    sending.value = true;
    const go = await approveStillCurrent().finally(() => {
      sending.value = false;
    });
    if (!go) {
      choice.value = null;
      await stopped();
      return;
    }
  }
  sending.value = true;
  error.value = '';
  try {
    const signsHere = session.device && choice.value === 'approve';
    const replayed = signsHere
      ? await approveHere(decided.reason)
      : (
          await api.decide(token(), props.id, {
            decision: choice.value,
            ...decided,
            ...(props.answersShown ? { answersShown: props.answersShown } : {}),
            ...(choice.value === 'approve' && props.notesShown
              ? { notesShown: props.notesShown }
              : {}),
          })
        ).replayed;
    choice.value = null;
    emit('decided', replayed);
  } catch (err) {
    if (noAnswerOf(err)) {
      unanswered.value = true;
      await readDecision();
      return;
    }
    if (isNotesChanged(err)) {
      choice.value = null;
      emit('notes-came');
      return;
    }
    if (
      err instanceof ApiError &&
      (err.details as { reason?: unknown } | null)?.reason ===
        'ANSWERS_NOT_SHOWN'
    ) {
      choice.value = null;
      emit('answers-came');
      return;
    }
    const elsewhere = alreadyDecidedOf(err, zone());
    const refused = postingRefusedOf(err);
    refusedToPost.value = refused ? refusalReason(refused, t) : '';
    decidedElsewhere.value = elsewhere;
    error.value = elsewhere
      ? alreadyDecidedWords(elsewhere, t, session.lang, today())
      : refused
      ? postingRefusedWords(refused, t)
      : err instanceof ApiError &&
        err.code === 'SECOND_APPROVER_REQUIRED' &&
        isCashierWho(props.draftedBy)
      ? t('own.refused.secondCashiers')
      : ownRefusal(err)
      ? refusalText(err, 'decide.refused', t, { sentence: true })
      : handleError(err);
  } finally {
    sending.value = false;
  }
  // Refused: focus on the error, inside the dialog, also reads it out.
  await focusError();
}
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-4" data-test="decide">
    <h2 class="font-semibold text-lg">{{ t('decide.title') }}</h2>

    <Alert v-if="status !== 'pending'" tone="info">
      {{ t('decide.notPending', { status: t(`status.${status}`) }) }}
    </Alert>

    <template v-else>
      <p
        v-if="!showOther && decider.kind === 'human'"
        class="flex flex-wrap items-baseline gap-x-3 gap-y-1"
      >
        <span class="font-medium" data-test="deciding-as">{{
          t('decide.decidingAs', { name: deciderName() })
        }}</span>
        <!-- #95 r139: a named approver decides as their own name only. -->
        <Button
          v-if="!named && !session.device"
          variant="link"
          size="sm"
          :disabled="Boolean(choice) || sending"
          data-test="deciding-for-other"
          @click="decideForOther"
          >{{ t('decide.forSomeoneElse') }}</Button
        >
      </p>
      <fieldset
        v-else
        class="space-y-3"
        data-test="decider"
        :disabled="Boolean(choice) || sending"
      >
        <legend class="text-sm font-medium mb-2">
          {{ t('decide.asLabel') }}
        </legend>
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <label class="radio">
            <input
              v-model="decider.kind"
              type="radio"
              value="human"
              autocomplete="off"
              data-test="as-human"
            />
            {{ t('decide.asHuman') }}
            <span class="text-sm text-text-muted" data-test="signed-in-name">{{
              t('decide.signedInName', { name: deciderName() })
            }}</span>
          </label>
          <!-- #95: a named approver's sign-in decides as its own name, a
               Human; a Delegate decides with the owner's key. -->
          <label v-if="!named" class="radio">
            <input
              v-model="decider.kind"
              type="radio"
              value="delegate"
              autocomplete="off"
              data-test="as-delegate"
            />
            {{ t('decide.asDelegate') }}
          </label>
          <Button
            variant="link"
            size="sm"
            data-test="decide-as-myself"
            @click="decideAsMyself"
            >{{ t('decide.forMyself') }}</Button
          >
        </div>
        <p
          v-if="nameWarning"
          class="text-sm font-semibold text-status-warn-fg break-words"
          data-test="name-looks-like-id"
        >
          ⚠ {{ t('decide.nameLooksLikeId', { name: deciderName() }) }}
        </p>
        <div
          v-if="decider.kind === 'delegate'"
          class="grid gap-3 sm:grid-cols-2"
        >
          <div class="space-y-2">
            <Label for="decide-delegate-id">{{ t('decide.delegateId') }}</Label>
            <Input
              id="decide-delegate-id"
              :ref="(el) => (fieldRefs.delegateId = el as Focusable)"
              v-model="decider.delegateId"
              class="id"
              type="text"
              maxlength="200"
              autocomplete="off"
              placeholder="pacioli-lead"
              aria-describedby="decide-delegate-id-help"
              :aria-invalid="missing.has('delegateId')"
              data-test="delegate-id"
              @input="edited('delegateId')"
            />
            <FieldError v-if="missing.has('delegateId')" field="delegateId">{{
              t(FIELD_ERROR.delegateId)
            }}</FieldError>
            <HelpText id="decide-delegate-id-help">{{
              t('decide.delegateIdHelp')
            }}</HelpText>
          </div>
          <div class="space-y-2">
            <Label for="decide-authority">{{ t('decide.authority') }}</Label>
            <Input
              id="decide-authority"
              :ref="(el) => (fieldRefs.authority = el as Focusable)"
              v-model="decider.authority"
              type="text"
              maxlength="300"
              autocomplete="off"
              aria-describedby="decide-authority-help"
              :aria-invalid="missing.has('authority')"
              data-test="authority"
              @input="edited('authority')"
            />
            <FieldError v-if="missing.has('authority')" field="authority">{{
              t(FIELD_ERROR.authority)
            }}</FieldError>
            <HelpText id="decide-authority-help">{{
              t('decide.authorityHelp')
            }}</HelpText>
          </div>
        </div>
      </fieldset>
      <FieldError v-if="missing.has('name')" field="name">{{
        t(FIELD_ERROR.name)
      }}</FieldError>
      <Alert
        v-if="ownNote"
        :tone="
          ownNote === 'own.note.self' || ownNote === 'own.note.cashiersSelf'
            ? 'warn'
            : 'error'
        "
        data-test="own-note"
        >{{ t(ownNote, { name: draftedBy ?? '' })
        }}<span
          v-if="ownNote === 'own.note.second' && alsoMadeBy"
          class="block mt-1"
          data-test="own-note-way-out"
          >{{
            t('own.note.twoWayOut', {
              name: draftedBy ?? '',
              second: alsoMadeBy,
            })
          }}</span
        ><span
          v-else-if="ownNote === 'own.note.cashiersSecond'"
          class="block mt-1"
          data-test="own-note-way-out"
          >{{
            t(cashiersWayOut, {
              name: cashierName(draftedBy) ?? '',
              counted: countedBy ?? '',
              second: alsoMadeBy ?? '',
            })
          }}{{
            // The cashier may have left: the other ways out.
            cashiersWayOut === 'own.note.countedWayOut'
              ? ''
              : ` ${t('till.session.wayLast')}`
          }}</span
        ></Alert
      >
      <!-- Task os1: the reasons are in the page's stop; one line here. -->
      <Notice
        v-if="!canApprove && stopAbove"
        level="note"
        data-test="blockers-above"
        >{{ t('decide.blockedAbove') }} {{ rulesReason ?? ''
        }}<template v-if="!rulesReason || blockers.length > 1" #action
          ><button
            type="button"
            class="link"
            data-test="blockers-above-link"
            @click="focusAfter('[data-test=approval-stop]')"
          >
            {{ t('decide.blockedAboveLink') }}
          </button></template
        ></Notice
      >
      <Alert v-else-if="!canApprove" tone="error" data-test="blockers">
        <p class="font-semibold">{{ t('decide.blocked') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="b in blockers" :key="b">{{ t(b) }}</li>
        </ul>
        <p v-if="rulesReason">{{ rulesReason }}</p>
      </Alert>

      <div class="space-y-2">
        <Label for="decide-reason">{{ t('decide.reason') }}</Label>
        <!-- S3-4: one tap fills the reason with the words shown, which are
             recorded as they are; the box stays free to write in. -->
        <div
          class="flex flex-wrap gap-2"
          role="group"
          :aria-label="t('decide.quickLabel')"
          data-test="quick-reasons"
        >
          <Button
            v-for="k in quickApprove"
            :key="k"
            variant="outline"
            size="sm"
            class="quick-chip"
            :disabled="Boolean(choice) || sending"
            data-test="quick-reason"
            @click="tap(k)"
            >{{ t(k) }}</Button
          >
          <Button
            v-if="cancel"
            variant="outline"
            size="sm"
            class="quick-chip"
            :disabled="Boolean(choice) || sending"
            data-test="quick-reason-keep"
            @click="tap(QUICK_KEEP)"
            >{{ t(QUICK_KEEP) }}</Button
          >
        </div>
        <Textarea
          id="decide-reason"
          :ref="(el) => (fieldRefs.reason = el as Focusable)"
          v-model="reason"
          rows="3"
          maxlength="2000"
          autocomplete="off"
          :aria-invalid="missing.has('reason')"
          data-test="reason"
          :disabled="Boolean(choice) || sending"
          @input="edited('reason')"
        />
        <FieldError v-if="missing.has('reason')" field="reason">{{
          t(ownReasonNeeded || FIELD_ERROR.reason)
        }}</FieldError>
      </div>

      <!-- Left enabled while the confirmation is open: the page behind is
           inert then, and focus returns here when it closes. -->
      <Notice
        v-if="personOnlyHidesApprove"
        level="note"
        data-test="approve-person-only"
        >{{
          t(
            personOnly && customsPapers
              ? 'customsApproval.personOnly'
              : personOnly
              ? 'budgetApproval.personOnly'
              : afterWithdrawal
              ? 'withdrawn.personOnly'
              : rejectedByPerson
              ? cancel
                ? 'rejectedBefore.personOnly'
                : confirm?.kind === 'batch'
                ? 'rejectedBefore.draft.personOnlyBatch'
                : 'rejectedBefore.draft.personOnlyHere'
              : exemptionMoved
              ? 'exemptionMoved.personOnly'
              : taxLeftOut
              ? 'taxLeftOut.personOnly'
              : 'rules.request.delegate'
          )
        }}</Notice
      >
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!staleHidesApprove"
          :variant="cancel ? 'destructive' : wasRefused ? 'outline' : 'primary'"
          data-test="approve"
          :disabled="!canApprove || sending || rechecking"
          @click="ask('approve')"
        >
          {{
            (!cancel && approveLabel) ||
            t(cancel ? 'decide.approveCancel' : 'decide.approve')
          }}
        </Button>
        <Button
          :variant="cancel ? 'outline' : 'destructive'"
          data-test="reject"
          :disabled="sending"
          @click="ask('reject')"
        >
          {{ t(cancel ? 'decide.keepDocument' : 'decide.reject') }}
        </Button>
        <!-- Task fa3 (Product/UX fa3 S2): what a re-read on Approve found,
             announced once. Always present (empty, no height) so a change
             is announced; on its own line under the buttons. -->
        <p
          role="status"
          tabindex="-1"
          class="w-full text-sm text-status-warn-fg break-words"
          data-test="approve-status"
        >
          {{ approveStatus ?? '' }}
        </p>
      </div>

      <Alert v-if="passkeysError" tone="warn" data-test="no-passkey">{{
        passkeysError
      }}</Alert>
      <Alert v-if="error && !choice" tone="error">{{ error }}</Alert>

      <!-- The confirmation: explicit dismissal, so only Cancel or Confirm
           close it. It repeats the kind, the id, the totals, who decides
           and the reason. -->
      <Dialog
        id="decide-confirm"
        :open="Boolean(choice)"
        dismissal="explicit"
        role="alertdialog"
        :data-decision="choice ?? undefined"
        data-test="confirm"
      >
        <template #title>
          <!-- ui r154 (Product/UX r153 S4-2): no "Confirm: Approve …?"
               once it is decided. -->
          {{
            decidedElsewhere
              ? t('decide.already.title')
              : t('decide.confirmTitle', {
                  decision: t(choiceWords),
                  id,
                })
          }}
        </template>
        <template #description>
          <p v-if="confirm.kind === 'batch'" class="tnum">
            {{
              t('decide.confirmBatch', {
                documents: tn('count.document', confirm.documents),
                debit: amt(confirm.debit),
                credit: amt(confirm.credit),
              })
            }}
          </p>
          <p v-else-if="approveSentence && choice === 'approve'">
            {{ approveSentence }}
          </p>
          <p v-else>
            {{
              t('decide.confirmSingle', {
                schemaName: documentTypeName(
                  t,
                  confirm.schemaName,
                  confirm.content
                ),
                name: confirm.name,
              })
            }}
          </p>
        </template>
        <div class="space-y-2">
          <p class="font-semibold" data-test="confirm-as">
            <!-- v2 (Product/UX S4 4): "As Mai Tran"; a Delegate by kind. -->
            {{
              t('decide.confirmAs', {
                label:
                  input?.approverKind === 'delegate'
                    ? t('decision.label', {
                        kind: t('approverKind.delegate'),
                        id: input.approverId,
                      })
                    : input?.approverId ?? '',
              })
            }}
          </p>
          <p
            v-if="ownNote && choice === 'approve'"
            class="font-semibold"
            data-test="confirm-own"
          >
            {{ t(ownNote, { name: draftedBy ?? '' }) }}
          </p>
          <!-- Issue 360: which passkey signs; asked only if there are more. -->
          <template
            v-if="session.device && choice === 'approve' && !decidedElsewhere"
          >
            <p data-test="confirm-passkey">{{ t('device.signs') }}</p>
            <div v-if="passkeys.length > 1" class="space-y-2">
              <Label for="decide-passkey">{{ t('device.which') }}</Label>
              <Select
                id="decide-passkey"
                v-model="passkey"
                :disabled="sending"
                data-test="passkey"
              >
                <option v-for="p in passkeys" :key="p.name" :value="p.name">
                  {{ p.deviceName }} ({{ p.name }})
                </option>
              </Select>
            </div>
          </template>
          <!-- ui r180: decided elsewhere, this reason was never sent. -->
          <p
            v-if="!decidedElsewhere"
            class="whitespace-pre-wrap break-words"
            data-test="confirm-reason"
          >
            {{ t('decide.confirmReason', { reason: input?.reason ?? '' }) }}
          </p>
          <!-- Issue 328: said before a cancel is rejected. -->
          <p
            v-if="cancel && choice === 'reject' && !decidedElsewhere"
            class="font-semibold"
            data-test="confirm-keep-final"
          >
            {{ t('decide.keepIsFinal') }}
          </p>
          <p
            v-if="triesPosting || unanswered"
            role="status"
            class="text-sm text-text-muted"
            data-test="confirm-trying"
          >
            {{
              sending
                ? t(
                    unanswered
                      ? 'decide.reading'
                      : cancel
                      ? 'decide.tryingCancel'
                      : 'decide.trying'
                  )
                : ''
            }}
          </p>
          <Alert
            v-if="error"
            tone="error"
            tabindex="-1"
            class="ring-inside"
            data-test="confirm-error"
            >{{ error }}</Alert
          >
        </div>
        <template #footer>
          <Button
            v-if="decidedElsewhere"
            variant="primary"
            data-test="show-decision"
            @click="showDecision"
          >
            {{ t('decide.already.show') }}
          </Button>
          <Button
            v-else-if="unanswered"
            variant="primary"
            data-test="read-decision"
            :loading="sending"
            @click="readDecision"
          >
            {{ t('decide.readDecision') }}
          </Button>
          <template v-else>
            <Button
              :variant="refusedToPost ? 'primary' : 'outline'"
              :disabled="sending"
              data-test="confirm-cancel"
              @click="goBack"
            >
              {{ t('decide.cancel') }}
            </Button>
            <Button
              v-if="!refusedToPost"
              :variant="confirmDanger ? 'destructive' : 'primary'"
              data-test="confirm-send"
              :loading="sending"
              @click="send"
            >
              {{ sending ? t('decide.sending') : t(confirmWords) }}
            </Button>
          </template>
        </template>
      </Dialog>
    </template>
  </Card>
</template>

<style>
/* The dialog's body scrolls, so it cuts off a ring drawn outside. */
.ring-inside:focus-visible {
  outline-offset: -2px;
}
.radio {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.quick-chip.ui-btn[data-size='sm'] {
  /* v2 (Product/UX S4 2): a long phrase wraps and the chip grows. */
  height: auto;
  min-height: 2.25rem;
  padding-top: 0.375rem;
  padding-bottom: 0.375rem;
  white-space: normal;
  text-align: left;
}
.radio input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--color-accent);
}
</style>
