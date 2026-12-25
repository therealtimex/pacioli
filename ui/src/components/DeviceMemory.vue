<script setup lang="ts">
/**
 * Issue 394: above everything on a person's device: what is different from
 * what this device saw the last time. It warns and stops nothing. What isn't
 * answered is said again on the next visit, as nothing new is remembered.
 */
import { computed, ref, watch } from 'vue';
import type { DeviceState } from '../lib/device';
import {
  canAnswer,
  comparable,
  compare,
  keepMemory,
  madeHere,
  placeOf,
  readMemory,
  remembered,
  type Finding,
} from '../lib/deviceMemory';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  state: DeviceState;
  /** How many passkeys were made or let in on this page since it opened. */
  made: number;
  /** Whether the owner can put something right on this page now. */
  canAct: boolean;
}>();
/** To the button on this page that puts it right. */
const emit = defineEmits<{ (e: 'go', to: string): void }>();

const open = ref<Finding[]>([]);
/** Said once, on this visit: they are remembered already. */
const notes = ref<Finding[]>([]);
const seenAt = ref<string | null>(null);
const can = ref(true);
const lost = ref(false);
const notMe = ref(false);
const how = ref(false);

function remember() {
  const { memory } = readMemory();
  can.value = keepMemory(
    remembered(memory, props.state, new Date().toISOString())
  );
}
let counted = 0;
function look() {
  const read = readMemory();
  can.value = read.can;
  lost.value ||= read.lost;
  if (!read.can || !comparable(props.state)) {
    open.value = [];
    return;
  }
  let { memory } = read;
  if (props.made !== counted) {
    counted = props.made;
    memory = madeHere(memory, props.state);
    keepMemory(memory);
  }
  seenAt.value = memory[placeOf(props.state)]?.at ?? null;
  const found = compare(memory, props.state);
  open.value = found.filter((f) => f.level !== 'note');
  for (const f of found)
    if (f.level === 'note') {
      const others = notes.value.filter((n) => n.id !== f.id);
      notes.value = [...others, f];
    }
  if (!open.value.length) {
    notMe.value = false;
    how.value = false;
    remember();
  }
}
watch(() => props.state, look, { immediate: true });

const isOwner = computed(() => props.state.who.approverCredential === 'owner');
const isNew = computed(() => seenAt.value === null);
const level = computed(() =>
  open.value.some((f) => f.level === 'stop') ? 'stop' : 'attention'
);
const answerable = computed(() => canAnswer(open.value, props.state));
/** What puts it right, and the button on this page that does it. */
const stepFor = (f: Finding) =>
  f.id === 'codeBack'
    ? { words: t('device.newCode'), to: '#device-new-code' }
    : f.id === 'revokedBack'
    ? {
        words: t('device.seen.revoke', f.params),
        to: `#revoke-${f.params.passkey}`,
      }
    : null;
/** What the owner puts right first. */
const toDo = computed(() =>
  answerable.value ? [] : open.value.flatMap((f) => stepFor(f) ?? [])
);
const words = (f: Finding) =>
  t(`device.seen.${f.id}`, {
    ...f.params,
    ...(f.params.at ? { at: when(String(f.params.at)) } : {}),
  });
/** The file's own words for it: they explain, and prove nothing. */
const wentOn = computed(() =>
  isNew.value || !props.state.wentOn
    ? null
    : t('device.seen.wentOn', {
        at: when(props.state.wentOn.at),
        name: props.state.wentOn.by,
        reason: props.state.wentOn.reason,
      })
);
function sayNotMe() {
  notMe.value = true;
  void focusAfter('#device-seen-advice');
}
function showHow() {
  how.value = true;
  void focusAfter('#device-seen-how');
}
function wasMe() {
  remember();
  open.value = [];
  notMe.value = false;
}
</script>

<template>
  <Notice v-if="open.length" :level="level" data-test="device-seen">
    <template #title>
      <WholeText
        :text="
          isNew
            ? t('device.seen.titleNew')
            : t('device.seen.title', { at: when(seenAt ?? '') })
        "
      />
    </template>
    <p
      v-if="notMe"
      id="device-seen-advice"
      class="my-2 font-bold"
      tabindex="-1"
      data-test="seen-advice"
    >
      {{ t('device.seen.advice') }}
    </p>
    <ul class="list-disc space-y-1 pl-5">
      <li
        v-for="(f, i) in open"
        :key="i"
        class="break-words"
        :data-finding="f.id"
        data-test="seen-finding"
      >
        <WholeText :text="words(f)" />
        <div v-if="!answerable && canAct && !how && stepFor(f)">
          <Button
            variant="link"
            size="sm"
            class="-ml-3 underline"
            data-test="seen-fix"
            @click="emit('go', stepFor(f)!.to)"
            >{{ stepFor(f)!.words }}</Button
          >
        </div>
      </li>
    </ul>
    <p v-if="wentOn" class="mt-2 break-words" data-test="seen-went-on">
      <WholeText :text="wentOn" />
    </p>
    <p v-if="notMe" class="mt-2" data-test="seen-comes-back">
      {{ t('device.seen.comesBack') }}
    </p>
    <template v-if="!answerable">
      <p class="mt-2 font-bold" data-test="seen-first">
        {{ t('device.seen.putRight') }}
      </p>
      <ol
        v-if="how"
        id="device-seen-how"
        class="mt-2 list-decimal space-y-1 pl-5"
        tabindex="-1"
        data-test="seen-how"
      >
        <li>{{ t('device.seen.howUnsure') }}</li>
        <li v-for="step in toDo" :key="step.to" data-test="seen-step">
          <Button
            v-if="canAct"
            variant="link"
            size="sm"
            class="-ml-3 underline"
            data-test="seen-go"
            @click="emit('go', step.to)"
            >{{ step.words }}</Button
          >
          <template v-else>{{ step.words }}</template>
        </li>
        <li>{{ t('device.seen.howThen') }}</li>
      </ol>
      <p v-if="how && !canAct" class="mt-2" data-test="seen-elsewhere">
        {{ t('device.seen.howElsewhere') }}
      </p>
    </template>
    <template v-if="answerable || !how" #action>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!answerable"
          size="sm"
          variant="outline"
          data-test="seen-show-how"
          @click="showHow"
          >{{ t('device.seen.how') }}</Button
        >
        <Button
          v-else-if="!notMe"
          size="sm"
          data-test="seen-not-me"
          @click="sayNotMe"
          >{{
            t(
              isNew
                ? 'device.seen.unknown'
                : isOwner
                ? 'device.seen.notMe'
                : 'device.seen.notTold'
            )
          }}</Button
        >
        <Button
          v-if="answerable"
          size="sm"
          variant="outline"
          data-test="seen-me"
          @click="wasMe"
          >{{
            t(
              isNew
                ? 'device.seen.known'
                : isOwner
                ? 'device.seen.me'
                : 'device.seen.told'
            )
          }}</Button
        >
      </div>
    </template>
  </Notice>
  <Notice v-if="!can" level="note" data-test="seen-cannot">{{
    t('device.seen.cannot')
  }}</Notice>
  <Notice v-if="lost" level="attention" data-test="seen-lost">{{
    t('device.seen.lost')
  }}</Notice>
  <template v-if="can">
    <Notice
      v-for="f in notes"
      :key="f.id"
      level="note"
      :data-finding="f.id"
      data-test="seen-note"
      >{{ words(f) }}</Notice
    >
  </template>
</template>
