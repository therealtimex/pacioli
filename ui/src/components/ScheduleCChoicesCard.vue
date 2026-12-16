<script setup lang="ts">
/**
 * issue 172 (task us2; Product/UX PRODUCTUX-1): "Questions on Schedule C
 * for {year}" on the Schedule C page, above the 1099-received form (S4-1).
 * Lines F, I and J and the section 471(c) inventory treatment, each with
 * its answer, or "Not set" (nothing is assumed).
 *
 * - The answers in a definition list (scoped CSS: label beside answer,
 *   stacked under 640, Q2), then one button row after them (S4-2): the
 *   owner's Set (nothing stated) or Change; a named approver or viewer
 *   reads "Only the owner states these." in its place.
 * - Line I is the books' (the suppliers marked as needing a 1099), never
 *   editable. Task n99 (Product/UX n99 S3-3): its link to the Forms 1099
 *   page for the year, and its way out, fit who reads: the owner marks
 *   suppliers there; a named approver asks the owner; a viewer, who
 *   doesn't get that page, has no link.
 * - The owner's form: one radio group each for F (with the "Which
 *   method?" field under it, Other only), inventory and J (only when I is
 *   yes), one option per line, "Not set" last (S4-3). Save POSTs only the
 *   groups that changed (`scheduleCChoices`, one approver action).
 * - Focus: Change → the first group's checked radio (S4-4); Cancel or
 *   Esc → back to Change; Save → the notice; a refusal → its field.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { ownerAct } from '../lib/companies';
import { day } from '../lib/format';
import { ApiError } from '../lib/api';
import {
  headerPicks,
  headerRows,
  OTHER_METHOD_MAX,
  scheduleCChoicesBody,
  type HeaderPicks,
  type Said,
  type ScheduleCHeader,
} from '../lib/scheduleC';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  year: string;
  header: ScheduleCHeader;
  /** The owner's sign-in: Set / Change. */
  owner?: boolean;
}>();
const emit = defineEmits<{
  /** Saved: the page reads the summary again. */
  (e: 'saved'): void;
}>();

const P = 'sc-hdr';
const h = computed(() => props.header);
const jAsked = computed(() => h.value.lineJ.asked);
const anyStated = computed(
  () =>
    h.value.lineF.from === 'saved' ||
    h.value.inventory471c.from === 'saved' ||
    h.value.lineJ.from === 'saved'
);

/* ---- the read state ---- */
const rows = computed(() => headerRows(h.value, props.year, day));
/** Task n99 S3-3: who reads the card. */
const viewer = computed(() => session.role === 'viewer');
const NONE_MARKED = 'scheduleC.hdr.iNoneMarked';
const say = (w: Said) =>
  t(
    w.key === NONE_MARKED && !props.owner
      ? `${NONE_MARKED}${viewer.value ? 'Viewer' : 'Approver'}`
      : w.key,
    w.vars
  );

/* ---- the owner's form ---- */
const open = ref(false);
const picks = ref<HeaderPicks>(headerPicks(props.header));
const otherIssue = ref('');
const error = ref('');
const notice = ref('');
const sending = ref(false);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

const radioId = (group: string, value: string) =>
  `${P}-${group}-${value || 'none'}`;

async function start() {
  otherIssue.value = '';
  error.value = '';
  notice.value = '';
  picks.value = headerPicks(props.header);
  open.value = true;
  // S4-4: the first group's checked radio, where the arrow keys work.
  await focus(radioId('f', picks.value.method));
}
async function cancel() {
  open.value = false;
  otherIssue.value = '';
  error.value = '';
  await focus(`${P}-open`);
}

async function save() {
  otherIssue.value = '';
  error.value = '';
  const now = picks.value;
  const words = now.other.trim();
  if (now.method === 'other' && (!words || words.length > OTHER_METHOD_MAX)) {
    otherIssue.value = t('scheduleC.hdr.otherNeeded');
    await focus(`${P}-other`);
    return;
  }
  const body = scheduleCChoicesBody(
    props.year,
    headerPicks(props.header),
    now,
    jAsked.value
  );
  if (!body) {
    notice.value = t('scheduleC.hdr.unchanged');
    open.value = false;
    await focus(`${P}-notice`);
    return;
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      scheduleCChoices: body as never,
      ...ownerAct(session.name, t('scheduleC.hdr.reason', { year: props.year })),
    });
    const r = out.scheduleCChoicesRequest;
    notice.value =
      r?.changed && r.actionId
        ? t('scheduleC.hdr.saved', { id: r.actionId })
        : t('scheduleC.hdr.unchanged');
    open.value = false;
    emit('saved');
    await focus(`${P}-notice`);
  } catch (err) {
    const reason =
      err instanceof ApiError
        ? String(
            (err.details as Record<string, unknown> | undefined)?.reason ?? ''
          )
        : '';
    if (reason === 'SCHEDULE_C_CHOICES_OTHER_WORDS') {
      otherIssue.value = t('scheduleC.hdr.otherNeeded');
      await focus(`${P}-other`);
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

/** Another year is a new reading: the last save's notice goes. */
watch(
  () => props.year,
  () => {
    notice.value = '';
    open.value = false;
  }
);

const METHODS = [
  ['cash', 'scheduleC.hdr.cash'],
  ['accrual', 'scheduleC.hdr.accrual'],
  ['other', 'scheduleC.hdr.methodOther'],
  ['', 'scheduleC.hdr.notSet'],
] as const;
const INVENTORIES = [
  ['inventory', 'scheduleC.hdr.invInventory'],
  ['supplies', 'scheduleC.hdr.invSupplies'],
  ['books', 'scheduleC.hdr.invBooks'],
  ['', 'scheduleC.hdr.notSet'],
] as const;
const FILED = [
  ['yes', 'scheduleC.hdr.yes'],
  ['no', 'scheduleC.hdr.no'],
  ['', 'scheduleC.hdr.notSet'],
] as const;
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="sc-hdr">
    <h2 class="text-lg font-semibold">
      {{ t('scheduleC.hdr.title', { year }) }}
    </h2>
    <Alert
      v-if="notice"
      :id="`${P}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="sc-hdr-notice"
      >{{ notice }}</Alert
    >

    <dl v-if="!open" class="sc-hdr-list" data-test="sc-hdr-list">
      <template v-for="r in rows" :key="r.id">
        <dt>{{ t(r.label) }}</dt>
        <dd :data-test="`sc-hdr-${r.id}`">
          <span>{{ say(r.answer) }}</span>
          <span
            v-if="r.more"
            class="block text-text-muted"
            :data-test="`sc-hdr-${r.id}-more`"
            >{{ say(r.more) }}</span
          >
          <RouterLink
            v-if="r.id === 'i' && !viewer"
            class="block link"
            :to="{ path: '/form-1099', query: { year } }"
            data-test="sc-hdr-i-link"
            >{{ t('scheduleC.hdr.iLink', { year }) }}</RouterLink
          >
        </dd>
      </template>
    </dl>

    <div v-if="!open" class="flex flex-col gap-2 sm:flex-row">
      <Button
        v-if="owner"
        :id="`${P}-open`"
        variant="outline"
        size="sm"
        class="w-full sm:w-auto"
        data-test="sc-hdr-open"
        @click="start"
        >{{
          anyStated ? t('scheduleC.hdr.change') : t('scheduleC.hdr.set')
        }}</Button
      >
      <p v-else class="text-sm" data-test="sc-hdr-not-owner">
        {{ t('scheduleC.hdr.ownerOnly') }}
      </p>
    </div>

    <form
      v-if="owner && open"
      class="space-y-4"
      novalidate
      data-test="sc-hdr-form"
      @submit.prevent="save"
      @keydown.esc.prevent="cancel"
    >
      <fieldset class="space-y-2" data-test="sc-hdr-form-f">
        <legend class="text-sm font-medium">{{ t('scheduleC.hdr.f') }}</legend>
        <label v-for="[v, key] in METHODS" :key="v" class="radio break-words">
          <input
            :id="radioId('f', v)"
            type="radio"
            name="sc-hdr-f"
            :value="v"
            :checked="picks.method === v"
            autocomplete="off"
            :data-test="`sc-hdr-f-${v || 'none'}`"
            @change="picks.method = v"
          />
          <span class="min-w-0 flex-1">{{ t(key) }}</span>
        </label>
        <div v-if="picks.method === 'other'" class="space-y-1 sm:max-w-sm">
          <Label :for="`${P}-other`">{{ t('scheduleC.hdr.otherLabel') }}</Label>
          <Input
            :id="`${P}-other`"
            v-model="picks.other"
            :maxlength="OTHER_METHOD_MAX"
            autocomplete="off"
            :aria-invalid="otherIssue ? true : undefined"
            :aria-describedby="otherIssue ? `${P}-other-issue` : undefined"
            data-test="sc-hdr-other"
          />
          <FieldError
            v-if="otherIssue"
            :id="`${P}-other-issue`"
            field="other"
            data-test="sc-hdr-other-issue"
            >{{ otherIssue }}</FieldError
          >
        </div>
      </fieldset>

      <fieldset class="space-y-2" data-test="sc-hdr-form-inv">
        <legend class="text-sm font-medium">
          {{ t('scheduleC.hdr.inv') }}
        </legend>
        <label
          v-for="[v, key] in INVENTORIES"
          :key="v"
          class="radio break-words"
        >
          <input
            :id="radioId('inv', v)"
            type="radio"
            name="sc-hdr-inv"
            :value="v"
            :checked="picks.inventory === v"
            autocomplete="off"
            :data-test="`sc-hdr-inv-${v || 'none'}`"
            @change="picks.inventory = v"
          />
          <span class="min-w-0 flex-1">{{ t(key) }}</span>
        </label>
      </fieldset>

      <fieldset v-if="jAsked" class="space-y-2" data-test="sc-hdr-form-j">
        <legend class="text-sm font-medium">{{ t('scheduleC.hdr.j') }}</legend>
        <label v-for="[v, key] in FILED" :key="v" class="radio break-words">
          <input
            :id="radioId('j', v)"
            type="radio"
            name="sc-hdr-j"
            :value="v"
            :checked="picks.filed === v"
            autocomplete="off"
            :data-test="`sc-hdr-j-${v || 'none'}`"
            @change="picks.filed = v"
          />
          <span class="min-w-0 flex-1">{{ t(key) }}</span>
        </label>
      </fieldset>

      <Alert v-if="error" tone="error" data-test="sc-hdr-error">{{
        error
      }}</Alert>
      <div class="flex flex-col gap-2 sm:flex-row">
        <Button
          type="submit"
          variant="outline"
          class="w-full sm:w-auto"
          :loading="sending"
          data-test="sc-hdr-save"
          >{{ t('scheduleC.hdr.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          class="w-full sm:w-auto"
          :disabled="sending"
          data-test="sc-hdr-cancel"
          @click="cancel"
          >{{ t('scheduleC.hdr.cancel') }}</Button
        >
      </div>
    </form>
  </Card>
</template>

<style scoped>
/* PRODUCTUX-1 Q2: the label beside its answer, stacked under 640. */
.sc-hdr-list {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.5rem 1rem;
  font-size: 0.875rem;
}
.sc-hdr-list dt {
  color: var(--color-text-muted);
}
.sc-hdr-list dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: break-word;
}
@media (max-width: 639px) {
  .sc-hdr-list {
    grid-template-columns: 1fr;
    gap: 0.125rem;
  }
  .sc-hdr-list dd + dt {
    margin-top: 0.5rem;
  }
}
</style>
