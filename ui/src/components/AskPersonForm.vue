<script setup lang="ts">
/**
 * Issue 310: a person the agent may ask, typed in by the owner: of one
 * customer or supplier, or of this company with the bank accounts they know
 * about. Continue only enters them; the page then shows what is approved.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type {
  AskChannel,
  AskLanguage,
  AskPerson,
  EnteredPerson,
} from '../../../agent-tools/asking/viewTypes';
import { CHANNELS, LANGUAGES } from '../lib/asking';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { partySuggester } from '../lib/partySuggest';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  /** Whom it changes: a new approval in their place. Null: somebody new. */
  person: AskPerson | null;
  bankAccounts: string[];
}>();
const emit = defineEmits<{
  (e: 'entered', person: EnteredPerson): void;
  (e: 'cancel'): void;
}>();

// Read once: AskPeople makes a new form for each person (its key).
// eslint-disable-next-line vue/no-setup-props-destructure
const was = props.person;
const of = ref<'party' | 'company'>(was && !was.party ? 'company' : 'party');
const party = ref(was?.party ?? '');
const name = ref(was?.person ?? '');
const channel = ref<string>(was?.channel ?? CHANNELS[0]);
const address = ref(was?.address ?? '');
const language = ref<string>(was?.language ?? session.lang);
const accounts = ref(
  props.bankAccounts.map((account) => {
    const had = was?.accounts.find((a) => a.account === account);
    return { account, on: !!had, end: had?.end ?? '' };
  })
);

const found = partySuggester(async (text) => {
  const out = await api.partyNames(token(), text);
  return out.parties?.names ?? [];
});
onBeforeUnmount(found.stop);
onMounted(() => void focusAfter(was ? '#ask-address' : '#ask-of-party'));

const tried = ref(false);
const issues = computed(() => {
  const out: Record<string, string> = {};
  if (!tried.value) return out;
  if (of.value === 'party' && !party.value.trim()) out.party = 'party';
  if (of.value === 'company') {
    const on = accounts.value.filter((a) => a.on);
    if (!on.length) out.accounts = 'accounts';
    else if (on.some((a) => a.end.trim() && !/^\d{4}$/.test(a.end.trim())))
      out.accounts = 'end';
  }
  if (!name.value.trim()) out.name = 'name';
  if (!address.value.trim()) out.address = 'address';
  return out;
});
/** The server's own word on a field, in the page's language. */
const refusedField = ref('');
const sending = ref(false);
const error = ref('');

async function enter() {
  tried.value = true;
  error.value = refusedField.value = '';
  const [first] = Object.keys(issues.value);
  if (first) return void focusAfter(`#ask-${first}`);
  sending.value = true;
  try {
    const entered = await api.enterPerson(token(), {
      ...ownerAct(session.name, t('asking.reason.enter')),
      person: name.value.trim(),
      channel: channel.value as AskChannel,
      address: address.value.trim(),
      language: language.value as AskLanguage,
      ...(of.value === 'party'
        ? { party: party.value.trim() }
        : {
            accounts: accounts.value
              .filter((a) => a.on)
              .map(({ account, end }) => ({
                account,
                end: end.trim() || null,
              })),
          }),
      ...(was ? { replaces: was.id } : {}),
    });
    emit('entered', entered);
  } catch (err) {
    const { code, details } = err as {
      code?: string;
      details?: { field?: string; issues?: { field: string }[] };
    };
    const field = details?.field ?? details?.issues?.[0]?.field;
    if (code === 'VALIDATION_ERROR' && field === 'address')
      refusedField.value = 'address';
    else if (code === 'NOT_FOUND' && field === 'party')
      refusedField.value = 'party';
    else error.value = handleError(err);
    if (refusedField.value) void focusAfter(`#ask-${refusedField.value}`);
  } finally {
    sending.value = false;
  }
}
/** What to say under a field, if anything. */
const said = (field: string) =>
  refusedField.value === field
    ? field === 'party'
      ? t('asking.form.partyUnknown')
      : t(
          channel.value === 'email'
            ? 'asking.form.badEmail'
            : channel.value === 'telegram'
            ? 'asking.form.badTelegram'
            : 'asking.form.badPhone'
        )
    : issues.value[field]
    ? t(`asking.form.need.${issues.value[field]}`)
    : '';
function onParty(v: string) {
  party.value = v;
  if (refusedField.value === 'party') refusedField.value = '';
  found.ask(v);
}
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    data-test="ask-form"
    @submit.prevent="enter"
  >
    <fieldset class="space-y-1">
      <legend class="text-sm font-medium">{{ t('asking.form.of') }}</legend>
      <label
        v-for="w in ['party', 'company'] as const"
        :key="w"
        class="flex items-start gap-2"
      >
        <input
          :id="`ask-of-${w}`"
          v-model="of"
          type="radio"
          name="ask-of"
          :value="w"
          :data-test="`ask-of-${w}`"
        />
        <span>{{ t(`asking.form.of.${w}`) }}</span>
      </label>
    </fieldset>
    <div v-if="of === 'party'" class="space-y-1">
      <Label for="ask-party">{{ t('asking.form.party') }}</Label>
      <Input
        id="ask-party"
        :model-value="party"
        list="ask-parties"
        autocomplete="off"
        :aria-invalid="!!said('party')"
        data-test="ask-party"
        @update:model-value="onParty"
      />
      <datalist id="ask-parties">
        <option v-for="n in found.names.value" :key="n" :value="n" />
      </datalist>
      <FieldError v-if="said('party')" field="party">{{
        said('party')
      }}</FieldError>
    </div>
    <fieldset v-else id="ask-accounts" tabindex="-1" class="space-y-2">
      <legend class="text-sm font-medium">
        {{ t('asking.form.accounts') }}
      </legend>
      <HelpText>{{ t('asking.form.accountsHelp') }}</HelpText>
      <p v-if="!accounts.length" class="text-sm">
        {{ t('asking.form.noAccounts') }}
      </p>
      <div
        v-for="(a, i) in accounts"
        :key="a.account"
        class="flex flex-wrap items-center gap-2"
        data-test="ask-account"
      >
        <label class="flex items-start gap-2 min-w-0">
          <input v-model="a.on" type="checkbox" data-test="ask-account-on" />
          <span class="break-words">{{ a.account }}</span>
        </label>
        <template v-if="a.on">
          <Label :for="`ask-end-${i}`">{{ t('asking.form.end') }}</Label>
          <Input
            :id="`ask-end-${i}`"
            v-model="a.end"
            class="id w-20"
            inputmode="numeric"
            autocomplete="off"
            maxlength="4"
            data-test="ask-account-end"
          />
        </template>
      </div>
      <FieldError v-if="said('accounts')" field="accounts">{{
        said('accounts')
      }}</FieldError>
    </fieldset>
    <div class="space-y-1">
      <Label for="ask-name">{{ t('asking.form.name') }}</Label>
      <Input
        id="ask-name"
        v-model="name"
        autocomplete="off"
        maxlength="140"
        :aria-invalid="!!said('name')"
        aria-describedby="ask-name-help"
        data-test="ask-name"
      />
      <HelpText id="ask-name-help">{{ t('asking.form.nameHelp') }}</HelpText>
      <FieldError v-if="said('name')" field="name">{{
        said('name')
      }}</FieldError>
    </div>
    <div class="flex flex-wrap gap-4">
      <div class="space-y-1">
        <Label for="ask-channel">{{ t('asking.form.channel') }}</Label>
        <Select id="ask-channel" v-model="channel" data-test="ask-channel">
          <option v-for="c in CHANNELS" :key="c" :value="c">
            {{ t(`asking.channel.${c}`) }}
          </option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="ask-language">{{ t('asking.form.language') }}</Label>
        <Select id="ask-language" v-model="language" data-test="ask-language">
          <option v-for="l in LANGUAGES" :key="l" :value="l">
            {{ t(`asking.language.${l}`) }}
          </option>
        </Select>
      </div>
    </div>
    <div class="space-y-1">
      <Label for="ask-address">{{
        t(channel === 'email' ? 'asking.form.email' : 'asking.form.phone')
      }}</Label>
      <Input
        id="ask-address"
        v-model="address"
        class="id"
        autocomplete="off"
        spellcheck="false"
        :aria-invalid="!!said('address')"
        data-test="ask-address-field"
      />
      <HelpText>{{ t('asking.form.addressHelp') }}</HelpText>
      <FieldError v-if="said('address')" field="address">{{
        said('address')
      }}</FieldError>
    </div>
    <Alert v-if="error" tone="error" data-test="ask-form-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="sending" data-test="ask-continue">{{
        t('asking.form.continue')
      }}</Button>
      <Button
        variant="outline"
        :disabled="sending"
        data-test="ask-cancel"
        @click="emit('cancel')"
        >{{ t('decide.cancel') }}</Button
      >
    </div>
  </form>
</template>
