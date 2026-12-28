<script setup lang="ts">
/**
 * Issue 416: the invoices and bills from Frappe Books that showed another
 * amount open than was owed (GET /api/open-amounts), and the owner's word on
 * each (POST /api/open-amounts/answer): how much money really moved. Nothing
 * is posted here. An answer that leaves something to do keeps the invoice on
 * the list. Reached from Home, a balance, the invoice and Settings; not in the
 * menu, as most have none.
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { OpenAmountOnList } from '../../../agent-tools/viewTypes';
import LinkedText from '../components/LinkedText.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { amt, amtNamed, day, num, when } from '../lib/format';
import {
  answerWords,
  asksOfPayment,
  draftsNamed,
  meansWords,
  notForItWords,
  onlyPartWords,
  OPEN_AMOUNT_ANSWERS,
  openAmountWords,
  questionOfPayment,
} from '../lib/openAmounts';
import { errorWords } from '../lib/pageState';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('openAmounts.title'));
const route = useRoute();
const list = useLoad(async () => (await api.openAmounts(token())).invoices);

const invoices = computed(() => list.data.value ?? []);
/** Answered, but with something left to do: it stays here. */
const waiting = computed(() =>
  invoices.value.filter((n) => !n.answer || n.toDo)
);
const open = computed(() =>
  waiting.value.filter((n) => n.state !== 'putRight')
);
const putRight = computed(() =>
  waiting.value.filter((n) => n.state === 'putRight')
);
const answered = computed(() =>
  invoices.value.filter((n) => n.answer && !n.toDo)
);

/** Product/UX: a card is long, so only the first few stand open; on a phone fewer. */
const FIRST = 5;
const FIRST_ON_PHONE = 3;
const all = ref<Record<string, boolean>>({});
const groups = computed(() =>
  [
    { id: 'open', rows: open.value },
    { id: 'putRight', rows: putRight.value },
  ]
    .filter(({ rows }) => rows.length)
    .map((group) => ({
      ...group,
      shown: all.value[group.id] ? group.rows : group.rows.slice(0, FIRST),
    }))
);
const cardId = (n: OpenAmountOnList) => `open-amount-${n.schemaName}-${n.name}`;
const byId = (id: string) => `[id="${id}"]`;
/** The button goes, so the first card that it brings takes the focus. */
function showAll(id: string, rows: OpenAmountOnList[]) {
  // Tailwind's sm, as the cards' classes below.
  const wide = window.matchMedia('(min-width: 640px)').matches;
  all.value = { ...all.value, [id]: true };
  void focusAfter(byId(cardId(rows[wide ? FIRST : FIRST_ON_PHONE])));
}
onMounted(async () => {
  await list.load();
  // From a balance or the invoice: the one that it is about.
  const its = waiting.value.find((n) => n.name === route.query.invoice);
  if (!its) return;
  const id = its.state === 'putRight' ? 'putRight' : 'open';
  all.value = { ...all.value, [id]: true };
  await focusAfter(byId(cardId(its)));
});

const asked = ref<{ invoices: OpenAmountOnList[]; answer: string } | null>(
  null
);
const reason = ref('');
const missing = ref(false);
const sending = ref(false);
const error = ref('');
/** Whether the list has changed under the answer that was just sent. */
const changed = ref(false);
function ask(about: OpenAmountOnList[], answer: string) {
  asked.value = { invoices: about, answer };
  reason.value = '';
  missing.value = false;
  error.value = '';
  changed.value = false;
}
/**
 * Another window, or the agent's entry, can have settled an invoice since the list
 * was read; the server then saves nothing. The list as it is now, if so.
 */
async function listIfChanged(about: OpenAmountOnList[]) {
  try {
    const now = (await api.openAmounts(token())).invoices;
    const same = (n: OpenAmountOnList) =>
      now.some(
        (its) =>
          cardId(its) === cardId(n) &&
          its.state === n.state &&
          !its.answer === !n.answer
      );
    return about.every(same) ? null : now;
  } catch {
    return null;
  }
}
async function send() {
  if (!asked.value) return;
  missing.value = !reason.value.trim();
  if (missing.value) return void focusAfter('#open-amounts-reason');
  sending.value = true;
  error.value = '';
  try {
    const out = await api.answerOpenAmounts(token(), {
      invoices: asked.value.invoices.map(({ schemaName, name, state }) => ({
        schemaName,
        name,
        state,
      })),
      answer: asked.value.answer,
      ...ownerAct(session.name, reason.value),
    });
    list.data.value = out.invoices;
    asked.value = null;
    await focusAfter('#open-amounts-counts');
  } catch (err) {
    const now = asked.value && (await listIfChanged(asked.value.invoices));
    if (now) {
      list.data.value = now;
      asked.value = null;
      changed.value = true;
      return void (await focusAfter('#open-amounts-changed'));
    }
    error.value = handleError(err);
    await focusAfter('#open-amounts-error');
  } finally {
    sending.value = false;
  }
}
const names = (about: OpenAmountOnList[]) =>
  about.length === 1
    ? about[0].name
    : t('openAmounts.several', { count: num(about.length) });
</script>

<template>
  <main class="space-y-4 p-3 sm:p-6" data-test="open-amounts">
    <PageHeader
      :title="t('openAmounts.title')"
      :intro="t('openAmounts.intro')"
    />
    <Alert
      v-if="changed"
      id="open-amounts-changed"
      tone="warn"
      tabindex="-1"
      data-test="open-amounts-changed"
      >{{ t('openAmounts.changed') }}</Alert
    >
    <StateBlock
      :state="
        list.error.value
          ? 'error'
          : !list.data.value
          ? 'loading'
          : invoices.length
          ? 'ready'
          : 'empty'
      "
      :rows="3"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="open-amounts-none">{{
          t('openAmounts.none')
        }}</span></template
      >
      <div class="space-y-6">
        <p
          id="open-amounts-counts"
          tabindex="-1"
          data-test="open-amounts-counts"
        >
          {{
            waiting.length
              ? t('openAmounts.counts', {
                  open: num(open.length),
                  putRight: num(putRight.length),
                })
              : t('openAmounts.allAnswered')
          }}
        </p>
        <section
          v-for="g in groups"
          :key="g.id"
          class="space-y-4"
          :aria-labelledby="`open-amounts-${g.id}`"
          :data-test="`open-amounts-${g.id}`"
        >
          <h2 :id="`open-amounts-${g.id}`" class="font-semibold text-lg">
            {{ t(`openAmounts.group.${g.id}`) }}
          </h2>
          <ul class="space-y-3">
            <li
              v-for="(n, i) in g.shown"
              :key="cardId(n)"
              :class="{ 'hidden sm:block': !all[g.id] && i >= FIRST_ON_PHONE }"
            >
              <Card
                :id="cardId(n)"
                tabindex="-1"
                class="space-y-3 p-4"
                data-test="open-amount"
              >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: n.schemaName, name: n.name },
                    }"
                    class="link font-medium"
                    >{{ n.name }}</router-link
                  >
                  <span>{{ n.party }}</span>
                  <span class="text-text-muted">{{ day(n.date) }}</span>
                </div>
                <dl class="tnum flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <div class="flex gap-2">
                    <dt class="text-text-muted">
                      {{ t('openAmounts.shown') }}
                    </dt>
                    <dd>{{ amt(n.shown, n.currency) }} {{ n.currency }}</dd>
                  </div>
                  <div class="flex gap-2">
                    <dt class="text-text-muted">{{ t('openAmounts.now') }}</dt>
                    <dd>{{ amt(n.open, n.currency) }} {{ n.currency }}</dd>
                  </div>
                </dl>
                <p v-for="words in openAmountWords(n)" :key="words">
                  <LinkedText :text="words" :documents="draftsNamed(n)" />
                </p>
                <!-- A draft that settles it: nothing to compare or to answer. -->
                <component
                  :is="asksOfPayment(n) || n.answer ? 'div' : 'details'"
                  v-if="g.id === 'open' && !n.settling"
                  data-test="open-amount-ask"
                >
                  <summary
                    v-if="!asksOfPayment(n) && !n.answer"
                    class="cursor-pointer font-medium"
                  >
                    {{ notForItWords(n) }}
                  </summary>
                  <div
                    class="space-y-3"
                    :class="{ 'mt-3': !asksOfPayment(n) && !n.answer }"
                  >
                    <p v-if="!asksOfPayment(n) && !n.answer">
                      {{ questionOfPayment(n) }}
                    </p>
                    <div
                      v-if="
                        n.settledBy.length && (asksOfPayment(n) || !n.answer)
                      "
                      class="space-y-1"
                      data-test="open-amount-settled"
                    >
                      <p class="font-medium">{{ t('openAmounts.compare') }}</p>
                      <ul class="list-disc pl-5">
                        <li v-for="c in n.settledBy" :key="c.name">
                          <router-link
                            :to="{
                              name: 'document',
                              params: {
                                schemaName: c.schemaName,
                                name: c.name,
                              },
                            }"
                            class="link"
                            >{{ c.name }}</router-link
                          >, {{ day(c.date) }}:
                          {{ amtNamed(c.amount, n.currency) }}
                        </li>
                      </ul>
                    </div>
                    <p v-if="n.answer" data-test="open-amount-to-do">
                      <span class="font-medium">{{
                        t('openAmounts.toDo', {
                          answer: answerWords(n, n.answer.answer),
                        })
                      }}</span>
                      {{ meansWords(n, n.answer.answer) }}
                    </p>
                    <div class="flex flex-wrap gap-2">
                      <Button
                        v-if="n.answer"
                        variant="outline"
                        :aria-label="
                          t('openAmounts.takeBackOf', { name: n.name })
                        "
                        data-test="open-amount-back"
                        @click="ask([n], 'open')"
                        >{{ t('openAmounts.takeBack') }}</Button
                      >
                      <Button
                        v-for="answer in n.answer
                          ? []
                          : OPEN_AMOUNT_ANSWERS[n.state]"
                        :key="answer"
                        variant="outline"
                        :data-test="`open-amount-${answer}`"
                        @click="ask([n], answer)"
                        >{{ answerWords(n, answer) }}</Button
                      >
                    </div>
                    <p
                      v-if="n.state === 'paidTooLittle' && !n.answer"
                      class="text-sm text-text-muted"
                    >
                      {{ onlyPartWords(n) }}
                    </p>
                  </div>
                </component>
              </Card>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <Button
              v-if="!all[g.id] && g.rows.length > FIRST_ON_PHONE"
              variant="outline"
              :class="{ 'sm:hidden': g.rows.length <= FIRST }"
              :data-test="`open-amounts-all-${g.id}`"
              @click="showAll(g.id, g.rows)"
              >{{
                t('openAmounts.showAll', { count: num(g.rows.length) })
              }}</Button
            >
            <Button
              v-if="g.id === 'putRight'"
              variant="outline"
              data-test="open-amounts-seen"
              @click="ask(g.rows, 'seen')"
              >{{
                t('openAmounts.seenAll', { count: num(g.rows.length) })
              }}</Button
            >
          </div>
        </section>
        <details v-if="answered.length" data-test="open-amounts-answered">
          <summary class="cursor-pointer font-semibold text-lg">
            {{ t('openAmounts.answered', { count: num(answered.length) }) }}
          </summary>
          <ul class="mt-3 space-y-3">
            <li v-for="n in answered" :key="cardId(n)">
              <Card class="space-y-2 p-4" data-test="open-amount-answered">
                <p>
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: n.schemaName, name: n.name },
                    }"
                    class="link font-medium"
                    >{{ n.name }}</router-link
                  >,
                  <router-link
                    :to="{ name: 'party-statement', query: { party: n.party } }"
                    class="link"
                    >{{ n.party }}</router-link
                  >:
                  {{ answerWords(n, n.answer!.answer) }}
                </p>
                <!-- Product/UX: who is owed what doesn't go with the question. -->
                <p v-if="n.state === 'paidTooMuch'">
                  {{ meansWords(n, n.answer!.answer) }}
                </p>
                <p class="break-words text-sm text-text-muted">
                  {{ n.answer!.by }}, {{ when(n.answer!.on) }}:
                  {{ n.answer!.reason }}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  :aria-label="t('openAmounts.takeBackOf', { name: n.name })"
                  data-test="open-amount-back"
                  @click="ask([n], 'open')"
                  >{{ t('openAmounts.takeBack') }}</Button
                >
              </Card>
            </li>
          </ul>
        </details>
      </div>
    </StateBlock>
    <Dialog
      id="open-amounts-dialog"
      :open="!!asked"
      :dismissal="sending ? 'explicit' : 'quick'"
      data-test="open-amounts-dialog"
      @close="asked = null"
    >
      <template #title>{{
        asked
          ? asked.answer === 'open'
            ? t('openAmounts.takeBackOf', { name: names(asked.invoices) })
            : `${names(asked.invoices)}: ${answerWords(
                asked.invoices[0],
                asked.answer
              )}`
          : ''
      }}</template>
      <div v-if="asked" class="space-y-3">
        <p>{{ meansWords(asked.invoices[0], asked.answer) }}</p>
        <div class="space-y-1">
          <Label for="open-amounts-reason">{{ t('openAmounts.reason') }}</Label>
          <Textarea
            id="open-amounts-reason"
            v-model="reason"
            maxlength="2000"
            rows="3"
            :aria-invalid="missing ? 'true' : undefined"
            data-test="open-amounts-reason"
          />
          <FieldError v-if="missing" field="open-amounts-reason">{{
            t('openAmounts.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="open-amounts-error"
          tone="error"
          tabindex="-1"
          data-test="open-amounts-error"
          >{{ error }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="open-amounts-cancel"
          @click="asked = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="sending"
          data-test="open-amounts-send"
          @click="send"
          >{{ t('openAmounts.save') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>
