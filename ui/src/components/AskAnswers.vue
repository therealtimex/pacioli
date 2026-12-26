<script setup lang="ts">
/**
 * Issue 310: what people answered, on the owner's page. Those that wait for
 * the owner first: nobody has said where they belong, or they came after the
 * document was posted. The words are as the agent recorded them; the owner
 * says where one belongs, puts it aside, keeps it for themselves, or removes
 * its text and files for good.
 */
import { computed, ref } from 'vue';
import type {
  AnswerAct,
  AskAnswerView,
  AskMessageView,
} from '../../../agent-tools/asking/viewTypes';
import AnswerFiles from './AnswerFiles.vue';
import Button from './ui/Button.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import { documentTypeName } from '../lib/docTypes';
import { day, when } from '../lib/format';
import { t } from '../lib/session';

const props = defineProps<{
  answers: AskAnswerView[];
  messages: AskMessageView[];
  /** The number of the one an act is under way for. */
  busy: number | null;
  /** What waits for the owner, or everything else. */
  waiting: boolean;
}>();
const emit = defineEmits<{
  (e: 'act', answer: AskAnswerView, act: AnswerAct, message?: number): void;
  (e: 'remove', answer: AskAnswerView): void;
}>();

const waits = (a: AskAnswerView) =>
  a.state === 'unmatched' || (a.afterPosting && !a.read);
const shown = computed(() =>
  props.answers.filter((a) => waits(a) === props.waiting)
);
const documentsOf = (a: AskAnswerView) =>
  a.documents
    .map((d) => `${documentTypeName(t, d.schemaName)} ${d.name}`)
    .join(', ');
const messageWords = (m: AskMessageView) =>
  t('asking.answers.message', {
    number: m.number,
    person: m.person,
    day: when(m.givenOutAt),
  });

/** By answer: the message chosen, at first the one the agent named. */
const chosen = ref<Record<number, string>>({});
const choice = (a: AskAnswerView) =>
  chosen.value[a.number] ??
  (props.messages.some((m) => m.number === a.message) ? `${a.message}` : '');
const choose = (a: AskAnswerView, v: string) =>
  (chosen.value = { ...chosen.value, [a.number]: v });
/** Asked once more before its text goes for good. */
const removing = ref<number | null>(null);
</script>

<template>
  <SettingsGroup
    v-if="shown.length"
    :id-base="waiting ? 'asking-answers-waiting' : 'asking-answers'"
    :title="t(waiting ? 'asking.answers.waiting' : 'asking.answers')"
  >
    <ul class="divide-y divide-border">
      <li
        v-for="a in shown"
        :key="a.number"
        class="space-y-2 p-4"
        :data-number="a.number"
        :data-state="a.state"
        data-test="asking-answer"
      >
        <p class="font-medium break-words">
          {{ a.person ?? t('asking.answers.nobody') }}
          <span class="text-sm font-normal text-text-muted"
            >{{ t(`asking.channel.${a.channel}`) }}
            <span class="id">{{
              a.state === 'unmatched' ? a.from : `·· ${a.from}`
            }}</span>
            · {{ day(a.day) }}</span
          >
        </p>
        <p v-if="a.state === 'tied'" class="text-sm break-words">
          {{ t('asking.answers.belongs', { number: a.message ?? '' })
          }}<template v-if="a.documents.length">
            · {{ documentsOf(a) }}</template
          >
        </p>
        <p v-else-if="a.why" class="text-sm" data-test="asking-answer-why">
          {{ t(`asking.answers.why.${a.why}`) }}
        </p>
        <p v-if="a.removed" class="text-sm" data-test="asking-answer-removed">
          {{ t('asking.answers.removed') }}
        </p>
        <template v-else>
          <p
            class="
              whitespace-pre-wrap
              break-words
              border border-border
              rounded-md
              p-3
              text-sm
            "
            data-test="asking-answer-text"
          >
            {{ a.text || t('answers.filesOnly') }}
          </p>
          <AnswerFiles :files="a.files" />
          <Notice
            v-if="a.careful"
            level="attention"
            data-test="asking-answer-careful"
            >{{ t('answers.careful') }}</Notice
          >
        </template>
        <Notice v-if="a.changedInFile" level="attention">{{
          t('answers.changedInFile')
        }}</Notice>
        <template v-else>
          <p v-if="a.afterPosting" class="text-sm">
            {{
              a.matchedLate
                ? t('answers.matchedLate', { day: day(a.day) })
                : t('asking.answers.late')
            }}
            {{ t('asking.answers.lateWhat') }}
          </p>
          <p v-if="a.onlyOwner" class="text-sm">
            {{ t('asking.answers.onlyMeNow') }}
          </p>

          <div
            v-if="a.state !== 'tied' && !a.removed && messages.length"
            class="flex flex-wrap items-end gap-2"
          >
            <div class="min-w-0 space-y-1">
              <Label :for="`answer-to-${a.number}`">{{
                t('asking.answers.to')
              }}</Label>
              <Select
                :id="`answer-to-${a.number}`"
                :model-value="choice(a)"
                data-test="asking-answer-to"
                @update:model-value="choose(a, $event)"
              >
                <option value="">{{ t('asking.answers.choose') }}</option>
                <option
                  v-for="m in messages"
                  :key="m.number"
                  :value="String(m.number)"
                >
                  {{ messageWords(m) }}
                </option>
              </Select>
            </div>
            <Button
              size="sm"
              variant="outline"
              :disabled="busy === a.number || !choice(a)"
              data-test="asking-answer-tie"
              @click="emit('act', a, 'tie', Number(choice(a)))"
              >{{ t('asking.answers.tie') }}</Button
            >
          </div>
          <div class="flex flex-wrap gap-2">
            <Button
              v-if="a.state === 'unmatched'"
              size="sm"
              variant="outline"
              :disabled="busy === a.number"
              data-test="asking-answer-aside"
              @click="emit('act', a, 'putAside')"
              >{{ t('asking.answers.putAside') }}</Button
            >
            <template v-if="a.state === 'tied'">
              <Button
                v-if="a.afterPosting && !a.read"
                size="sm"
                :disabled="busy === a.number"
                data-test="asking-answer-read"
                @click="emit('act', a, 'read')"
                >{{ t('asking.answers.read') }}</Button
              >
              <Button
                size="sm"
                variant="outline"
                :disabled="busy === a.number"
                data-test="asking-answer-only-me"
                @click="emit('act', a, a.onlyOwner ? 'everyone' : 'onlyMe')"
                >{{
                  t(
                    a.onlyOwner
                      ? 'asking.answers.everyone'
                      : 'asking.answers.onlyMe'
                  )
                }}</Button
              >
            </template>
            <Button
              v-if="
                a.state === 'putAside' && !a.removed && removing !== a.number
              "
              size="sm"
              variant="outline"
              data-test="asking-answer-remove"
              @click="removing = a.number"
              >{{ t('asking.answers.remove') }}</Button
            >
          </div>
          <div
            v-if="removing === a.number && !a.removed"
            class="space-y-2"
            data-test="asking-answer-removing"
          >
            <p class="text-sm">{{ t('asking.answers.removeWhat') }}</p>
            <div class="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="destructive"
                :disabled="busy === a.number"
                data-test="asking-answer-remove-yes"
                @click="emit('remove', a)"
                >{{ t('asking.answers.removeYes') }}</Button
              >
              <Button
                size="sm"
                variant="outline"
                data-test="asking-answer-remove-no"
                @click="removing = null"
                >{{ t('asking.answers.removeNo') }}</Button
              >
            </div>
          </div>
        </template>
      </li>
    </ul>
  </SettingsGroup>
</template>
