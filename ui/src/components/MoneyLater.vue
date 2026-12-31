<script setup lang="ts">
/**
 * Issue 268: what became of the money of a withdrawn payment, said later by who
 * withdrew it, or the owner. It asks about what was withdrawn, not about the
 * draft of today, and says what to do now. No answer is chosen beforehand, and
 * each can be changed again. It posts and approves nothing.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type { MoneyLaterOfferView } from '../../../agent-tools/viewTypes';
import { ApiError, isTokenRefusal } from '../lib/api';
import { deciderName } from '../lib/decider';
import { offered, rememberUsed, usablePasskeys } from '../lib/device';
import { focusAfter } from '../lib/focusHeading';
import { amtNamed, day } from '../lib/format';
import { noAnswerOf } from '../lib/noAnswer';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { signOnDevice } from '../lib/webauthn';
import type { LaterMoney } from '../lib/withdraw';
import { docKey, LATER, laterNext, withDays } from '../lib/withdraw';
import LinkedText from './LinkedText.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

type Asked = MoneyLaterOfferView;
const props = defineProps<{
  id: string;
  asked: Asked[];
  /** The company's currency: the books' amounts are in it. */
  currency: string | null;
  /** Reads the page again, and is done when it has. */
  reread: () => Promise<void>;
}>();

const keyOf = (d: Asked) => `${d.withdrawal} ${docKey(d)}`;
const openKey = ref('');
const money = ref<LaterMoney | null>(null);
const on = ref('');
const picked = ref(new Set<string>());
const missing = ref<'money' | 'on' | 'range' | null>(null);
const sending = ref(false);
const error = ref('');
/** Something was answered here: the way back to the list that asked. */
const saved = ref(false);

/** Those that need somebody first. */
const all = computed(() =>
  [...props.asked].sort(
    (a, b) => Number(b.said === 'unknown') - Number(a.said === 'unknown')
  )
);
const needsDevice = (d: Asked) => d.passkey && !session.device;
const what = (d: Asked) =>
  t(d.pays?.to ? 'withdraw.paysTo' : 'withdraw.paysFrom', {
    name: d.name,
    amount: (d.pays?.amounts ?? [])
      .map((a) => amtNamed(a.amount, a.currency))
      .join(' + '),
    to: d.pays?.to ?? '',
    account: d.pays?.from.join(', ') ?? '',
  });
const words = (m: LaterMoney, d: Asked) =>
  t(
    m === 'sentOther'
      ? d.pays?.to
        ? 'withdraw.money.sentOther'
        : 'withdraw.money.sentOtherAccount'
      : m === 'sent'
      ? d.pays?.to
        ? 'moneyLater.sent'
        : 'moneyLater.sentAccount'
      : 'moneyLater.notSent'
  );

type Dated = NonNullable<Asked['otherDay']>[number];
const nextWords = (k: string, d: Asked) =>
  t(k, {
    name: d.name,
    request: d.request ?? '',
    dated: d.dated ? day(d.dated) : '',
    on: d.on ? day(d.on) : '',
    entered: (d.entered ?? []).map((p) => p.name).join(', '),
    payments:
      d.inBooks && k !== 'moneyLater.next.wrongDay'
        ? d.inBooks.map((p) => p.name).join(', ')
        : withDays(d.wrongDay ?? d.otherDay),
  });
const linksOf = (d: Asked) => [
  ...(d.request ? [{ schemaName: 'AgentApproval', name: d.request }] : []),
  ...(d.inBooks ?? []),
  ...(d.otherDay ?? []),
  ...(d.wrongDay ?? []),
  ...(d.entered ?? []),
  ...(d.draft === 'gone' ? [] : [{ schemaName: d.schemaName, name: d.name }]),
];

async function show(d: Asked) {
  openKey.value = keyOf(d);
  money.value = null;
  on.value = '';
  picked.value = new Set();
  missing.value = null;
  error.value = '';
  await focusAfter('[data-test=money-later-question]');
}
async function close() {
  openKey.value = '';
  await focusAfter('[data-test=money-later-open]');
}
function choose(m: LaterMoney) {
  money.value = m;
  missing.value = null;
}
function pick(p: Asked['payments'][number], isOn: boolean) {
  const next = new Set(picked.value);
  if (isOn) next.add(docKey(p));
  else next.delete(docKey(p));
  picked.value = next;
}

const passkeys = ref<{ name: string; deviceName: string }[]>([]);
const passkey = ref('');
async function readPasskeys() {
  if (!session.device || !props.asked.some((d) => d.passkey)) return;
  if (passkeys.value.length) return;
  try {
    passkeys.value = usablePasskeys(await api.device(token()));
    passkey.value = offered(passkeys.value.map((p) => p.name)) ?? '';
  } catch (err) {
    error.value = handleError(err);
  }
}
onMounted(readPasskeys);
watch(() => props.asked, readPasskeys);

async function sendIt(d: Asked, m: LaterMoney, it?: Dated) {
  const said = {
    withdrawal: d.withdrawal,
    document: { schemaName: d.schemaName, name: d.name },
    money: m,
    ...(m === 'sent' ? { on: it ? d.on : on.value } : {}),
    ...(it ? { payments: [{ schemaName: it.schemaName, name: it.name }] } : {}),
    ...(m === 'sentOther'
      ? {
          payments: d.payments
            .filter((p) => picked.value.has(docKey(p)))
            .map(({ schemaName, name }) => ({ schemaName, name })),
        }
      : {}),
  };
  if (!d.passkey) {
    await api.sayMoneyLater(token(), props.id, {
      approverId: deciderName(),
      ...said,
    });
    return;
  }
  const by = passkey.value;
  if (!by) throw new Error(t('device.noneHere'));
  const { ceremony, options } = await api.startMoneyLaterOnDevice(
    token(),
    props.id,
    { by, ...said }
  );
  await api.sayMoneyLaterOnDevice(
    token(),
    ceremony,
    await signOnDevice(options)
  );
  rememberUsed(by);
}

async function send(d: Asked) {
  if (sending.value) return;
  error.value = '';
  missing.value = !money.value
    ? 'money'
    : money.value === 'sent' && !on.value
    ? 'on'
    : null;
  if (missing.value || !money.value) {
    await focusAfter(
      missing.value === 'on'
        ? '#money-later-on'
        : '[data-test=money-later-form] input'
    );
    return;
  }
  await save(d, money.value);
}

/** `it`: posted on another day, and the person says it is this money. */
async function save(d: Asked, m: LaterMoney, it?: Dated) {
  if (sending.value) return;
  error.value = '';
  sending.value = true;
  try {
    await sendIt(d, m, it);
    openKey.value = '';
    saved.value = true;
    await props.reread();
    await focusAfter('[data-test=money-later]');
  } catch (err) {
    const field = (err as { details?: { field?: string } | null }).details
      ?.field;
    if (!it && field === 'on') {
      missing.value = 'range';
      // A field that is locked takes no focus.
      sending.value = false;
      await focusAfter('#money-later-on');
      return;
    }
    // Without an answer it can be saved all the same: the page shows which.
    if (noAnswerOf(err)) await props.reread().catch(() => undefined);
    error.value = noAnswerOf(err)
      ? t('moneyLater.unknown')
      : !(err instanceof ApiError) || isTokenRefusal(err)
      ? `${t('moneyLater.failed')} ${handleError(err)}`
      : t('moneyLater.failed');
    await focusAfter('[data-test=money-later-error]');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-4" tabindex="-1" data-test="money-later">
    <h2 class="font-semibold text-lg">{{ t('moneyLater.title') }}</h2>
    <p class="text-sm">{{ t('moneyLater.limits') }}</p>
    <div
      v-for="d in all"
      :key="keyOf(d)"
      class="space-y-3"
      data-test="money-later-document"
    >
      <p class="font-medium wrap-anywhere">{{ what(d) }}</p>
      <p
        v-for="k in laterNext(d)"
        :key="k"
        class="text-sm"
        data-test="money-later-next"
      >
        <LinkedText :text="nextWords(k, d)" :documents="linksOf(d)" />
      </p>
      <p
        v-if="needsDevice(d)"
        class="text-sm"
        data-test="money-later-needs-passkey"
      >
        {{ t('moneyLater.needsPasskey') }}
      </p>
      <div v-else-if="openKey !== keyOf(d)" class="flex flex-wrap gap-2">
        <Button
          v-for="p in d.otherDay"
          :key="docKey(p)"
          variant="outline"
          :disabled="sending"
          data-test="money-later-it-is"
          @click="save(d, 'sent', p)"
          >{{ t('moneyLater.itIs', { name: p.name }) }}</Button
        >
        <Button
          variant="outline"
          :disabled="sending"
          data-test="money-later-open"
          @click="show(d)"
          >{{
            t(d.said === 'unknown' ? 'moneyLater.answer' : 'moneyLater.change')
          }}</Button
        >
      </div>
      <form
        v-else
        class="space-y-4"
        novalidate
        data-test="money-later-form"
        @submit.prevent="send(d)"
      >
        <fieldset class="space-y-3" :disabled="sending">
          <legend
            class="font-medium"
            tabindex="-1"
            data-test="money-later-question"
          >
            {{
              d.pays?.to
                ? t('withdraw.askPayee')
                : t('withdraw.askAccount', {
                    account: d.pays?.from.join(', ') ?? '',
                  })
            }}
          </legend>
          <label v-for="m in LATER" :key="m" class="flex items-start gap-2">
            <span class="radio mt-1 flex-shrink-0">
              <input
                type="radio"
                name="money-later"
                :value="m"
                :checked="money === m"
                :data-later="m"
                @change="choose(m)"
              />
            </span>
            <span class="min-w-0">{{ words(m, d) }}</span>
          </label>
          <FieldError v-if="missing === 'money'" field="money">{{
            t('moneyLater.needMoney')
          }}</FieldError>
        </fieldset>
        <div v-if="money === 'sent'" class="space-y-2">
          <Label for="money-later-on">{{ t('moneyLater.on') }}</Label>
          <DateField
            id="money-later-on"
            v-model="on"
            blank-when-invalid
            :disabled="sending"
            :error="
              missing === 'on'
                ? t('moneyLater.needDay')
                : missing === 'range'
                ? t('moneyLater.needDayRange')
                : null
            "
            data-test="money-later-on"
          />
        </div>
        <fieldset
          v-if="money === 'sentOther'"
          class="space-y-2"
          :disabled="sending"
          data-test="money-later-payments"
        >
          <legend class="text-sm font-medium">
            {{
              t(d.payments.length ? 'moneyLater.which' : 'moneyLater.noneThere')
            }}
          </legend>
          <ul
            v-if="d.payments.length"
            class="scroll-reveal max-h-60 space-y-1 overflow-y-auto text-sm"
          >
            <li v-for="p in d.payments" :key="docKey(p)" class="wrap-anywhere">
              <label class="flex items-start gap-2">
                <span class="radio flex-shrink-0">
                  <input
                    type="checkbox"
                    :checked="picked.has(docKey(p))"
                    @change="
                      pick(p, ($event.target as HTMLInputElement).checked)
                    "
                  />
                </span>
                <span class="min-w-0">{{
                  t(
                    p.party
                      ? 'moneyLater.payment'
                      : 'moneyLater.paymentNoParty',
                    {
                      name: p.name,
                      day: day(p.date),
                      amount: amtNamed(p.amount, currency),
                      to: p.party ?? '',
                    }
                  )
                }}</span>
              </label>
            </li>
          </ul>
          <p class="text-sm">{{ t('moneyLater.notInBooks') }}</p>
          <p class="text-sm">{{ t('moneyLater.sentBack') }}</p>
        </fieldset>
        <div v-if="d.passkey && passkeys.length > 1" class="space-y-2">
          <Label for="money-later-passkey">{{ t('device.which') }}</Label>
          <Select
            id="money-later-passkey"
            v-model="passkey"
            :disabled="sending"
          >
            <option v-for="p in passkeys" :key="p.name" :value="p.name">
              {{ p.deviceName }} ({{ p.name }})
            </option>
          </Select>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :disabled="sending"
            data-test="money-later-save"
            >{{ t('moneyLater.save') }}</Button
          >
          <Button
            variant="outline"
            :disabled="sending"
            data-test="money-later-close"
            @click="close"
            >{{ t('decide.cancel') }}</Button
          >
        </div>
      </form>
    </div>
    <!-- A device with a passkey has no such page. -->
    <p v-if="saved && !openKey && !session.device" class="text-sm">
      <router-link
        :to="{ name: 'month-end' }"
        class="link"
        data-test="money-later-month-end"
        >{{ t('moneyLater.toMonthEnd') }}</router-link
      >
    </p>
    <Alert
      v-if="error"
      tone="error"
      tabindex="-1"
      data-test="money-later-error"
      >{{ error }}</Alert
    >
  </Card>
</template>
