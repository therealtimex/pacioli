<script setup lang="ts">
/**
 * Issue 381: on the VAT return's page, above the form: the bills on which a
 * passenger car is, or can be, over the limit of 1.6 billion đồng. The owner
 * answers for each bill, on the bill's own return; what follows from it (an
 * amount for [37], one that the accountant shares, a later debit note) is
 * asked where it comes up. Everybody else reads it.
 */
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import {
  markedIn,
  periodName,
  stepOf,
  type CarLimitBill,
  type CarLimitPage,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { focusTarget } from '../lib/fctChoices';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import CarLimitFollowUp from './CarLimitFollowUp.vue';
import CarLimitForm from './CarLimitForm.vue';
import CarLimitTakeBack from './CarLimitTakeBack.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  page: CarLimitPage;
  /** The return on the page. */
  period: string;
  owner: boolean;
  /** Reads the return again, keeping what's shown meanwhile. */
  reload: () => Promise<unknown>;
}>();

const money = (v: string) => amt(v, 'VND');
const name = (p: string) => periodName(p, session.lang, t);
/** The bill whose form is open, and whether it is taken back there. */
const open = ref('');
const back = ref(false);
const saved = ref('');
const failed = ref('');
const sending = ref(false);
const statusEl = shallowRef<HTMLElement | null>(null);
watch(
  () => props.period,
  () => {
    open.value = '';
    saved.value = '';
    failed.value = '';
  }
);

const bills = computed(() =>
  props.page.bills.map((b) => ({ ...b, step: stepOf(b, props.period) }))
);
/** What the owner has said, and where the amount counts. */
function words(b: CarLimitBill): string[] {
  const { car } = b;
  if (!car || car.ended || car.askAgain) {
    if (b.owed) return [t('carLimit.imported')];
    return [
      ...(car?.askAgain ? [t('carLimit.askAgain')] : []),
      ...(car?.ended === 'billGone' ? [t('carLimit.billGone')] : []),
      ...(b.here ? [t('carLimit.intro')] : []),
    ];
  }
  if (Number(car.amount) === 0) return [t('carLimit.noLimit')];
  return [
    t('carLimit.amount', { amount: money(car.amount) }),
    ...car.counts.map((c) =>
      c.line === '25'
        ? t('carLimit.in25', {
            amount: money(c.amount),
            period: name(c.period),
          })
        : t(c.enteredIn ? 'carLimit.entered' : 'carLimit.in37', {
            amount: money(c.amount),
            period: name(c.enteredIn ?? c.period),
          })
    ),
    ...(car.counts.some((c) => c.late)
      ? [t('vatReturn.issue.carFiled')]
      : []),
    ...(car.open !== null
      ? [
          t('carLimit.undecided', {
            amount: money(car.open),
            period: name(b.period),
          }),
        ]
      : []),
    ...(car.notes
      ? [
          car.notes.left === null
            ? t('carLimit.noteAsk', {
                notes: car.notes.documents.map((d) => d.note).join(', '),
              })
            : t('carLimit.noteBack', { amount: money(car.notes.back) }),
        ]
      : []),
  ];
}
/** [37] has been filed in no return: it can be put right again. */
const wrongReturn = (b: CarLimitBill) => {
  const [last, ...others] = markedIn(b);
  if (!last) return '';
  return others.length
    ? t('carLimit.notEnteredOf', { period: name(last) })
    : t('carLimit.notEntered');
};

async function done() {
  await props.reload();
  open.value = '';
  saved.value = t('carLimit.saved');
  await nextTick();
  focusTarget(statusEl.value);
}
async function notEntered(b: CarLimitBill) {
  if (sending.value) return;
  sending.value = true;
  failed.value = '';
  try {
    await api.setApprovalSettings(token(), {
      vatCarLimit: { bill: b.bill, period: b.period, enteredIn: null },
      ...ownerAct(session.name, t('carLimit.reason')),
    });
    await done();
  } catch (err) {
    failed.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
function show(bill: string, takeBack = false) {
  saved.value = '';
  failed.value = '';
  open.value = bill;
  back.value = takeBack;
}
</script>

<template>
  <section
    class="space-y-3"
    aria-labelledby="car-limit-title"
    data-test="car-limit"
  >
    <h2 id="car-limit-title" class="text-lg font-semibold">
      {{ t('carLimit.title') }}
    </h2>
    <Card
      v-for="b in bills"
      :key="b.bill"
      as="div"
      class="space-y-3 p-4"
      data-test="car-limit-bill"
      :data-bill="b.bill"
    >
      <h3 class="font-semibold">
        <router-link
          :to="{
            name: 'document',
            params: { schemaName: 'PurchaseInvoice', name: b.bill },
          }"
          class="link wrap-anywhere"
          >{{ b.bill }}</router-link
        >
      </h3>
      <p
        v-for="(w, i) in words(b)"
        :key="i"
        class="text-sm break-words"
        data-test="car-limit-words"
      >
        {{ w }}
      </p>
      <p
        v-if="b.car && !b.car.ended && !b.car.askAgain"
        class="text-sm text-text-muted"
        data-test="car-limit-by"
      >
        {{
          t('carLimit.by', {
            who: b.car.answeredBy,
            date: day(b.car.answeredAt.slice(0, 10)),
          })
        }}
      </p>
      <p
        v-if="!owner && b.step"
        class="text-sm"
        data-test="car-limit-not-owner"
      >
        {{ t('carLimit.notOwner') }}
      </p>
      <template v-if="owner">
        <CarLimitTakeBack
          v-if="open === b.bill && back"
          :bill="b"
          @saved="done"
          @cancel="open = ''"
        />
        <CarLimitForm
          v-else-if="open === b.bill"
          :bill="b"
          @saved="done"
          @cancel="open = ''"
        />
        <template v-else>
          <CarLimitFollowUp
            v-if="
              b.step === 'split' || b.step === 'entered' || b.step === 'note'
            "
            :key="`${b.bill}-${b.step}`"
            :bill="b"
            :step="b.step"
            :period="period"
            @saved="done"
          />
          <div class="flex flex-wrap items-center gap-2">
            <Button
              v-if="(b.step === 'answer' || b.step === 'again') && !b.owed"
              data-test="car-limit-answer-now"
              @click="show(b.bill)"
              >{{ t('carLimit.answerNow') }}</Button
            >
            <template v-else-if="b.here && b.car && !b.car.ended">
              <Button
                variant="outline"
                size="sm"
                data-test="car-limit-change"
                @click="show(b.bill)"
                >{{ t('carLimit.change') }}</Button
              >
              <Button
                variant="outline"
                size="sm"
                data-test="car-limit-take-back"
                @click="show(b.bill, true)"
                >{{ t('carLimit.takeBack') }}</Button
              >
            </template>
            <Button
              v-if="wrongReturn(b)"
              variant="outline"
              size="sm"
              :loading="sending"
              data-test="car-limit-not-entered"
              @click="notEntered(b)"
              >{{ wrongReturn(b) }}</Button
            >
          </div>
        </template>
      </template>
      <router-link
        v-if="!b.here"
        :to="{ query: { period: b.period } }"
        class="link text-sm"
        data-test="car-limit-own-return"
        >{{ t('carLimit.ownReturn', { period: name(b.period) }) }}</router-link
      >
    </Card>
    <Alert v-if="failed" tone="error" data-test="car-limit-failed">{{
      failed
    }}</Alert>
    <!-- Always there, so that a save is announced. -->
    <p
      ref="statusEl"
      role="status"
      tabindex="-1"
      class="text-sm"
      :class="{ 'sr-only': !saved }"
    >
      <span v-if="saved" data-test="car-limit-saved">{{ saved }}</span>
    </p>
  </section>
</template>
