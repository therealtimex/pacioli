<script setup lang="ts">
/**
 * issue 174 (task us6; Product/UX us6 ask 1): "1099 forms received" on the
 * Schedule C page, under the questions card. The year's 1099-NEC and 1099-K
 * forms as saved, one row each (form, payer, amount, note, and "Recorded
 * by the agent" for the agent's), a table that becomes cards on a narrow
 * page (tbl-cards-content). Never booked; line 1 never moves for them.
 *
 * - The owner: Add a form after the list (S4), opening its form in the
 *   button's place; Change opens the form in place of the row (a full-width
 *   row); Remove asks in a small dialog. One form at a time. Each save is
 *   one POST of `received1099` (one approver action), then the summary is
 *   read again, keeping the section (the page's `saved`).
 * - A named approver or a viewer: the list, and "Only the owner changes
 *   these."
 * - S3-1: the form's name stays whole ("1099-NEC" never breaks at its
 *   hyphen). S3-2: Change fills the stored amount ("12500.00"), and
 *   "Nothing changed" compares by value. S3-3: after Remove (its row gone),
 *   and after Save, focus goes to the notice. S3-4: the match is far below
 *   on the sheet, so the section says when the forms are above line 1, and
 *   links to the statement when one is needed.
 * - Focus: Add or Change → the form's first field; Cancel or Esc → the
 *   button that opened it; a refusal → its field.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { ownerAct } from '../lib/companies';
import { ApiError } from '../lib/api';
import { amt } from '../lib/format';
import {
  received1099Body,
  received1099Refusal,
  receivedDraft,
  receivedIssues,
  type Received1099,
  type Received1099Body,
  type ReceivedDraft,
  type ReceivedForm1099,
} from '../lib/scheduleC';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import Received1099Form from './Received1099Form.vue';

const props = defineProps<{
  year: string;
  received: Received1099;
  /** The summary's currency (USD), for the amounts. */
  currency?: string;
  /** The owner's sign-in: Add, Change, Remove. */
  owner?: boolean;
}>();
const emit = defineEmits<{
  /** Saved: the page reads the summary again. */
  (e: 'saved'): void;
}>();

const P = 'sc-rcv';
const money = (v: string) => amt(v, props.currency);
/** Only saved forms are listed (the page passes none in the call). */
const forms = computed(() => props.received.forms.filter((f) => f.entry));

/* ---- the form: adding (entry null) or changing one ---- */
const editing = ref<{ entry: string | null } | null>(null);
const draft = ref<ReceivedDraft>(receivedDraft());
const issues = ref<{ payer?: string; amount?: string; note?: string }>({});
const error = ref('');
const notice = ref('');
const sending = ref(false);
/** The form being removed: its dialog is open. */
const removing = ref<ReceivedForm1099 | null>(null);
const removeError = ref('');

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
const rowButton = (what: 'change' | 'remove', entry: string) =>
  `${P}-${what}-${entry}`;
const named = (f: ReceivedForm1099) => ({ form: f.form, payer: f.payer });

function clear() {
  issues.value = {};
  error.value = '';
  notice.value = '';
}
async function startAdd() {
  clear();
  draft.value = receivedDraft();
  editing.value = { entry: null };
  await focus(`${P}-form-${draft.value.form}`);
}
async function startChange(f: ReceivedForm1099) {
  clear();
  draft.value = receivedDraft(f);
  editing.value = { entry: f.entry };
  await focus(`${P}-form-${draft.value.form}`);
}
async function cancel() {
  const was = editing.value;
  editing.value = null;
  issues.value = {};
  error.value = '';
  await focus(was?.entry ? rowButton('change', was.entry) : `${P}-add`);
}

const reason = () => t('scheduleC.rcv.reason', { year: props.year });

/** One POST; the notice says what it did. Throws the server's refusal. */
async function send(body: Received1099Body) {
  const out = await api.setApprovalSettings(token(), {
    received1099: body,
    ...ownerAct(session.name, reason()),
  });
  const r = out.received1099Request;
  notice.value =
    r?.changed && r.actionId
      ? t('scheduleC.rcv.saved', { id: r.actionId })
      : t('scheduleC.rcv.unchanged');
  emit('saved');
}

const reasonOf = (err: unknown) =>
  err instanceof ApiError
    ? String(
        (err.details as Record<string, unknown> | undefined)?.reason ?? ''
      )
    : '';

/**
 * The form was removed meanwhile (the agent, or the owner in another tab):
 * close the form or the question, say so, and read the list again.
 */
async function goneMeanwhile(err: unknown) {
  if (reasonOf(err) !== 'RECEIVED_1099_NO_ENTRY') return false;
  editing.value = null;
  removing.value = null;
  notice.value = t('scheduleC.rcv.gone');
  emit('saved');
  await focus(`${P}-notice`);
  return true;
}

async function save() {
  issues.value = {};
  error.value = '';
  const found = receivedIssues(draft.value);
  if (found.payer || found.amount || found.note) {
    issues.value = {
      ...(found.payer ? { payer: t(`scheduleC.rcv.${found.payer}`) } : {}),
      ...(found.amount ? { amount: t('scheduleC.badAmount') } : {}),
      ...(found.note ? { note: t('scheduleC.rcv.noteLong') } : {}),
    };
    await focus(
      `${P}-${found.payer ? 'payer' : found.amount ? 'amount' : 'note'}`
    );
    return;
  }
  const was = editing.value?.entry
    ? forms.value.find((f) => f.entry === editing.value?.entry) ?? null
    : null;
  const body = received1099Body(props.year, draft.value, was);
  if (!body) {
    notice.value = t('scheduleC.rcv.unchanged');
    editing.value = null;
    await focus(`${P}-notice`);
    return;
  }
  sending.value = true;
  try {
    await send(body);
    editing.value = null;
    await focus(`${P}-notice`);
  } catch (err) {
    if (await goneMeanwhile(err)) return;
    const refusal = received1099Refusal(reasonOf(err));
    if (refusal?.field) {
      issues.value = { [refusal.field]: t(refusal.key) };
      await focus(`${P}-${refusal.field}`);
    } else {
      // PUX us6 ask 2 S3-1: a refusal of no field (too many, the server
      // unreachable) is said inside the open form, and takes focus.
      error.value = refusal ? t(refusal.key) : handleError(err);
      await focus(`${P}-form-error`);
    }
  } finally {
    sending.value = false;
  }
}

function askRemove(f: ReceivedForm1099) {
  clear();
  removeError.value = '';
  removing.value = f;
}
async function sendRemove() {
  const f = removing.value;
  const body = f && received1099Body(props.year, null, f);
  if (!body) return;
  removeError.value = '';
  sending.value = true;
  try {
    await send(body);
    removing.value = null;
    // S3-3: the row is gone; the notice takes focus, as after Save.
    await focus(`${P}-notice`);
  } catch (err) {
    if (await goneMeanwhile(err)) return;
    const refusal = received1099Refusal(reasonOf(err));
    removeError.value = refusal ? t(refusal.key) : handleError(err);
  } finally {
    sending.value = false;
  }
}

/** S3-4: the sheet's statement, far below: scroll there and focus it. */
function toStatement() {
  const el = document.getElementById('schedule-c-statement');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}

/** Another year is a new reading: the form and the last notice go. */
watch(
  () => props.year,
  () => {
    notice.value = '';
    editing.value = null;
  }
);
</script>

<template>
  <section
    class="space-y-3"
    aria-labelledby="schedule-c-1099-title"
    data-test="schedule-c-1099-form"
  >
    <h2
      id="schedule-c-1099-title"
      class="text-lg font-semibold"
      data-test="schedule-c-1099-title"
    >
      {{ t('scheduleC.received1099Title') }}
    </h2>
    <p class="text-sm text-text-muted">
      {{ t('scheduleC.received1099Help') }}
    </p>
    <Alert
      v-if="notice"
      :id="`${P}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="sc-rcv-notice"
      >{{ notice }}</Alert
    >

    <p v-if="!forms.length" class="text-sm" data-test="sc-rcv-empty">
      {{ t('scheduleC.rcv.empty', { year }) }}
    </p>
    <div v-else class="overflow-x-auto">
      <table
        class="tbl tbl-cards tbl-cards-content w-full"
        role="table"
        data-test="sc-rcv-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('scheduleC.rcv.formCol') }}</th>
            <th role="columnheader">{{ t('scheduleC.rcv.payerCol') }}</th>
            <th class="num" role="columnheader">
              {{ t('scheduleC.rcv.amountCol') }}
            </th>
            <th role="columnheader">{{ t('scheduleC.rcv.noteCol') }}</th>
            <th v-if="owner" role="columnheader">
              <span class="sr-only">{{ t('scheduleC.rcv.actions') }}</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <template v-for="f in forms" :key="f.entry!">
            <tr
              v-if="owner && editing?.entry === f.entry"
              role="row"
              data-test="sc-rcv-editing"
            >
              <td role="cell" :colspan="5" data-test="sc-rcv-edit-cell">
                <Received1099Form
                  v-model="draft"
                  :title="t('scheduleC.rcv.changeName', named(f))"
                  :issues="issues"
                  :error="error"
                  :sending="sending"
                  @save="save"
                  @cancel="cancel"
                />
              </td>
            </tr>
            <tr
              v-else
              role="row"
              :data-entry="f.entry"
              :data-form="f.form"
              data-test="sc-rcv-row"
            >
              <td role="cell" :data-label="t('scheduleC.rcv.formCol')">
                <span class="whitespace-nowrap font-medium">{{ f.form }}</span>
              </td>
              <td role="cell" :data-label="t('scheduleC.rcv.payerCol')">
                <span class="break-words">{{ f.payer }}</span>
                <span
                  v-if="f.recordedBy === 'agent'"
                  class="block text-xs text-text-muted"
                  data-test="sc-rcv-by-agent"
                  >{{ t('scheduleC.rcv.byAgent') }}</span
                >
              </td>
              <td
                role="cell"
                class="num tnum"
                :data-label="t('scheduleC.rcv.amountCol')"
              >
                {{ money(f.amount) }}
              </td>
              <!-- PUX us6 S4: a card leaves the note line out when there's
                   no note; the table keeps its dash. -->
              <td
                role="cell"
                :class="{ 'cell-none': !f.note }"
                :data-label="t('scheduleC.rcv.noteCol')"
                data-test="sc-rcv-note-cell"
              >
                <span class="break-words">{{ f.note ?? '—' }}</span>
              </td>
              <td v-if="owner" role="cell">
                <div class="flex flex-wrap gap-2">
                  <Button
                    :id="rowButton('change', f.entry!)"
                    variant="outline"
                    size="sm"
                    :aria-label="t('scheduleC.rcv.changeName', named(f))"
                    :disabled="!!editing || sending"
                    data-test="sc-rcv-change"
                    @click="startChange(f)"
                    >{{ t('scheduleC.rcv.change') }}</Button
                  >
                  <Button
                    :id="rowButton('remove', f.entry!)"
                    variant="outline"
                    size="sm"
                    :aria-label="t('scheduleC.rcv.removeName', named(f))"
                    :disabled="!!editing || sending"
                    data-test="sc-rcv-remove"
                    @click="askRemove(f)"
                    >{{ t('scheduleC.rcv.remove') }}</Button
                  >
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <p v-if="forms.length" class="text-sm" data-test="sc-rcv-totals">
      {{
        t('scheduleC.received1099Total', {
          nec: money(received.totals.nec),
          k: money(received.totals.k),
          total: money(received.total),
          line1: money(received.line1),
        })
      }}
    </p>
    <p
      v-if="forms.length && received.overLine1"
      class="text-sm font-semibold text-status-warn-fg"
      data-test="sc-rcv-over"
    >
      {{
        t('scheduleC.rcv.over', {
          amount: money(received.match.difference),
        })
      }}
      <button
        v-if="received.statement"
        type="button"
        class="link font-normal"
        data-test="sc-rcv-to-statement"
        @click="toStatement"
      >
        {{ t('scheduleC.rcv.toStatement') }}
      </button>
    </p>

    <Received1099Form
      v-if="owner && editing && !editing.entry"
      v-model="draft"
      :title="t('scheduleC.rcv.add')"
      :issues="issues"
      :error="error"
      :sending="sending"
      @save="save"
      @cancel="cancel"
    />

    <div v-if="!(owner && editing && !editing.entry)">
      <Button
        v-if="owner"
        :id="`${P}-add`"
        variant="outline"
        size="sm"
        class="w-full sm:w-auto"
        :disabled="!!editing || sending"
        data-test="sc-rcv-add"
        @click="startAdd"
        >{{ t('scheduleC.rcv.add') }}</Button
      >
      <p v-else-if="!owner" class="text-sm" data-test="sc-rcv-not-owner">
        {{ t('scheduleC.rcv.ownerOnly') }}
      </p>
    </div>

    <Dialog
      id="sc-rcv-remove-dialog"
      :open="!!removing"
      role="alertdialog"
      data-test="sc-rcv-remove-dialog"
      @close="removing = null"
    >
      <template #title>{{
        removing ? t('scheduleC.rcv.removeTitle', named(removing)) : ''
      }}</template>
      <template #description>
        <p>{{ t('scheduleC.rcv.removeWhat') }}</p>
      </template>
      <Alert v-if="removeError" tone="error" data-test="sc-rcv-remove-error">{{
        removeError
      }}</Alert>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="sc-rcv-remove-cancel"
          @click="removing = null"
          >{{ t('scheduleC.rcv.cancel') }}</Button
        >
        <Button
          variant="destructive"
          :loading="sending"
          data-test="sc-rcv-remove-send"
          @click="sendRemove"
          >{{ t('scheduleC.rcv.remove') }}</Button
        >
      </template>
    </Dialog>
  </section>
</template>
