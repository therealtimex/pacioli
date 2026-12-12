<script setup lang="ts">
/**
 * ui r157 (issue 74 U1; agent r203c): card clearing in Settings, the
 * owner's (only the owner opens Settings). It lists the card methods and
 * where each posts (GET /api/view/card-clearing), and turns card clearing
 * on for "Card" or a named method (POST /api/approvals/card-clearing, the
 * owner act with a reason; audited). On only: turning it off is refused by
 * the server, so it isn't offered. The answer is said in words from its
 * fields (what was made, what was there, where the method posts); the
 * refusals by details.reason (lib/cardClearing).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { CARD_METHOD, cardRefusal, methodLabel, methodState, methodWords, type CardClearingOn, type CardClearingView } from '../lib/cardClearing';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const emit = defineEmits<{ (e: 'saved'): void }>();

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

const method = ref('');
/** ui r156c: every method's name, for "Card" in the session's words. */
const names = computed(() => view.value?.methods.map((m) => m.name) ?? []);
const label = (name: string) => methodLabel(name, t, names.value);
const reason = ref('');
/**
 * ui r185 (sweep 479; Product/UX words-r185 W4a): once the method typed
 * (or the built-in Card) is on clearing, the button saves; it turns
 * nothing on.
 */
const alreadyOn = computed(() => {
  const name = method.value.trim() || CARD_METHOD;
  const m = view.value?.methods.find((x) => x.name === name);
  return !!m && methodState(m) === 'on';
});
const tried = ref(false);
const saving = ref(false);
const refused = ref('');
const done = ref<CardClearingOn | null>(null);

/** The answer in words, one sentence a line. */
function doneLines(c: CardClearingOn): string[] {
  const out = [
    t('cardClearing.settings.done', {
      method: label(c.method.name),
      clearing: c.clearingAccount.name,
      fees: c.feeAccount.name,
    }),
  ];
  const tt99Itself =
    c.clearingAccount.accountNumber === '113' && !c.clearingAccount.created;
  if (tt99Itself)
    out.push(t('cardClearing.settings.itself', { clearing: c.clearingAccount.name }));
  else
    out.push(
      t(
        c.clearingAccount.created
          ? 'cardClearing.settings.made'
          : 'cardClearing.settings.used',
        { account: c.clearingAccount.name }
      )
    );
  out.push(
    t(
      c.feeAccount.created
        ? 'cardClearing.settings.made'
        : 'cardClearing.settings.used',
      { account: c.feeAccount.name }
    )
  );
  if (c.clearingAccount.parentMadeGroup)
    out.push(
      t('cardClearing.settings.heading', {
        group: c.clearingAccount.parentMadeGroup,
        clearing: c.clearingAccount.name,
      })
    );
  if (c.method.created && c.method.onClearing)
    out.push(t('cardClearing.settings.methodMade', { method: label(c.method.name) }));
  if (!c.method.onClearing)
    out.push(
      t('cardClearing.settings.methodElsewhere', {
        method: label(c.method.name),
        account: c.method.account ?? t('cardClearing.settings.noAccount'),
        clearing: c.clearingAccount.name,
      })
    );
  if (session.companyView?.organizationType === 'nonprofit')
    out.push(t('cardClearing.settings.nonprofit', { fees: c.feeAccount.name }));
  out.push(t('cardClearing.settings.before'));
  return out;
}

async function focus(id: string) {
  await nextTick();
  document.getElementById(id)?.focus();
}

async function save() {
  tried.value = true;
  refused.value = '';
  done.value = null;
  if (!reason.value.trim()) return focus('card-clearing-reason');
  saving.value = true;
  const name = method.value.trim();
  try {
    const out = await api.setCardClearing(token(), {
      cardClearing: { on: true, ...(name ? { method: name } : {}) },
      ...ownerAct(session.name, reason.value.trim()),
    });
    done.value = out.cardClearing;
    tried.value = false;
    method.value = '';
    reason.value = '';
    await read();
    emit('saved');
    await focus('card-clearing-done');
  } catch (err) {
    refused.value =
      cardRefusal(err, t, (d) => day(d), (v) => amt(v), {
        method: name || 'Card',
      }) ?? handleError(err);
    await focus('card-clearing-refused');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="space-y-3" data-test="card-clearing-settings">
    <p class="text-sm text-text-muted">{{ t('cardClearing.settings.what') }}</p>
    <Alert v-if="readError" tone="error">{{ readError }}</Alert>
    <template v-if="view">
      <p v-if="!view.methods.length" data-test="card-clearing-methods-none">
        {{ t('cardClearing.settings.noMethods') }}
      </p>
      <ul v-else class="space-y-1" data-test="card-clearing-methods">
        <li
          v-for="m in view.methods"
          :key="m.name"
          data-test="card-clearing-method-line"
        >
          <!-- ui r157b (agent r204): where each method stands. -->
          {{ methodWords(m, t, names) }}
        </li>
      </ul>
      <router-link
        v-if="view.methods.length"
        :to="{ name: 'card-clearing' }"
        class="link text-sm"
        data-test="card-clearing-page"
        >{{ t('cardClearing.settings.page') }}</router-link
      >
    </template>
    <div
      v-if="done"
      id="card-clearing-done"
      tabindex="-1"
      role="status"
      data-test="card-clearing-done"
    >
      <Alert tone="ok">
        <span v-for="(l, i) in doneLines(done)" :key="i" class="block">{{
          l
        }}</span>
      </Alert>
    </div>
    <Alert
      v-if="refused"
      id="card-clearing-refused"
      tabindex="-1"
      tone="error"
      data-test="card-clearing-refused"
      >{{ refused }}</Alert
    >
    <form
      class="space-y-3"
      novalidate
      data-test="card-clearing-form"
      @submit.prevent="save"
    >
      <fieldset :disabled="saving" class="space-y-3">
        <div class="space-y-1 max-w-md">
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
        </div>
        <div class="space-y-1">
          <Label for="card-clearing-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="card-clearing-reason"
            v-model="reason"
            rows="2"
            :aria-invalid="(tried && !reason.trim()) || undefined"
            data-test="card-clearing-reason"
          />
          <FieldError
            v-if="tried && !reason.trim()"
            field="cardClearingReason"
            >{{ t('decide.needReason') }}</FieldError
          >
        </div>
        <Button
          type="submit"
          :disabled="saving"
          data-test="card-clearing-save"
          >{{
            t(
              alreadyOn
                ? 'cardClearing.settings.saveOn'
                : 'cardClearing.settings.save'
            )
          }}</Button
        >
      </fieldset>
    </form>
  </div>
</template>
