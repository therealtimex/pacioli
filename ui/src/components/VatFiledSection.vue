<script setup lang="ts">
/**
 * Issue 403: right under the period of the VAT return's page: whether this
 * return is recorded as filed, and with what. The owner records it here;
 * everybody else reads it. "No filing recorded" says nothing about the tax
 * office: Pacioli doesn't know what was sent there.
 */
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { focusTarget } from '../lib/fctChoices';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import {
  dongOf,
  FILED_LINES,
  type FiledFigures,
  type VatFiledPage,
} from '../lib/vatFiled';
import VatFiledAnswers from './VatFiledAnswers.vue';
import VatFiledEntries from './VatFiledEntries.vue';
import VatFiledForm from './VatFiledForm.vue';
import VatFiledPlaces from './VatFiledPlaces.vue';
import VatFiledSlips from './VatFiledSlips.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  page: VatFiledPage;
  owner: boolean;
  /** Reads the return and this record again, keeping what's shown. */
  reload: () => Promise<unknown>;
  /** Issue 427: the question that a notice sent the owner to. */
  ask?: '22' | 'Sales';
  /** Issue 455: [37] and [38] as the owner stated them on this page. */
  stated?: { '37'?: string; '38'?: string };
}>();
const emit = defineEmits<{ (e: 'asked'): void }>();

const money = (n: bigint) => `${amt(String(n), 'VND')} đồng`;
const name = (p: string) => periodName(p, session.lang, t);
const open = ref<'' | 'first' | 'further' | 'corrected' | 'undone'>('');
const shown = ref(false);
const saved = ref(false);
const failed = ref('');
const sending = ref(false);
const statusEl = shallowRef<HTMLElement | null>(null);
watch(
  () => props.page.period,
  () => {
    open.value = '';
    shown.value = false;
    saved.value = false;
    failed.value = '';
  }
);

const record = computed(() => props.page.record);
/** Why nothing can be recorded for this period now; '': it can. */
const closed = computed(() => {
  const p = props.page;
  if (p.overlaps) return t('vatFiled.overlaps', { period: name(p.overlaps) });
  if (p.notAPeriod) return t('vatFiled.notAPeriod');
  return p.only43 || p.now ? '' : t('vatFiled.unread');
});
/** The figures in one line: what was to pay, or else what goes on. */
const figures = (f: FiledFigures) =>
  FILED_LINES.filter((l) => f[l] !== undefined).map((l) => ({
    line: l,
    label: t(`vatFiled.line.${l}`),
    amount: money(dongOf(f[l])),
  }));
const short = computed(() => {
  const f = record.value?.figures ?? {};
  const main = figures(f).filter(
    ({ line }) =>
      ['40', '43', '42'].includes(line) && dongOf(f[line]) !== 0n
  );
  return main.length ? main : figures(f).filter(({ line }) => line === '43');
});
/** All figures are open below, so the short line would say one twice. */
const isListed = computed(
  () => shown.value && (!open.value || open.value === 'undone')
);
const difference = computed(() => {
  const d = props.page.difference;
  if (!d) return [];
  const net = dongOf(d.net);
  const imports = dongOf(d.imports);
  const size = (n: bigint) => money(n < 0n ? -n : n);
  return [
    t(net < 0n ? 'vatFiled.lessSaved' : 'vatFiled.moreSaved', {
      amount: size(net),
    }),
    ...(imports !== 0n
      ? [
          t(
            dongOf(d.rest) === 0n
              ? 'vatFiled.byImports'
              : 'vatFiled.partImports',
            { amount: size(imports) }
          ),
        ]
      : []),
  ];
});
const canChange = computed(
  () => props.owner && !!record.value && !props.page.overlaps
);

async function done() {
  await props.reload();
  open.value = '';
  saved.value = true;
  await nextTick();
  focusTarget(statusEl.value);
}
function show(mode: typeof open.value) {
  saved.value = false;
  failed.value = '';
  open.value = mode;
}
async function undo() {
  if (sending.value || !record.value) return;
  sending.value = true;
  failed.value = '';
  try {
    await api.setApprovalSettings(token(), {
      vatFiled: {
        period: props.page.period,
        kind: 'undone',
        record: record.value.record,
      },
      ...ownerAct(session.name, t('vatFiled.reason')),
    });
    shown.value = false;
    await done();
  } catch (err) {
    failed.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <Card
    class="space-y-3 p-4"
    aria-labelledby="vat-filed-title"
    data-test="vat-filed"
  >
    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div class="min-w-0 space-y-1">
        <h2 id="vat-filed-title" class="font-semibold">
          {{ t('vatFiled.title') }}
        </h2>
        <template v-if="record">
          <p class="text-sm" data-test="vat-filed-day-saved">
            {{
              t(record.first ? 'vatFiled.onAgain' : 'vatFiled.on', {
                date: day(record.filedOn),
              })
            }}
          </p>
          <p
            v-for="f in isListed ? [] : short"
            :key="f.line"
            class="text-sm tabular-nums"
            data-test="vat-filed-short"
          >
            {{ f.label }}: <span class="font-medium">{{ f.amount }}</span>
          </p>
          <p
            v-for="(d, i) in open ? [] : difference"
            :key="i"
            class="text-sm tabular-nums"
            data-test="vat-filed-differs"
          >
            {{ d }}
          </p>
        </template>
        <template v-else>
          <p class="text-sm" data-test="vat-filed-none">
            {{ t('vatFiled.none') }}
          </p>
          <p v-if="page.leftOut" class="text-sm" data-test="vat-filed-left-out">
            {{ t('vatFiled.leftOut') }}
          </p>
          <p v-if="closed" class="text-sm" data-test="vat-filed-closed">
            {{ closed }}
          </p>
        </template>
      </div>
      <template v-if="!open">
        <Button
          v-if="record"
          variant="outline"
          size="sm"
          :aria-expanded="shown"
          data-test="vat-filed-view"
          @click="shown = !shown"
          >{{ t(shown ? 'vatFiled.hide' : 'vatFiled.view') }}</Button
        >
        <Button
          v-else-if="owner && !closed"
          variant="outline"
          size="sm"
          data-test="vat-filed-record"
          @click="show('first')"
          >{{ t('vatFiled.record') }}</Button
        >
      </template>
    </div>

    <VatFiledForm
      v-if="open && open !== 'undone'"
      :key="open"
      :page="page"
      :mode="open"
      :stated="open === 'first' ? stated : undefined"
      @saved="done"
      @cancel="open = ''"
      @changed="reload"
    />
    <div v-else-if="record && shown" class="space-y-3">
      <ul class="space-y-1 text-sm" data-test="vat-filed-figures">
        <li
          v-for="f in figures(record.figures)"
          :key="f.line"
          class="tabular-nums"
        >
          {{ f.label }}: {{ f.amount }}
        </li>
      </ul>
      <div v-if="record.first" class="space-y-1 text-sm">
        <p class="font-medium">
          {{ t('vatFiled.first', { date: day(record.first.filedOn) }) }}
        </p>
        <ul class="space-y-1" data-test="vat-filed-first">
          <li
            v-for="f in figures(record.first.figures)"
            :key="f.line"
            class="tabular-nums"
          >
            {{ f.label }}: {{ f.amount }}
          </li>
        </ul>
      </div>
      <p class="text-sm text-text-muted" data-test="vat-filed-by">
        {{ t('vatFiled.by', { who: record.by }) }}
      </p>
      <form
        v-if="open === 'undone'"
        class="space-y-3"
        data-test="vat-filed-undo-form"
        @submit.prevent="undo"
      >
        <p class="text-sm">
          {{ t('vatFiled.undoAsk', { period: name(page.period) }) }}
        </p>
        <Alert v-if="failed" tone="error" data-test="vat-filed-failed">{{
          failed
        }}</Alert>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" :loading="sending" data-test="vat-filed-undo">{{
            t('vatFiled.undoSave')
          }}</Button>
          <Button
            type="button"
            variant="outline"
            data-test="vat-filed-keep"
            @click="open = ''"
            >{{ t('vatFiled.keep') }}</Button
          >
        </div>
      </form>
      <div v-else-if="canChange" class="flex flex-wrap gap-2">
        <Button
          v-if="!closed"
          variant="outline"
          size="sm"
          data-test="vat-filed-further"
          @click="show('further')"
          >{{ t('vatFiled.further') }}</Button
        >
        <Button
          variant="outline"
          size="sm"
          data-test="vat-filed-correct"
          @click="show('corrected')"
          >{{ t('vatFiled.correct') }}</Button
        >
        <Button
          variant="outline"
          size="sm"
          data-test="vat-filed-take-back"
          @click="show('undone')"
          >{{ t('vatFiled.takeBack') }}</Button
        >
      </div>
    </div>

    <VatFiledAnswers
      v-if="record && !open"
      :key="`answers-${page.period}`"
      :page="page"
      :owner="canChange"
      @saved="done"
      @changed="reload"
    />
    <VatFiledEntries
      v-if="record && !open"
      :key="`entries-${page.period}`"
      :page="page"
      :owner="canChange"
      @saved="done"
      @changed="reload"
    />
    <VatFiledPlaces
      v-if="!open"
      :key="`places-${page.period}`"
      :page="page"
      :owner="owner && !page.overlaps"
      :ask="ask"
      @asked="emit('asked')"
      @saved="done"
      @changed="reload"
    />
    <VatFiledSlips
      v-if="record && !open"
      :key="page.period"
      :page="page"
      :owner="canChange"
      @saved="done"
      @changed="reload"
    />

    <p v-if="page.before && !open" class="text-sm" data-test="vat-filed-before">
      {{ t('vatFiled.before', { period: name(page.before) }) }}
      <router-link
        :to="{ name: 'vat-return', query: { period: page.before } }"
        class="link"
        data-test="vat-filed-before-link"
        >{{
          t(owner ? 'vatFiled.recordBefore' : 'vatFiled.openBefore', {
            period: name(page.before),
          })
        }}</router-link
      >
    </p>
    <p
      ref="statusEl"
      role="status"
      tabindex="-1"
      :class="saved ? 'text-sm' : 'sr-only'"
      data-test="vat-filed-status"
    >
      {{ saved ? t('vatFiled.saved') : '' }}
    </p>
  </Card>
</template>
