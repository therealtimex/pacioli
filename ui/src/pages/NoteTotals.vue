<script setup lang="ts">
/**
 * Issue 413: the credit and debit notes from Frappe Books whose total it worked
 * out wrongly, or whose total can't be told (GET /api/note-totals), and the
 * owner's word on each (POST /api/note-totals/answer). Nothing is posted here:
 * the agent drafts the entry, and it is approved as every draft. Reached from
 * Home, a party's balance and Settings; not in the menu, as most have none.
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { NoteOnList } from '../../../agent-tools/viewTypes';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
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
  meansWords,
  NOTE_ANSWERS,
  noteWords,
} from '../lib/noteTotals';
import { errorWords } from '../lib/pageState';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('noteTotals.title'));
const route = useRoute();
const list = useLoad(async () => (await api.noteTotals(token())).notes);

const notes = computed(() => list.data.value ?? []);
const waiting = computed(() => notes.value.filter((n) => !n.answer));
const open = computed(() => waiting.value.filter((n) => n.state !== 'mended'));
const mended = computed(() =>
  waiting.value.filter((n) => n.state === 'mended')
);
const answered = computed(() => notes.value.filter((n) => n.answer));

/** Product/UX: a card is long, so only the first few stand open. */
const FIRST = 5;
const all = ref<Record<string, boolean>>({});
const groups = computed(() =>
  [
    { id: 'open', rows: open.value },
    { id: 'mended', rows: mended.value },
  ]
    .filter(({ rows }) => rows.length)
    .map((group) => ({
      ...group,
      shown: all.value[group.id] ? group.rows : group.rows.slice(0, FIRST),
    }))
);
const cardId = (n: NoteOnList) => `note-${n.schemaName}-${n.note}`;
const byId = (id: string) => `[id="${id}"]`;
/** The button goes, so the first note that it brings takes the focus. */
function showAll(id: string, rows: NoteOnList[]) {
  all.value = { ...all.value, [id]: true };
  void focusAfter(byId(cardId(rows[FIRST])));
}
onMounted(async () => {
  await list.load();
  // From a balance: the note that it is about.
  const its = waiting.value.find((n) => n.note === route.query.note);
  if (!its) return;
  const id = its.state === 'mended' ? 'mended' : 'open';
  all.value = { ...all.value, [id]: true };
  await focusAfter(byId(cardId(its)));
});

const asked = ref<{ notes: NoteOnList[]; answer: string } | null>(null);
const reason = ref('');
const missing = ref(false);
const sending = ref(false);
const error = ref('');
/** Whether the list has changed under the answer that was just sent. */
const changed = ref(false);
function ask(about: NoteOnList[], answer: string) {
  asked.value = { notes: about, answer };
  reason.value = '';
  missing.value = false;
  error.value = '';
  changed.value = false;
}
/**
 * Another window, or the agent's entry, can have settled a note since the list
 * was read; the server then saves nothing. The list as it is now, if so.
 */
async function listIfChanged(about: NoteOnList[]) {
  try {
    const now = (await api.noteTotals(token())).notes;
    const same = (n: NoteOnList) =>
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
  if (missing.value) return void focusAfter('#note-totals-reason');
  sending.value = true;
  error.value = '';
  try {
    const out = await api.answerNoteTotals(token(), {
      notes: asked.value.notes.map(({ schemaName, note, state }) => ({
        schemaName,
        note,
        state,
      })),
      answer: asked.value.answer,
      ...ownerAct(session.name, reason.value),
    });
    list.data.value = out.notes;
    asked.value = null;
    await focusAfter('#note-totals-counts');
  } catch (err) {
    const now = asked.value && (await listIfChanged(asked.value.notes));
    if (now) {
      list.data.value = now;
      asked.value = null;
      changed.value = true;
      return void (await focusAfter('#note-totals-changed'));
    }
    error.value = handleError(err);
    await focusAfter('#note-totals-error');
  } finally {
    sending.value = false;
  }
}
const names = (about: NoteOnList[]) =>
  about.length === 1
    ? about[0].note
    : t('noteTotals.several', { count: num(about.length) });
const books = computed(() => session.company?.currency ?? '');
</script>

<template>
  <main class="space-y-4 p-3 sm:p-6" data-test="note-totals">
    <PageHeader :title="t('noteTotals.title')" :intro="t('noteTotals.intro')" />
    <Alert
      v-if="changed"
      id="note-totals-changed"
      tone="warn"
      tabindex="-1"
      data-test="note-totals-changed"
      >{{ t('noteTotals.changed') }}</Alert
    >
    <StateBlock
      :state="
        list.error.value
          ? 'error'
          : !list.data.value
          ? 'loading'
          : notes.length
          ? 'ready'
          : 'empty'
      "
      :rows="3"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="note-totals-none">{{
          t('noteTotals.none')
        }}</span></template
      >
      <div class="space-y-6">
        <p id="note-totals-counts" tabindex="-1" data-test="note-totals-counts">
          {{
            waiting.length
              ? t('noteTotals.counts', {
                  open: num(open.length),
                  mended: num(mended.length),
                })
              : t('noteTotals.allAnswered')
          }}
        </p>
        <section
          v-for="g in groups"
          :key="g.id"
          class="space-y-4"
          :aria-labelledby="`note-totals-${g.id}`"
          :data-test="`note-totals-${g.id}`"
        >
          <h2 :id="`note-totals-${g.id}`" class="font-semibold text-lg">
            {{ t(`noteTotals.group.${g.id}`) }}
          </h2>
          <ul class="space-y-3">
            <li v-for="n in g.shown" :key="cardId(n)">
              <Card
                :id="cardId(n)"
                tabindex="-1"
                class="space-y-3 p-4"
                data-test="note-total"
              >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: n.schemaName, name: n.note },
                    }"
                    class="link font-medium"
                    >{{ n.note }}</router-link
                  >
                  <span>{{ n.party }}</span>
                  <span class="text-text-muted">{{ day(n.date) }}</span>
                  <Badge v-if="n.raisesBalance && n.balanceOff">{{
                    t('noteTotals.tooHigh', {
                      off: amtNamed(n.balanceOff, books),
                    })
                  }}</Badge>
                </div>
                <dl class="tnum flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <div class="flex gap-2">
                    <dt class="text-text-muted">{{ t('noteTotals.paper') }}</dt>
                    <dd>{{ amt(n.paper, n.currency) }} {{ n.currency }}</dd>
                  </div>
                  <div v-if="n.right" class="flex gap-2">
                    <dt class="text-text-muted">{{ t('noteTotals.sum') }}</dt>
                    <dd>{{ amt(n.right, n.currency) }} {{ n.currency }}</dd>
                  </div>
                </dl>
                <p v-for="words in noteWords(n, books)" :key="words">
                  {{ words }}
                </p>
                <div
                  v-if="n.clearedBefore.length"
                  class="space-y-1"
                  data-test="note-total-cleared"
                >
                  <p class="font-medium">{{ t('noteTotals.cleared') }}</p>
                  <ul class="list-disc pl-5">
                    <li v-for="c in n.clearedBefore" :key="c.name">
                      <router-link
                        :to="{
                          name: 'document',
                          params: { schemaName: c.schemaName, name: c.name },
                        }"
                        class="link"
                        >{{ c.name }}</router-link
                      >, {{ day(c.date) }}
                    </li>
                  </ul>
                </div>
                <div v-if="g.id === 'open'" class="flex flex-wrap gap-2">
                  <Button
                    v-for="answer in NOTE_ANSWERS[n.state]"
                    :key="answer"
                    variant="outline"
                    :data-test="`note-total-${answer}`"
                    @click="ask([n], answer)"
                    >{{ answerWords(n, answer) }}</Button
                  >
                </div>
              </Card>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <Button
              v-if="g.shown.length < g.rows.length"
              variant="outline"
              :data-test="`note-totals-all-${g.id}`"
              @click="showAll(g.id, g.rows)"
              >{{
                t('noteTotals.showAll', { count: num(g.rows.length) })
              }}</Button
            >
            <Button
              v-if="g.id === 'mended'"
              variant="outline"
              data-test="note-totals-seen"
              @click="ask(g.rows, 'seen')"
              >{{
                t('noteTotals.seenAll', { count: num(g.rows.length) })
              }}</Button
            >
          </div>
        </section>
        <details v-if="answered.length" data-test="note-totals-answered">
          <summary class="cursor-pointer font-semibold text-lg">
            {{ t('noteTotals.answered', { count: num(answered.length) }) }}
          </summary>
          <ul class="mt-3 space-y-3">
            <li v-for="n in answered" :key="cardId(n)">
              <Card class="space-y-2 p-4" data-test="note-total-answered">
                <p>
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: n.schemaName, name: n.note },
                    }"
                    class="link font-medium"
                    >{{ n.note }}</router-link
                  >, {{ n.party }}:
                  {{
                    answerWords(n, n.answer!.answer)
                  }}
                </p>
                <p class="break-words text-sm text-text-muted">
                  {{ n.answer!.by }}, {{ when(n.answer!.on) }}:
                  {{ n.answer!.reason }}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  :aria-label="t('noteTotals.takeBackOf', { note: n.note })"
                  data-test="note-total-back"
                  @click="ask([n], 'open')"
                  >{{ t('noteTotals.takeBack') }}</Button
                >
              </Card>
            </li>
          </ul>
        </details>
      </div>
    </StateBlock>
    <Dialog
      id="note-totals-dialog"
      :open="!!asked"
      :dismissal="sending ? 'explicit' : 'quick'"
      data-test="note-totals-dialog"
      @close="asked = null"
    >
      <template #title>{{
        asked
          ? asked.answer === 'open'
            ? t('noteTotals.takeBackOf', { note: names(asked.notes) })
            : `${names(asked.notes)}: ${answerWords(
                asked.notes[0],
                asked.answer
              )}`
          : ''
      }}</template>
      <div v-if="asked" class="space-y-3">
        <p>{{ meansWords(asked.notes[0], asked.answer, books) }}</p>
        <div class="space-y-1">
          <Label for="note-totals-reason">{{ t('noteTotals.reason') }}</Label>
          <Textarea
            id="note-totals-reason"
            v-model="reason"
            maxlength="2000"
            rows="3"
            :aria-invalid="missing ? 'true' : undefined"
            data-test="note-totals-reason"
          />
          <FieldError v-if="missing" field="note-totals-reason">{{
            t('noteTotals.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="note-totals-error"
          tone="error"
          tabindex="-1"
          data-test="note-totals-error"
          >{{ error }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="note-totals-cancel"
          @click="asked = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button :loading="sending" data-test="note-totals-send" @click="send">{{
          t('noteTotals.save')
        }}</Button>
      </template>
    </Dialog>
  </main>
</template>
