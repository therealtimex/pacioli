<script setup lang="ts">
/**
 * Task set3 P3 (issue 142; Product/UX sketch Q2): card clearing (ui r157,
 * issue 74) as a change row in Settings' Selling group, with the same
 * calls as CardClearingCard: the methods and where each posts (GET
 * /api/view/card-clearing) are the row's value; Change opens the method's
 * field, and Save turns card clearing on for "Card" or the named method
 * (POST /api/approvals/card-clearing, the owner act with the row's
 * reason). On only: the server refuses off, so it isn't offered. The answer
 * is said in words from its fields; refusals by details.reason.
 */
import { computed, onMounted, ref, watch } from 'vue';
import {
  CARD_METHOD,
  cardRefusal,
  methodLabel,
  methodState,
  methodWords,
  type CardClearingOn,
  type CardClearingView,
  type CardMethod,
} from '../lib/cardClearing';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { api, handleError, token } from '../lib/useApi';
import HelpText from './ui/HelpText.vue';
import Notice from './ui/Notice.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  owner: boolean;
  /** The page's reread after a save. */
  reload: () => unknown;
}>();

const view = ref<CardClearingView | null>(null);
const readError = ref('');
async function read() {
  readError.value = '';
  try {
    const out = await api.view<CardClearingView>(token(), 'card-clearing');
    // An answer without its list (an older server) shows no methods.
    view.value = {
      ...out,
      methods: Array.isArray(out?.methods) ? out.methods : [],
    };
  } catch (err) {
    readError.value = handleError(err);
  }
}
onMounted(read);

const row = ref<{ start(): void } | null>(null);
const method = ref('');
/** ui r156c: every method's name, for "Card" in the session's words. */
const names = computed(() => view.value?.methods.map((m) => m.name) ?? []);
const label = (name: string) => methodLabel(name, t, names.value);
/** ui r185 (W4a): the method typed is already on clearing: Save turns nothing on. */
const alreadyOn = computed(() => {
  const name = method.value.trim() || CARD_METHOD;
  const m = view.value?.methods.find((x) => x.name === name);
  return !!m && methodState(m) === 'on';
});
const saving = ref(false);
const error = ref('');
// task set3 P3b v2 (Product/UX P3b S4-1): another method clears the error
// said for the one typed before.
watch(method, () => (error.value = ''));
const saved = ref('');

/**
 * task set3 P3b (Product/UX P3a, card clearing): the saved line says what
 * is now true in one sentence: on for the method, or, when an existing
 * method was left on its own account, that. Where takings wait and fees
 * post is the value; what was made or reused stays in the log and the
 * agent's answer.
 */
function savedLine(c: CardClearingOn): string {
  return c.method.onClearing
    ? t('settings.cardClearing.on', { method: label(c.method.name) })
    : t('cardClearing.settings.methodElsewhere', {
        method: label(c.method.name),
        account: c.method.account ?? t('cardClearing.settings.noAccount'),
        clearing: c.clearingAccount.name,
      });
}
/** A method's line in the value: where it posts, and where its fees post. */
const methodLine = (m: CardMethod) =>
  [
    methodWords(m, t, names.value),
    m.feeAccount
      ? t('settings.cardClearing.fees', { fees: m.feeAccount })
      : '',
  ]
    .filter(Boolean)
    .join(' ');
/** The method the field names, "Card" when empty, as the view has it. */
const typed = computed(() => {
  const name = method.value.trim() || CARD_METHOD;
  return view.value?.methods.find((x) => x.name === name) ?? null;
});
/**
 * Product/UX P3a CC4: before Save, that takings already posted stay where
 * they posted, when the method has some (an older server can't tell: said
 * for any method there is). A method Save would make has none.
 */
const before = computed(
  () => !!typed.value && !alreadyOn.value && typed.value.posted !== false
);
/** The nonprofit's word on fees, where card clearing puts them (known once on). */
const nonprofitFees = computed(() =>
  session.companyView?.organizationType === 'nonprofit'
    ? view.value?.methods.find((m) => m.feeAccount)?.feeAccount ?? ''
    : ''
);

function opened() {
  method.value = '';
  error.value = '';
  saved.value = '';
}
async function save(reason: string) {
  error.value = '';
  // Product/UX P3a S4: as every row, the same thing again is said in the
  // row and nothing is sent.
  if (alreadyOn.value) {
    error.value = t('settings.cardClearing.alreadyOn', {
      method: label(method.value.trim() || CARD_METHOD),
    });
    return;
  }
  saving.value = true;
  const name = method.value.trim();
  try {
    const out = await api.setCardClearing(token(), {
      cardClearing: { on: true, ...(name ? { method: name } : {}) },
      ...ownerAct(session.name, reason),
    });
    saved.value = out.cardClearing
      ? savedLine(out.cardClearing)
      : t('settings.unchanged');
    await read();
    await props.reload();
  } catch (err) {
    error.value =
      cardRefusal(
        err,
        t,
        (d) => day(d),
        (v) => amt(v),
        {
          method: name || 'Card',
        }
      ) ?? handleError(err);
  } finally {
    saving.value = false;
  }
}

defineExpose({ start: () => row.value?.start() });
</script>

<template>
  <SettingsRow
    ref="row"
    kind="change"
    id-base="card-clearing"
    :label="t('cardClearing.settings.title')"
    :help="t(plain('settings.cardClearing.short'))"
    :read-only="!owner"
    :dirty="method.trim() !== ''"
    :saving="saving"
    :error="error"
    :saved="saved"
    data-row="card-clearing"
    data-test="card-clearing-settings"
    @open="opened"
    @save="save"
  >
    <template #value>
      <span v-if="readError" data-test="card-clearing-read-error">{{
        readError
      }}</span>
      <template v-else-if="view">
        <span
          v-if="!view.methods.length"
          data-test="card-clearing-methods-none"
          >{{ t('cardClearing.settings.noMethods') }}</span
        >
        <span
          v-for="m in view.methods"
          v-else
          :key="m.name"
          class="block"
          data-test="card-clearing-method-line"
          >{{ methodLine(m) }}</span
        >
        <router-link
          v-if="view.methods.length"
          :to="{ name: 'card-clearing' }"
          class="link block"
          data-test="card-clearing-page"
          >{{ t('cardClearing.settings.page') }}</router-link
        >
      </template>
    </template>
    <p class="text-sm text-text-muted">
      {{ t('cardClearing.settings.what') }}
    </p>
    <div class="space-y-1 max-w-md min-w-0">
      <Label for="card-clearing-method-name">{{
        t('cardClearing.settings.method')
      }}</Label>
      <Input
        id="card-clearing-method-name"
        v-model="method"
        autocomplete="off"
        placeholder="Card"
        aria-describedby="card-clearing-method-help"
        data-test="card-clearing-method-name"
      />
      <HelpText id="card-clearing-method-help">{{
        t('cardClearing.settings.methodHelp')
      }}</HelpText>
      <p
        v-if="alreadyOn && !error"
        class="text-sm"
        role="status"
        data-test="card-clearing-already-on"
      >
        {{
          t('settings.cardClearing.alreadyOn', {
            method: label(method.trim() || CARD_METHOD),
          })
        }}
      </p>
    </div>
    <HelpText v-if="nonprofitFees" data-test="card-clearing-nonprofit">{{
      t('cardClearing.settings.nonprofit', { fees: nonprofitFees })
    }}</HelpText>
    <Notice v-if="before" level="note" data-test="card-clearing-before">{{
      t('cardClearing.settings.before')
    }}</Notice>
  </SettingsRow>
</template>
