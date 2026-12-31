<script setup lang="ts">
/**
 * Issue 268: until it has posted, the person who approved it can withdraw
 * their approval, and the owner can stop anybody's. For a payment the question
 * about its money comes first, with nothing chosen beforehand and the outcome
 * at once; then why, and what becomes of the draft (Product/UX). If posting
 * came first, the form gives way to what posted, and keeps what was written.
 */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import type {
  WithdrawnView,
  WithdrawOfferView,
  WithdrawStateView,
} from '../../../agent-tools/viewTypes';
import { ApiError, isTokenRefusal } from '../lib/api';
import { deciderName } from '../lib/decider';
import { offered, rememberUsed, usablePasskeys } from '../lib/device';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { amtNamed } from '../lib/format';
import { noAnswerOf } from '../lib/noAnswer';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { signOnDevice } from '../lib/webauthn';
import type { Money, Then } from '../lib/withdraw';
import {
  decidersWords,
  docKey,
  forAction,
  MONEY,
  openOf,
  outcomeOf,
  standOf,
  withDays,
  withdrawBody,
} from '../lib/withdraw';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

type Doc = WithdrawOfferView['documents'][number];
const props = defineProps<{
  id: string;
  /** What this reader can withdraw now; none: nothing (any more). */
  offer?: WithdrawOfferView;
  action?: string;
  /** Of a till session: its sales are missing from the books until it posts. */
  till?: boolean;
  /** How each document stands, also when nothing can be withdrawn any more. */
  states?: WithdrawStateView[];
  /** What was withdrawn, with the answers that are kept. */
  withdrawn?: WithdrawnView[];
  /** The approval doesn't count any more. */
  lapsed?: boolean;
  /** Reads the page again, and is done when it has. */
  reread: () => Promise<void>;
}>();
const emit = defineEmits<{ (e: 'withdrawn'): void }>();

const isOpen = ref(false);
const picked = ref(new Set<string>());
const money = reactive<Record<string, Money | undefined>>({});
const then = ref<Then | null>(null);
const reason = ref('');
const sending = ref(false);
const error = ref('');
const missing = ref<'money' | 'reason' | 'documents' | 'then' | null>(null);
/** What came before it, as the documents now stand. */
const late = ref<{
  /** Posted; only of these it is said. */
  done: WithdrawStateView[];
  gone: WithdrawStateView[];
  /** Not posted, and yet nothing can be withdrawn here any more. */
  held: WithdrawStateView[];
  together: boolean;
  /** A payment is discarded, and nobody said that its money wasn't sent. */
  isMoneyGone: boolean;
} | null>(null);
/** Answered here, and another answer is kept: withdrawn on another screen. */
const notKept = ref<{ doc: Doc; mine: Money; kept: Money }[]>([]);
/** The offer that the form was opened with. */
let was: WithdrawOfferView | null = null;

const open = computed(() => (props.offer ? openOf(props.offer) : []));
const done = computed(
  () => props.offer?.documents.filter((d) => d.state === 'done') ?? []
);
/** What is to be stopped, as far as it is chosen. */
const chosen = computed(() =>
  open.value.filter((d) => props.offer?.together || picked.value.has(docKey(d)))
);
const payments = computed(() => chosen.value.filter((d) => d.pays));
const isOne = computed(() => props.offer?.documents.length === 1);
const outcome = computed(() =>
  props.offer
    ? outcomeOf(props.offer, {
        picked: picked.value,
        money,
        then: then.value,
        reason: reason.value,
      })
    : null
);
/** The answer decides it where all that is stopped was sent otherwise. */
const hasToChange = computed(
  () =>
    !!outcome.value?.stops.length &&
    outcome.value.stops.every((d) => d.money === 'sentOther')
);
/** "Yes", but as much is posted already: what was sent can be that one. */
const asMuch = computed(() =>
  (outcome.value?.stays ?? []).flatMap((d) => {
    const its = chosen.value.find((x) => docKey(x) === docKey(d))?.asMuch;
    return its ? [{ name: d.name, payments: withDays(its) }] : [];
  })
);
/** For one payment, the rest of the form waits for the answer. */
const isAnswered = computed(() => !isOne.value || !outcome.value?.open.length);
const act = computed(() =>
  t(
    props.offer?.scope === 'owner'
      ? forAction('withdraw.stop', props.action)
      : 'withdraw.mine'
  )
);
const LACKS: Record<string, string> = {
  SalesInvoice: 'withdraw.sale',
  PurchaseInvoice: 'withdraw.bill',
  Shipment: 'withdraw.goods',
  PurchaseReceipt: 'withdraw.goods',
  StockMovement: 'withdraw.goods',
};
/** What the books don't show meanwhile, once each. */
const lacks = computed(() =>
  props.action && props.action !== 'submit'
    ? []
    : [
        ...new Set([
          ...(chosen.value.some((d) => d.receives)
            ? ['withdraw.receives']
            : []),
          ...(props.till
            ? ['withdraw.till']
            : chosen.value.flatMap((d) => LACKS[d.schemaName] ?? [])),
        ]),
      ]
);
const needsDevice = computed(() => !!props.offer?.passkey && !session.device);
const says = (d: { schemaName: string; name: string }) =>
  `${documentTypeName(t, d.schemaName)} ${d.name}`;
const names = (all: { name: string }[]) => all.map((d) => d.name).join(', ');
const paysWhat = (d: Doc) =>
  t(d.pays?.to ? 'withdraw.paysTo' : 'withdraw.paysFrom', {
    name: d.name,
    amount: (d.pays?.amounts ?? [])
      .map((a) => amtNamed(a.amount, a.currency))
      .join(' + '),
    to: d.pays?.to ?? '',
    account: d.pays?.from.join(', ') ?? '',
  });
const question = (d: Doc) =>
  d.pays?.to
    ? t('withdraw.askPayee')
    : t('withdraw.askAccount', { account: d.pays?.from.join(', ') ?? '' });

/** Without a payee, it is the account that can be another one. */
const moneyWords = (m: Money, d?: Doc) =>
  t(
    m === 'sentOther' && d && !d.pays?.to
      ? 'withdraw.money.sentOtherAccount'
      : `withdraw.money.${m}`
  );

async function show() {
  was = props.offer ?? null;
  late.value = null;
  notKept.value = [];
  error.value = '';
  picked.value = new Set(open.value.map(docKey));
  isOpen.value = true;
  await focusAfter('[data-test=withdraw-heading]');
}
async function close() {
  isOpen.value = false;
  error.value = '';
  missing.value = null;
  await focusAfter('[data-test=withdraw-open]');
}
function pick(d: Doc, on: boolean) {
  const next = new Set(picked.value);
  if (on) next.add(docKey(d));
  else next.delete(docKey(d));
  picked.value = next;
  missing.value = null;
}
const isMoney = (v: unknown): v is Money => MONEY.includes(v as Money);
function answer(all: Doc[], value: unknown) {
  if (!isMoney(value)) return;
  for (const d of all) money[docKey(d)] = value;
  missing.value = null;
}

/** Something came first while the form was open: said by document. */
watch(
  () => [props.offer, props.states] as const,
  ([offer, states]) => {
    if (!isOpen.value || !was) return;
    const { open, done, gone } = standOf(openOf(was), states);
    // The new request knows only of the answer that is kept.
    const kept = (props.withdrawn ?? []).flatMap((w) => w.documents);
    const lost = openOf(was).flatMap((doc) => {
      const mine = money[docKey(doc)];
      const its = kept.find((x) => docKey(x) === docKey(doc))?.money;
      return mine && its && its !== mine ? [{ doc, mine, kept: its }] : [];
    });
    // Said until the form is opened again, also when the rest is stopped.
    if (lost.length) notKept.value = [...notKept.value, ...lost];
    const held = offer ? [] : open;
    if (done.length + gone.length + held.length)
      late.value = {
        ...{ done, gone, held, together: was.together },
        isMoneyGone: openOf(was).some(
          (d) =>
            d.pays &&
            money[docKey(d)] !== 'notSent' &&
            gone.some((x) => docKey(x) === docKey(d))
        ),
      };
    if (offer) was = offer;
    else isOpen.value = false;
  }
);

const passkeys = ref<{ name: string; deviceName: string }[]>([]);
const passkey = ref('');
onMounted(async () => {
  if (!session.device || !props.offer?.passkey) return;
  try {
    passkeys.value = usablePasskeys(await api.device(token()));
    passkey.value = offered(passkeys.value.map((p) => p.name)) ?? '';
    if (!passkey.value) error.value = t('device.noneHere');
  } catch (err) {
    error.value = handleError(err);
  }
});

async function sendIt(offer: WithdrawOfferView) {
  const said = withdrawBody(offer, {
    picked: picked.value,
    money,
    then: then.value,
    reason: reason.value,
  });
  if (!offer.passkey) {
    await api.withdraw(token(), props.id, {
      approverId: deciderName(),
      ...said,
    });
    return;
  }
  const by = passkey.value;
  if (!by) throw new Error(t('device.noneHere'));
  const { ceremony, options } = await api.startWithdrawalOnDevice(
    token(),
    props.id,
    { by, ...said }
  );
  await api.withdrawOnDevice(token(), ceremony, await signOnDevice(options));
  rememberUsed(by);
}

const reasonOf = (err: unknown) =>
  err instanceof ApiError
    ? (err.details as { reason?: unknown } | null)?.reason
    : null;

async function send() {
  const { offer } = props;
  if (!offer || !outcome.value || sending.value) return;
  error.value = '';
  missing.value = outcome.value.open.length
    ? 'money'
    : !outcome.value.stops.length
    ? 'documents'
    : !reason.value.trim()
    ? 'reason'
    : outcome.value.stops.some((d) => !d.then)
    ? 'then'
    : null;
  if (missing.value) {
    await focusAfter(
      missing.value === 'reason'
        ? '#withdraw-reason'
        : `[data-test=withdraw-${missing.value}] input, [data-test=withdraw-${missing.value}] select`
    );
    return;
  }
  // It was about what came before; this one says how it went.
  late.value = null;
  sending.value = true;
  const { stops } = outcome.value;
  try {
    await sendIt(offer);
    await sent(stops);
  } catch (err) {
    await failed(err, stops);
  } finally {
    sending.value = false;
  }
}

/**
 * It worked, for what was still open: what another person withdrew just before
 * has their answer. So it is read while the form still knows this one's.
 */
async function sent(stops: Doc[]) {
  if (stops.some((d) => money[docKey(d)])) {
    await props.reread().catch(() => undefined);
    await nextTick();
    late.value = null;
  }
  isOpen.value = false;
  if (notKept.value.length) {
    await focusAfter('[data-test=withdraw-not-kept]');
    return;
  }
  reason.value = '';
  emit('withdrawn');
}

/**
 * Not "it didn't work" alone: whether it still counts. What came first is read
 * again, as another program can have posted it, or it was withdrawn and only
 * the answer is missing.
 */
async function failed(err: unknown, sent: Doc[]) {
  let isRead = true;
  try {
    await props.reread();
  } catch {
    isRead = false;
  }
  await nextTick();
  // By the documents: another one's withdrawal isn't this one's.
  const now = standOf(sent, isRead ? props.states : undefined);
  if (now.withdrawn.length && !now.open.length) {
    // Not beside "nothing was withdrawn": the notice says what posted.
    late.value = null;
    isOpen.value = false;
    if (notKept.value.length) {
      await focusAfter('[data-test=withdraw-not-kept]');
      return;
    }
    reason.value = '';
    emit('withdrawn');
    return;
  }
  if (late.value) {
    await focusAfter('[data-test=withdraw-late]');
    return;
  }
  error.value =
    !isRead || (noAnswerOf(err) && !props.offer)
      ? t('withdraw.unknown')
      : now.withdrawn.length && now.open.length
      ? t('withdraw.partly', {
          names: names(now.open),
          others: names(now.withdrawn),
        })
      : reasonOf(err) === 'APPROVED_SINCE' ||
        reasonOf(err) === 'ALREADY_WITHDRAWN'
      ? t('withdraw.changed')
      : err instanceof ApiError && !isTokenRefusal(err)
      ? t('withdraw.failed')
      : `${t('withdraw.failed')} ${handleError(err)}`;
  await focusAfter('[data-test=withdraw-error]');
}
</script>

<template>
  <Notice
    v-if="late"
    level="attention"
    tabindex="-1"
    :title="
      late.done.length
        ? t(forAction('withdraw.late', action), { names: names(late.done) })
        : late.gone.length
        ? `${t('withdraw.lateGone', { names: names(late.gone) })} ${t(
            'withdraw.lateNothing'
          )}`
        : t('withdraw.lateHeld')
    "
    data-test="withdraw-late"
  >
    <p v-if="late.done.length && late.gone.length">
      {{ t('withdraw.lateGone', { names: names(late.gone) }) }}
    </p>
    <p v-if="late.isMoneyGone" data-test="withdraw-late-money">
      {{ t('withdraw.lateGoneMoney') }}
    </p>
    <p v-if="late.held.length" class="wrap-anywhere" data-test="withdraw-held">
      {{
        t(
          late.together && late.done.length && !lapsed
            ? 'withdraw.heldTogether'
            : forAction('withdraw.held', action),
          { names: names(late.held) }
        )
      }}
    </p>
    <p v-if="offer || late.done.length">
      {{ t(offer ? 'withdraw.lateRest' : 'withdraw.lateNext') }}
      <template v-if="action !== 'cancel'">
        <router-link
          v-for="d in late.done.slice(0, 5)"
          :key="docKey(d)"
          :to="{
            name: 'document',
            params: { schemaName: d.schemaName, name: d.name },
          }"
          class="link mr-2"
          data-test="withdraw-late-document"
          >{{ says(d) }}</router-link
        ></template
      >
    </p>
    <p
      v-if="reason.trim() && !offer"
      class="whitespace-pre-wrap break-words"
      data-test="withdraw-kept"
    >
      {{ t('withdraw.kept', { reason: reason.trim() }) }}
    </p>
  </Notice>
  <Notice
    v-if="notKept.length"
    level="attention"
    tabindex="-1"
    :title="t('withdraw.notKept')"
    data-test="withdraw-not-kept"
  >
    <p v-for="x in notKept" :key="docKey(x.doc)" class="wrap-anywhere">
      {{
        t('withdraw.notKeptEach', {
          name: x.doc.name,
          kept: moneyWords(x.kept, x.doc),
          mine: moneyWords(x.mine, x.doc),
        })
      }}
    </p>
    <p>{{ t('withdraw.notKeptThen') }}</p>
    <p
      v-if="reason.trim() && !offer && !late"
      class="whitespace-pre-wrap break-words"
      data-test="withdraw-not-kept-reason"
    >
      {{ t('withdraw.kept', { reason: reason.trim() }) }}
    </p>
  </Notice>
  <Card
    v-if="offer && open.length"
    class="p-4 sm:p-6 space-y-4"
    data-test="withdraw"
  >
    <template v-if="needsDevice">
      <h2 class="font-semibold text-lg">{{ act }}</h2>
      <p class="text-sm" data-test="withdraw-needs-passkey">
        {{ t('withdraw.needsPasskey') }}
      </p>
    </template>
    <Button
      v-else-if="!isOpen"
      variant="outline"
      class="w-full justify-center"
      data-test="withdraw-open"
      @click="show"
      >{{ act }}</Button
    >
    <form v-else class="space-y-4" novalidate @submit.prevent="send">
      <h2
        class="font-semibold text-lg"
        tabindex="-1"
        data-test="withdraw-heading"
      >
        {{ act }}
      </h2>
      <p class="text-sm" data-test="withdraw-limits">
        {{ t(forAction('withdraw.limits', action)) }}
        <template v-if="offer.scope === 'owner' && offer.approvedBy">{{
          t('withdraw.staysOnRecord', { who: offer.approvedBy })
        }}</template>
      </p>

      <!-- Of a batch: what has posted, and what would be stopped. -->
      <template v-if="!isOne">
        <p
          v-if="done.length"
          class="text-sm wrap-anywhere"
          data-test="withdraw-done"
        >
          {{ t('withdraw.done', { names: names(done) }) }}
        </p>
        <fieldset
          class="space-y-2"
          :disabled="sending"
          data-test="withdraw-documents"
        >
          <legend class="text-sm font-medium">
            {{ t('withdraw.which') }}
          </legend>
          <p
            v-if="offer.together"
            class="text-sm"
            data-test="withdraw-together"
          >
            {{ t('withdraw.together') }}
          </p>
          <ul class="scroll-reveal max-h-60 space-y-1 overflow-y-auto text-sm">
            <li v-for="d in open" :key="docKey(d)" class="wrap-anywhere">
              <label v-if="!offer.together" class="flex items-start gap-2">
                <span class="radio flex-shrink-0">
                  <input
                    type="checkbox"
                    :checked="picked.has(docKey(d))"
                    @change="
                      pick(d, ($event.target as HTMLInputElement).checked)
                    "
                  />
                </span>
                <span class="min-w-0">{{ says(d) }}</span>
              </label>
              <template v-else>{{ says(d) }}</template>
            </li>
          </ul>
          <FieldError v-if="missing === 'documents'" field="documents">{{
            t('withdraw.needDocuments')
          }}</FieldError>
        </fieldset>
      </template>

      <!-- The money first. No answer is chosen beforehand. -->
      <fieldset
        v-if="payments.length"
        class="space-y-3"
        :disabled="sending"
        data-test="withdraw-money"
      >
        <template v-if="isOne">
          <legend class="font-medium">{{ question(payments[0]) }}</legend>
          <p class="text-sm">{{ paysWhat(payments[0]) }}</p>
          <label v-for="m in MONEY" :key="m" class="flex items-start gap-2">
            <span class="radio mt-1 flex-shrink-0">
              <input
                type="radio"
                name="withdraw-money"
                :value="m"
                :checked="money[docKey(payments[0])] === m"
                :data-money="m"
                @change="answer(payments, m)"
              />
            </span>
            <span class="min-w-0">{{ moneyWords(m, payments[0]) }}</span>
          </label>
        </template>
        <template v-else>
          <legend class="font-medium">{{ t('withdraw.askEach') }}</legend>
          <div v-if="payments.length > 1" class="space-y-1">
            <Label for="withdraw-all">{{ t('withdraw.answerAll') }}</Label>
            <Select
              id="withdraw-all"
              :model-value="''"
              data-test="withdraw-all"
              @update:model-value="answer(payments, $event)"
            >
              <option value="">{{ t('withdraw.choose') }}</option>
              <option v-for="m in MONEY" :key="m" :value="m">
                {{ t(`withdraw.money.${m}`) }}
              </option>
            </Select>
          </div>
          <div
            v-for="(d, i) in payments"
            :key="docKey(d)"
            class="space-y-1"
            data-test="withdraw-payment"
          >
            <Label :for="`withdraw-money-${i}`" class="wrap-anywhere">{{
              paysWhat(d)
            }}</Label>
            <Select
              :id="`withdraw-money-${i}`"
              :model-value="money[docKey(d)] ?? ''"
              @update:model-value="answer([d], $event)"
            >
              <option value="" disabled>{{ t('withdraw.choose') }}</option>
              <option v-for="m in MONEY" :key="m" :value="m">
                {{ moneyWords(m, d) }}
              </option>
            </Select>
          </div>
        </template>
        <FieldError v-if="missing === 'money'" field="money">{{
          t('withdraw.needMoney')
        }}</FieldError>
      </fieldset>
      <!-- What comes of the answers, as soon as they are given. -->
      <div class="space-y-1 text-sm" role="status" data-test="withdraw-outcome">
        <p v-if="outcome?.refused" class="font-semibold">
          {{
            t(offer.together && !isOne ? 'withdraw.sentAll' : 'withdraw.sent')
          }}
        </p>
        <template v-else>
          <p v-if="outcome?.stays.length" class="wrap-anywhere">
            {{ t('withdraw.sentStays', { names: names(outcome.stays) }) }}
          </p>
          <template
            v-for="m in (['sentOther', 'notSent', 'unknown'] as const)"
            :key="m"
          >
            <p
              v-if="outcome?.stops.some((d) => d.money === m)"
              class="wrap-anywhere"
            >
              {{
                t(`withdraw.then.${m}`, {
                  names: names(outcome.stops.filter((d) => d.money === m)),
                })
              }}
            </p>
          </template>
        </template>
        <!-- After what becomes of them: it stands beside that, not instead. -->
        <p
          v-for="x in asMuch"
          :key="x.name"
          class="font-semibold wrap-anywhere"
          data-test="withdraw-as-much"
        >
          <template v-if="!isOne">{{ x.name }}: </template
          >{{
            t('withdraw.sentAsMuch', {
              payments: x.payments,
              no: t('withdraw.money.notSent'),
            })
          }}
        </p>
      </div>

      <template v-if="isAnswered && !outcome?.refused">
        <Notice
          v-for="k in lacks"
          :key="k"
          level="note"
          :data-test="k.replace('.', '-')"
          >{{ t(k) }}</Notice
        >
        <div class="space-y-2">
          <Label for="withdraw-reason">{{ t('withdraw.reason') }}</Label>
          <Textarea
            id="withdraw-reason"
            v-model="reason"
            rows="3"
            maxlength="2000"
            autocomplete="off"
            :aria-invalid="missing === 'reason'"
            :disabled="sending"
            data-test="withdraw-reason"
          />
          <FieldError v-if="missing === 'reason'" field="reason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <fieldset
          v-if="!hasToChange"
          class="space-y-2"
          :disabled="sending"
          data-test="withdraw-then"
        >
          <legend class="text-sm font-medium">{{ t('withdraw.next') }}</legend>
          <label
            v-for="k in (['wait', 'change'] as const)"
            :key="k"
            class="flex items-start gap-2"
          >
            <span class="radio mt-1 flex-shrink-0">
              <input
                v-model="then"
                type="radio"
                name="withdraw-then"
                :value="k"
              />
            </span>
            <span class="min-w-0"
              >{{ t(`withdraw.next.${k}`) }}
              <span class="block text-sm text-text-muted">{{
                t(
                  `withdraw.next.${k}Help${till && k === 'wait' ? 'Till' : ''}`,
                  {
                    who: decidersWords(
                      offer.scope === 'own' && !isOwnerSignIn()
                        ? offer.approvedBy
                        : null,
                      t
                    ),
                  }
                )
              }}</span></span
            >
          </label>
          <FieldError v-if="missing === 'then'" field="then">{{
            t('withdraw.needThen')
          }}</FieldError>
        </fieldset>
        <div v-if="offer.passkey && passkeys.length > 1" class="space-y-2">
          <Label for="withdraw-passkey">{{ t('device.which') }}</Label>
          <Select id="withdraw-passkey" v-model="passkey" :disabled="sending">
            <option v-for="p in passkeys" :key="p.name" :value="p.name">
              {{ p.deviceName }} ({{ p.name }})
            </option>
          </Select>
        </div>
      </template>
      <p
        v-if="offer.opensFrom && isAnswered && !outcome?.refused"
        class="text-sm"
        data-test="withdraw-opens-from"
      >
        {{ t('withdraw.opensFrom', { version: offer.opensFrom }) }}
      </p>
      <Alert
        v-if="error"
        tone="error"
        tabindex="-1"
        data-test="withdraw-error"
        >{{ error }}</Alert
      >
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="isAnswered && !outcome?.refused"
          type="submit"
          variant="destructive"
          :disabled="sending"
          data-test="withdraw-send"
          >{{ act }}</Button
        >
        <Button
          variant="outline"
          :disabled="sending"
          data-test="withdraw-close"
          @click="close"
          >{{ t('decide.cancel') }}</Button
        >
      </div>
    </form>
  </Card>
</template>
