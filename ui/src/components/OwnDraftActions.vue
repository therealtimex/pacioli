<script setup lang="ts">
/**
 * #11: what a person does with a draft they saved in the UI. Three calls to
 * the approval core (agent-tools/approverHttp.ts), each with the approver
 * token:
 *
 *   request  POST /api/approvals/request { draftedBy, reason, schemaName, name }
 *   decide   POST /api/approvals/APR-…/decide (approve, as the Human)
 *   post     POST /api/approvals/APR-…/post { postedBy }
 *
 * - "Approve and post" asks for approval first, so the confirmation shows
 *   the request's stored snapshot and hash (what will be signed and posted),
 *   never the form. It says this approves your own draft and that the
 *   decision is recorded as self-approved. Then decide and post.
 * - "Ask for approval" only asks: someone else approves it on its approval
 *   page, and its drafter posts it there.
 * - With "Require a second approver" on, only "Ask for approval" is offered.
 * - The core's refusals (SELF_APPROVAL_REFUSED, SECOND_APPROVER_REQUIRED,
 *   FORBIDDEN, APPROVAL_*) are said in words in the step that met them.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, isTokenRefusal } from '../lib/api';
import { refusalText, requestReason } from '../lib/ownDraft';
import { signedSources, sizeParts, typeName } from '../lib/sources';
import { num } from '../lib/format';
import {
  otherFindings,
  shownFindings,
  shownUnavailable,
} from '../lib/controlFindings';
import { isNotesChanged } from '../lib/notesShown';
import { session, t } from '../lib/session';
import {
  approvalApproveBlockers,
  approvalImbalance,
  type Approval,
} from '../lib/view';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';
import ControlFindingsNote from './ControlFindingsNote.vue';
import DocumentContent from './DocumentContent.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  schemaName: 'JournalEntry' | 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  /** What it is, for the request's reason (the remark or the party). */
  summary: string;
}>();
const emit = defineEmits<{
  (e: 'posted', approval: Approval): void;
  /**
   * Issue 231 part 2 (Product/UX S2, S3-1 as built): a request now exists
   * (asked, or Approve and post cancelled: the request stays), so the page
   * can stop changes or read the draft again.
   */
  (e: 'asked', approval: Approval): void;
}>();

const router = useRouter();
const secondRequired = ref<boolean | null>(null);
const approval = ref<Approval | null>(null);
const busy = ref<'' | 'request' | 'ask' | 'confirm'>('');
const error = ref('');
const confirming = ref(false);
const reason = ref('');
const confirmError = ref('');
const asked = ref<Approval | null>(null);
const posted = ref<Approval | null>(null);

onMounted(async () => {
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch (err) {
    error.value = handleError(err);
  }
});

/**
 * Issue 231 part 3 (Product/UX S3-1 of part 2): the files the request signed,
 * listed in the confirmation: names and sizes, the hash muted.
 */
const files = computed(() => signedSources(approval.value?.snapshot) ?? []);
const size = (bytes: number) => {
  const p = sizeParts(bytes);
  return `${num(p.value)} ${t(p.unit)}`;
};

/**
 * Task small75: of the notes beside what posts, this confirmation shows the
 * control findings, as an entry by hand without a file always has one. With
 * any other, it is decided on its own page, where they all are.
 */
const SHOWN_HERE = ['controlFindings', 'controlFindingsUnavailable'];
const others = ref(false);
const readFirst = computed(() => {
  const a = approval.value;
  if (a?.status !== 'pending') return false;
  if (others.value) return true;
  if (!a.notesShown?.own) return false;
  const { fields } = a.notesShown;
  return !fields || fields.some((f) => !SHOWN_HERE.includes(f) || !(f in a));
});
const findingsUnavailable = computed(() =>
  shownUnavailable(
    approval.value?.schemaName,
    approval.value?.controlFindingsUnavailable
  )
);
const blockers = computed(() =>
  approval.value ? approvalApproveBlockers(approval.value) : []
);

function explain(err: unknown, fallback: string): string {
  return err instanceof ApiError && !isTokenRefusal(err)
    ? refusalText(err, fallback, t)
    : handleError(err);
}

async function request(): Promise<Approval> {
  const out = await api.requestApproval(token(), {
    draftedBy: session.name,
    reason: requestReason(session.name, props.summary),
    schemaName: props.schemaName,
    name: props.name,
  });
  return out.approval;
}

async function startApprove() {
  error.value = '';
  confirmError.value = '';
  busy.value = 'request';
  try {
    others.value = false;
    const requested = await request();
    // With its notes, and the mark of the same read.
    approval.value = requested.notesShown?.own
      ? (await api.getApproval(token(), requested.id)).approval
      : requested;
    confirming.value = true;
  } catch (err) {
    error.value = explain(err, 'own.requestFailed');
  } finally {
    busy.value = '';
  }
}

async function askOnly() {
  error.value = '';
  busy.value = 'ask';
  try {
    asked.value = await request();
    emit('asked', asked.value);
    await focusAsked();
  } catch (err) {
    error.value = explain(err, 'own.requestFailed');
  } finally {
    busy.value = '';
  }
}

async function confirm() {
  const a = approval.value;
  if (!a || !reason.value.trim()) return;
  busy.value = 'confirm';
  confirmError.value = '';
  try {
    const tk = token();
    // Already approved (a post refused earlier, then retried): post only.
    if (a.status !== 'approved') {
      const out = await api.decide(tk, a.id, {
        decision: 'approve',
        approverKind: 'human',
        approverId: session.name,
        reason: reason.value.trim(),
        ...(a.notesShown ? { notesShown: a.notesShown } : {}),
      });
      if (out.approval) approval.value = out.approval;
    }
    const done = await api.postApproval(tk, a.id, session.name);
    posted.value = done.approval;
    confirming.value = false;
    emit('posted', done.approval);
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=own-posted]')?.focus();
  } catch (err) {
    others.value = isNotesChanged(err);
    confirmError.value = others.value ? '' : explain(err, 'own.failed');
    // The decision may have been recorded before the post was refused.
    try {
      approval.value = (await api.getApproval(token(), a.id)).approval;
    } catch {
      /* the error above is the one to read */
    }
    await nextTick();
    document
      .querySelector<HTMLElement>(
        '[data-test=own-confirm-error], [data-test=own-read-first]'
      )
      ?.focus();
  } finally {
    busy.value = '';
  }
}

/** Its page, at the first note (Product/UX, task small75). */
function openNotes() {
  if (!approval.value) return;
  void router.push({
    name: 'detail',
    params: { id: approval.value.id },
    query: { at: 'notes' },
  });
}

function cancel() {
  confirming.value = false;
  // The request stays, pending (or approved): its page lists it.
  if (approval.value) {
    asked.value = approval.value;
    emit('asked', approval.value);
    void focusAsked();
  }
}

/**
 * Sweep 12-19 item 28 (Product/UX 231 p2 S4-2): the buttons go once a
 * request exists, so focus goes to the line that says it was asked, not to
 * the page's start. A page that reads the draft again moves it on itself.
 */
async function focusAsked() {
  await nextTick();
  if (typeof document === 'undefined') return;
  document.querySelector<HTMLElement>('[data-test=own-asked]')?.focus();
}
</script>

<template>
  <div class="space-y-3" data-test="own-draft">
    <Alert v-if="posted" tone="ok" tabindex="-1" data-test="own-posted">
      {{
        posted.selfApproved
          ? t('own.postedSelf', { name, id: posted.id })
          : t('own.posted', { name, id: posted.id })
      }}
      <router-link
        :to="{ name: 'detail', params: { id: posted.id } }"
        class="link ml-1"
        >{{ t('own.openApproval') }}</router-link
      >
    </Alert>
    <template v-else>
      <Alert v-if="secondRequired" tone="info" data-test="own-second-on">
        {{ t('own.secondOn') }}
      </Alert>
      <Alert v-if="asked" tone="info" tabindex="-1" data-test="own-asked">
        {{ t('own.asked', { id: asked.id }) }}
        <router-link
          :to="{ name: 'detail', params: { id: asked.id } }"
          class="link ml-1"
          >{{ t('own.openApproval') }}</router-link
        >
      </Alert>
      <Alert v-if="error" tone="error" data-test="own-error">{{ error }}</Alert>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="secondRequired === false"
          :loading="busy === 'request'"
          :disabled="Boolean(busy)"
          data-test="own-approve-post"
          @click="startApprove"
        >
          {{ t('draft.approvePost') }}
        </Button>
        <Button
          :variant="secondRequired ? 'primary' : 'outline'"
          :loading="busy === 'ask'"
          :disabled="Boolean(busy) || secondRequired === null"
          data-test="own-ask"
          @click="askOnly"
        >
          {{ t('own.ask') }}
        </Button>
      </div>
    </template>

    <!-- Approving your own draft: explicit dismissal. It shows what the
         request stored (the snapshot and hash that are signed and posted)
         and says the decision is recorded as self-approved. -->
    <Dialog
      id="own-confirm"
      :open="confirming"
      dismissal="explicit"
      role="alertdialog"
      wide
      data-test="own-confirm"
    >
      <template #title>
        <!-- Product/UX 231 p3 S4-2: the draft's number stays whole at 390. -->
        <WholeText
          :text="
            t(readFirst ? 'own.readFirstTitle' : 'draft.confirm.title', {
              name,
            })
          "
        />
      </template>
      <template #description>
        <p class="font-semibold" data-test="own-confirm-own">
          {{ t('draft.confirm.own') }}
        </p>
      </template>
      <div v-if="approval" class="space-y-3">
        <p class="text-sm">
          <span class="text-text-muted">{{ t('own.request') }}:</span>{{ ' '
          }}<span class="id">{{ approval.id }}</span>
        </p>
        <p class="text-sm flex gap-2 min-w-0">
          <span class="text-text-muted flex-shrink-0"
            >{{ t('single.hash') }}:</span
          >
          <span class="mono min-w-0 break-all" data-test="own-confirm-hash">{{
            approval.contentHash
          }}</span>
        </p>
        <p class="font-semibold">{{ t('draft.confirm.posts') }}</p>
        <DocumentContent
          :snapshot="approval.snapshot"
          :warning="approvalImbalance(approval)"
          :tax-rates="approval.taxRates"
          :after-tax-discount="approval.afterTaxDiscount"
        />
        <section class="space-y-1" data-test="own-confirm-files">
          <p class="font-semibold">{{ t('draft.confirm.files') }}</p>
          <ul v-if="files.length" class="space-y-1">
            <li
              v-for="f in files"
              :key="f.sha256 + f.fileName"
              class="text-sm min-w-0"
              data-test="own-confirm-file"
            >
              <span class="font-semibold break-all">{{ f.fileName }}</span
              >{{ ' '
              }}<span class="text-text-muted"
                >{{ typeName(f.mediaType) }} · {{ size(f.bytes) }}</span
              >
              <span class="block mono text-xs text-text-muted break-all">{{
                f.sha256
              }}</span>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-text-muted"
            data-test="own-confirm-no-files"
          >
            {{ t('draft.confirm.noFiles') }}
          </p>
        </section>
        <Alert v-if="blockers.length" tone="error" data-test="own-blockers">
          <p class="font-semibold">{{ t('decide.blocked') }}</p>
          <ul class="list-disc pl-5">
            <li v-for="b in blockers" :key="b">{{ t(b) }}</li>
          </ul>
        </Alert>
        <ControlFindingsNote
          v-if="
            !readFirst &&
            ((approval.controlFindings ?? []).length || findingsUnavailable)
          "
          :findings="shownFindings(approval.controlFindings)"
          :others="otherFindings(approval.controlFindings)"
          :unavailable="findingsUnavailable"
        />
        <Alert
          v-if="readFirst"
          tone="warn"
          tabindex="-1"
          data-test="own-read-first"
        >
          {{ t('own.readFirst', { id: approval.id }) }}
        </Alert>
        <div v-if="!readFirst" class="space-y-2">
          <Label for="own-confirm-reason">{{
            t('draft.confirm.reason')
          }}</Label>
          <Textarea
            id="own-confirm-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            autofocus
            :disabled="busy === 'confirm'"
            data-test="own-confirm-reason"
          />
        </div>
        <Alert
          v-if="confirmError"
          tone="error"
          tabindex="-1"
          data-test="own-confirm-error"
          >{{ confirmError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="busy === 'confirm'"
          data-test="own-confirm-cancel"
          @click="cancel"
        >
          {{ t('draft.confirm.cancel') }}
        </Button>
        <Button v-if="readFirst" data-test="own-open-notes" @click="openNotes">
          {{ t('own.openApproval') }}
        </Button>
        <Button
          v-else
          :loading="busy === 'confirm'"
          :disabled="!reason.trim() || blockers.length > 0"
          data-test="own-confirm-send"
          @click="confirm"
        >
          {{
            busy === 'confirm'
              ? t('draft.confirm.sending')
              : approval?.status === 'approved'
              ? t('own.postNow')
              : t('draft.confirm.send')
          }}
        </Button>
      </template>
    </Dialog>
  </div>
</template>
