<script setup lang="ts">
/**
 * Task n99 (issue 172 follow-ups; Product/UX n99 ask 1): the owner marks a
 * supplier as needing a 1099, or not, on the Forms 1099 page. Opened
 * inline under the payee's row (Change), beside an unmarked supplier
 * (Mark), or after the lists ("Mark a supplier", the supplier typed with
 * suggestions). One radio group each, one option per line:
 *
 * - Needs a 1099 (Yes / No). With No, Form, Box and TIN hide (Q3: the
 *   server keeps them); Yes again shows them as they were.
 * - Form, then the chosen form's boxes, with the IRS's words.
 * - The TIN (lead's Q1; Product/UX S2-2): a text input masked as dots
 *   (`-webkit-text-security`), not `type="password"`, so the browser never
 *   offers the sign-in key for it nor saves an SSN over it; autocomplete,
 *   spellcheck and capitals off. Never filled from the server (the last
 *   four only, under it); cleared on Save, Cancel and Esc. Show (task
 *   usu1) lifts the dots so the owner can check the 9 digits, and is off
 *   again whenever the TIN is cleared or hidden.
 *
 * Save sends only what changed (`payee1099`, one approver action);
 * nothing changed sends nothing. A refusal goes under its field, with
 * focus there. Saved and Cancel are the page's: it puts the notice in one
 * place at the top (S3-1) and focus back where the form was opened.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import {
  BOXES_1099,
  FORMS_1099,
  payee1099Body,
  payeeRefusal,
  picksOf,
  picksProblem,
  type Form1099Kind,
  type PayeeNow,
  type PayeePicks,
} from '../lib/form1099';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  /** The supplier's fields now; an empty party: "Mark a supplier". */
  now: PayeeNow;
  /** A prefix for the ids (one form open at a time). */
  idBase: string;
  /** Names to suggest first (the unmarked suppliers paid). */
  names?: string[];
}>();
const emit = defineEmits<{
  (
    e: 'saved',
    out: { party: string; changed: boolean; marked: boolean; form: string | null; box: string | null }
  ): void;
  (e: 'cancel'): void;
}>();

const P = computed(() => props.idBase);
const typed = computed(() => !props.now.party);
const picks = ref<PayeePicks>(picksOf(props.now));
const issue = ref<{ field: string; key: string } | null>(null);
const error = ref('');
const sending = ref(false);
/** Show is on: the typed TIN reads as digits. */
const tinShown = ref(false);

const found = partySuggester(async (text) => {
  const out = await api.partyNames(token(), text);
  return out.parties?.names ?? [];
});
const suggested = computed(() =>
  mergeNames(props.names ?? [], found.names.value)
);
function onParty(v: string) {
  picks.value.party = v;
  found.ask(v);
}

const boxes = computed(() =>
  picks.value.form ? Object.entries(BOXES_1099[picks.value.form]) : []
);
function pickForm(f: Form1099Kind) {
  if (picks.value.form === f) return;
  picks.value.form = f;
  // The old box isn't the new form's; NEC has one box.
  picks.value.box =
    f === props.now.form ? props.now.box : f === 'NEC' ? '1a' : null;
}

const id = (part: string) => `${P.value}-${part}`;
const radioId = (group: string, value: string) => id(`${group}-${value}`);

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById(target)?.focus();
}
const FIELD_ID: Record<string, string> = {
  party: 'party',
  form: 'form-NEC',
  box: 'box-first',
  tin: 'tin',
};
async function focusField(field: string) {
  if (field === 'box') {
    const first = boxes.value[0]?.[0];
    return focus(first ? radioId('box', first) : id('party'));
  }
  if (field === 'party' && !typed.value)
    return focus(radioId('needs', picks.value.is1099Payee ? 'yes' : 'no'));
  return focus(id(FIELD_ID[field] ?? 'party'));
}

/** The typed TIN goes as soon as it's sent or dropped. */
function forgetTin() {
  picks.value.tin = '';
  picks.value.removeTin = false;
  tinShown.value = false;
}
function pickNeeds(yes: boolean) {
  picks.value.is1099Payee = yes;
  tinShown.value = false;
}

async function save() {
  issue.value = null;
  error.value = '';
  const problem = picksProblem(picks.value);
  if (problem) {
    issue.value = { field: problem[0], key: problem[1] };
    await focusField(problem[0]);
    return;
  }
  const body = payee1099Body(props.now, picks.value);
  forgetTin();
  if (!body) {
    emit('saved', {
      party: picks.value.party.trim(),
      changed: false,
      marked: props.now.is1099Payee,
      form: props.now.form,
      box: props.now.box,
    });
    return;
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      payee1099: body,
      ...ownerAct(
        session.name,
        t('form1099.reason', { party: body.party })
      ),
    });
    const r = out.payee1099Request;
    found.stop();
    emit('saved', {
      party: body.party,
      changed: Boolean(r?.changed),
      marked: r?.after.is1099Payee ?? body.is1099Payee,
      form: r?.after.form1099 ?? null,
      box: r?.after.box1099 ?? null,
    });
  } catch (err) {
    const refusal = payeeRefusal(err);
    if (refusal) {
      issue.value = { field: refusal[0], key: refusal[1] };
      await focusField(refusal[0]);
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

function cancel() {
  forgetTin();
  found.stop();
  emit('cancel');
}

const issueFor = (field: string) =>
  issue.value?.field === field
    ? t(issue.value.key, { party: picks.value.party.trim() })
    : '';

onMounted(() =>
  focus(
    typed.value
      ? id('party')
      : radioId('needs', picks.value.is1099Payee ? 'yes' : 'no')
  )
);
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    :aria-labelledby="id('title')"
    data-test="p1099-form"
    @submit.prevent="save"
    @keydown.esc.prevent="cancel"
  >
    <h3 :id="id('title')" class="p1099-title text-base font-semibold">
      {{
        typed
          ? t('form1099.markOther')
          : t('form1099.f.title', { party: now.party })
      }}
    </h3>

    <div v-if="typed" class="space-y-1 sm:max-w-sm">
      <Label :for="id('party')">{{ t('form1099.f.party') }}</Label>
      <Input
        :id="id('party')"
        :model-value="picks.party"
        :list="id('parties')"
        autocomplete="off"
        maxlength="200"
        :aria-invalid="issueFor('party') ? true : undefined"
        :aria-describedby="issueFor('party') ? id('party-issue') : undefined"
        data-test="p1099-party"
        @update:model-value="onParty"
      />
      <datalist :id="id('parties')">
        <option v-for="n in suggested" :key="n" :value="n" />
      </datalist>
    </div>
    <FieldError
      v-if="issueFor('party')"
      :id="id('party-issue')"
      field="party"
      data-test="p1099-party-issue"
      >{{ issueFor('party') }}</FieldError
    >

    <fieldset class="space-y-2" data-test="p1099-needs">
      <legend class="text-sm font-medium">{{ t('form1099.f.needs') }}</legend>
      <label
        v-for="[v, key] in ([
          ['yes', 'form1099.f.yes'],
          ['no', 'form1099.f.no'],
        ] as const)"
        :key="v"
        class="radio break-words"
      >
        <input
          :id="radioId('needs', v)"
          type="radio"
          :name="id('needs')"
          :value="v"
          :checked="picks.is1099Payee === (v === 'yes')"
          autocomplete="off"
          :data-test="`p1099-needs-${v}`"
          @change="pickNeeds(v === 'yes')"
        />
        <span class="min-w-0 flex-1">{{ t(key) }}</span>
      </label>
    </fieldset>

    <template v-if="picks.is1099Payee">
      <fieldset class="space-y-2" data-test="p1099-forms">
        <legend class="text-sm font-medium">{{ t('form1099.f.form') }}</legend>
        <label v-for="f in FORMS_1099" :key="f" class="radio break-words">
          <input
            :id="radioId('form', f)"
            type="radio"
            :name="id('form')"
            :value="f"
            :checked="picks.form === f"
            autocomplete="off"
            :aria-invalid="issueFor('form') ? true : undefined"
            :data-test="`p1099-form-${f}`"
            @change="pickForm(f)"
          />
          <span class="min-w-0 flex-1">1099-{{ f }}</span>
        </label>
        <FieldError
          v-if="issueFor('form')"
          field="form"
          data-test="p1099-form-issue"
          >{{ issueFor('form') }}</FieldError
        >
      </fieldset>

      <fieldset v-if="picks.form" class="space-y-2" data-test="p1099-boxes">
        <legend class="text-sm font-medium">{{ t('form1099.f.box') }}</legend>
        <label v-for="[b, label] in boxes" :key="b" class="radio break-words">
          <input
            :id="radioId('box', b)"
            type="radio"
            :name="id('box')"
            :value="b"
            :checked="picks.box === b"
            autocomplete="off"
            :aria-invalid="issueFor('box') ? true : undefined"
            :data-test="`p1099-box-${b}`"
            @change="picks.box = b"
          />
          <span class="min-w-0 flex-1">{{
            t('form1099.f.boxOption', { box: b, label })
          }}</span>
        </label>
        <FieldError
          v-if="issueFor('box')"
          field="box"
          data-test="p1099-box-issue"
          >{{ issueFor('box') }}</FieldError
        >
      </fieldset>

      <div class="space-y-1 sm:max-w-sm" data-test="p1099-tin-field">
        <Label :for="id('tin')">{{ t('form1099.f.tin') }}</Label>
        <div class="flex items-center gap-2">
          <Input
            :id="id('tin')"
            v-model="picks.tin"
            type="text"
            :class="['min-w-0 flex-1', { 'p1099-tin': !tinShown }]"
            autocomplete="off"
            inputmode="numeric"
            spellcheck="false"
            autocapitalize="off"
            maxlength="20"
            :aria-invalid="issueFor('tin') ? true : undefined"
            :aria-describedby="`${id('tin-help')}${
              issueFor('tin') ? ` ${id('tin-issue')}` : ''
            }`"
            data-test="p1099-tin"
          />
          <Button
            type="button"
            variant="outline"
            class="p1099-show flex-shrink-0"
            :aria-label="
              t(
                tinShown ? 'form1099.f.tinHideLabel' : 'form1099.f.tinShowLabel'
              )
            "
            :aria-controls="id('tin')"
            data-test="p1099-tin-show"
            @click="tinShown = !tinShown"
            >{{
              t(tinShown ? 'form1099.f.tinHide' : 'form1099.f.tinShow')
            }}</Button
          >
        </div>
        <FieldError
          v-if="issueFor('tin')"
          :id="id('tin-issue')"
          field="tin"
          data-test="p1099-tin-issue"
          >{{ issueFor('tin') }}</FieldError
        >
        <p
          :id="id('tin-help')"
          class="text-sm text-text-muted"
          data-test="p1099-tin-help"
        >
          {{
            now.tinLast4
              ? `${t('form1099.f.tinOnFile', { last4: now.tinLast4 })} ${t(
                  'form1099.f.tinKeep'
                )}`
              : t('form1099.f.tinNone')
          }}
        </p>
        <label v-if="now.tinLast4" class="flex items-center gap-2 text-sm">
          <input
            v-model="picks.removeTin"
            type="checkbox"
            :disabled="!!picks.tin.trim()"
            data-test="p1099-tin-remove"
          />
          <span>{{ t('form1099.f.tinRemove') }}</span>
        </label>
      </div>
    </template>

    <Alert v-if="error" tone="error" data-test="p1099-error">{{ error }}</Alert>
    <div class="flex flex-col gap-2 sm:flex-row">
      <Button
        type="submit"
        variant="outline"
        class="w-full sm:w-auto"
        :loading="sending"
        data-test="p1099-save"
        >{{ t('form1099.f.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="p1099-cancel"
        @click="cancel"
        >{{ t('form1099.f.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style scoped>
/* A supplier's name with no space in it breaks inside the form, never
   past it (the gallery's long state at 390). */
.p1099-title {
  overflow-wrap: anywhere;
}
/* Product/UX usu1 S4-1: wide enough for Show and Hide in every language,
   so the field beside it keeps its width. */
.p1099-show {
  min-width: 5rem;
}
/* Product/UX n99 S2-2: dots, without being a password field. */
.p1099-tin {
  -webkit-text-security: disc;
}
</style>
