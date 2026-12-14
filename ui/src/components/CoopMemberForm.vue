<script setup lang="ts">
/**
 * task k113 (issue 113 C7; Product/UX PRODUCTUX-1 Q2): one change to a
 * cooperative's members register, the owner's: admit a member, change a
 * member's kind, or record their leaving (POST /api/approvals/settings
 * `cooperativeMember`; C1 judges), with a reason, recorded. Admit opens
 * above the table; the other two right under the member's row or card,
 * one at a time. Focus goes to the first field on opening; Cancel hands
 * focus back to the page (`cancel`), which returns it to the button.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { ownerAct } from '../lib/companies';
import { day, num, today as todayIso } from '../lib/format';
import { ApiError } from '../lib/api';
import { coopRefusal } from '../lib/coopRefusal';
import type { CoopMemberKind } from '../lib/api';
import {
  MEMBER_KINDS,
  latestMemberDay,
  memberKindKey,
  memberNames,
  type CoopRegister,
  type MemberAction,
} from '../lib/cooperative';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  register: CoopRegister;
  action: MemberAction;
  /** The member, for a change or a leaving. */
  party?: string;
}>();
const emit = defineEmits<{
  (e: 'done', words: string): void;
  (e: 'cancel'): void;
}>();

const kindName = (k: string) => {
  const key = memberKindKey(k);
  return key ? t(key) : k;
};

const found = partySuggester(
  async (text) => (await api.partyNames(token(), text)).parties?.names ?? []
);
onBeforeUnmount(found.stop);
const suggested = computed(() =>
  mergeNames(memberNames(props.register), found.names.value)
);

const who = ref(props.party ?? '');
const current = props.register.members.find((x) => x.party === props.party);
const kind = ref<CoopMemberKind>(
  props.action === 'change' && current
    ? MEMBER_KINDS.find((k) => k !== current.kind) ?? 'official'
    : 'official'
);
const date = ref(todayIso());
const reason = ref('');
const tried = ref(false);
/** The server's NOT_FOUND on the member's name, in the page's words. */
const partyRefused = ref('');
const sending = ref(false);
const error = ref('');
const errorEn = ref(false);

const latest = computed(() =>
  props.action === 'admit' ? null : latestMemberDay(props.register, who.value)
);
const partyIssue = computed(() =>
  !who.value.trim() ? t('coop.members.partyMissing') : null
);
const partyError = computed(
  () => (tried.value && partyIssue.value) || partyRefused.value || null
);
const dateIssue = computed(() =>
  !date.value
    ? t('coop.members.dateMissing')
    : latest.value && date.value <= latest.value
    ? t('coop.members.afterLatest', {
        date: day(latest.value),
        party: who.value,
      })
    : null
);
const title = computed(() =>
  props.action === 'admit'
    ? t('coop.members.admit')
    : props.action === 'change'
    ? t('coop.members.changeKindOf', { party: who.value })
    : t('coop.members.leaveOf', { party: who.value })
);

function focus(id: string) {
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
onMounted(() =>
  focus(
    props.action === 'admit'
      ? 'coop-member-party'
      : props.action === 'change'
      ? 'coop-member-kind'
      : 'coop-member-date'
  )
);

async function send() {
  tried.value = true;
  error.value = '';
  partyRefused.value = '';
  if (props.action === 'admit' && partyIssue.value)
    return focus('coop-member-party');
  if (dateIssue.value) return focus('coop-member-date');
  if (!reason.value.trim()) return focus('coop-member-reason');
  const a = props.action;
  const name = who.value.trim();
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      cooperativeMember: {
        action: a,
        party: name,
        ...(a === 'leave' ? {} : { kind: kind.value }),
        date: date.value,
      },
      ...ownerAct(session.name, reason.value),
    });
    const r = out.cooperativeMemberRequest;
    const changed = r?.changed ?? out.changed;
    const id = r?.actionId ?? out.actionId ?? '';
    emit(
      'done',
      !changed
        ? t('settings.unchanged')
        : a === 'leave'
        ? t('coop.members.saved.leave', {
            party: name,
            date: day(date.value),
            id,
          })
        : t(
            a === 'admit'
              ? 'coop.members.saved.admit'
              : 'coop.members.saved.change',
            { party: name, date: day(date.value), kind: kindName(kind.value), id }
          )
    );
  } catch (err) {
    // Product/UX k113 v2 S2-1: a name that isn't a party yet is said at
    // Member, in the page's words, with the way out.
    if (
      err instanceof ApiError &&
      err.code === 'NOT_FOUND' &&
      (err.details as { field?: unknown } | null)?.field ===
        'cooperativeMember.party'
    ) {
      partyRefused.value = t('coop.members.partyUnknown', { party: name });
      focus('coop-member-party');
      return;
    }
    // task g113 (k113 FU 2): a business rule in the page's language.
    const r = coopRefusal(err, t, { day, num });
    errorEn.value = !!r?.en;
    error.value = r?.text ?? handleError(err);
    await Promise.resolve();
    focus('coop-member-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <!-- task set3 P3b (G3 S10e item 1): an unbroken name wraps, in the
       register's table cell too, where break-words doesn't narrow it. -->
  <form
    class="space-y-3 max-w-xl min-w-0"
    novalidate
    aria-labelledby="coop-member-form-title"
    data-test="coop-member-form"
    :data-action="action"
    @submit.prevent="send"
  >
    <h3 id="coop-member-form-title" class="font-semibold wrap-anywhere">
      {{ title }}
    </h3>
    <div v-if="action === 'admit'" class="space-y-1">
      <Label for="coop-member-party">{{ t('coop.members.member') }}</Label>
      <datalist id="coop-member-names">
        <option v-for="n in suggested" :key="n" :value="n" />
      </datalist>
      <Input
        id="coop-member-party"
        v-model="who"
        list="coop-member-names"
        autocomplete="off"
        maxlength="140"
        :aria-invalid="!!partyError"
        aria-describedby="coop-member-party-help"
        data-test="coop-member-party"
        @update:model-value="
          (v: string) => {
            partyRefused = '';
            found.ask(v);
          }
        "
      />
      <FieldError
        v-if="partyError"
        field="coopMemberParty"
        data-test="coop-member-party-error"
        >{{ partyError }}</FieldError
      >
      <HelpText id="coop-member-party-help">{{
        t('coop.members.partyHelp')
      }}</HelpText>
    </div>
    <div v-if="action !== 'leave'" class="space-y-1">
      <Label for="coop-member-kind">{{ t('coop.members.kind') }}</Label>
      <Select id="coop-member-kind" v-model="kind" data-test="coop-member-kind">
        <option v-for="k in MEMBER_KINDS" :key="k" :value="k">
          {{ kindName(k) }}
        </option>
      </Select>
    </div>
    <div class="space-y-1 max-w-xs">
      <Label for="coop-member-date">{{
        action === 'leave' ? t('coop.members.lastDay') : t('coop.charter.from')
      }}</Label>
      <DateField
        id="coop-member-date"
        v-model="date"
        :error="tried && dateIssue ? dateIssue : null"
        data-test="coop-member-date"
      />
      <HelpText v-if="action === 'leave'">{{
        t('coop.members.lastDayHelp')
      }}</HelpText>
    </div>
    <div class="space-y-1">
      <Label for="coop-member-reason">{{ t('companies.act.reason') }}</Label>
      <Textarea
        id="coop-member-reason"
        v-model="reason"
        rows="2"
        maxlength="2000"
        :aria-invalid="tried && !reason.trim()"
        data-test="coop-member-reason"
      />
      <FieldError v-if="tried && !reason.trim()" field="coopMemberReason">{{
        t('decide.needReason')
      }}</FieldError>
    </div>
    <Alert
      v-if="error"
      id="coop-member-error"
      tone="error"
      tabindex="-1"
      :lang="errorEn ? 'en' : undefined"
      data-test="coop-member-error"
      >{{ error }}</Alert
    >
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="sending" data-test="coop-member-save">{{
        t('coop.members.save')
      }}</Button>
      <Button
        type="button"
        variant="outline"
        data-test="coop-member-cancel"
        @click="emit('cancel')"
        >{{ t('sCorp.form.cancel') }}</Button
      >
    </div>
  </form>
</template>
