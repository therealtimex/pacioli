<script setup lang="ts">
/**
 * Issue 310: what people answered about a document that is to be approved,
 * under "Not part of what you approve". Plain text: no link in it can be
 * clicked and no picture loads.
 *
 * Every answer stands open, however many there are: the decision says that
 * its page showed them, and a folded one would count as read by nobody.
 */
import { computed } from 'vue';
import type {
  AnswerBeside,
  AnswersBeside,
  DocumentAnswers,
} from '../../../agent-tools/viewTypes';
import AnswerFiles from './AnswerFiles.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import { documentTypeName } from '../lib/docTypes';
import { day } from '../lib/format';
import { t } from '../lib/session';

const props = defineProps<{
  beside: AnswersBeside;
  /** A batch's number of documents; a single one is on the page already. */
  documents?: number | null;
  decided?: boolean;
}>();

const typeName = (schemaName: string) => documentTypeName(t, schemaName);
const channel = (a: AnswerBeside) => t(`asking.channel.${a.channel}`);
/** Who recorded it and what it isn't: once for each person and channel. */
const firstOf = (d: DocumentAnswers, a: AnswerBeside) =>
  d.answers.find(
    (x) =>
      x.person === a.person &&
      x.channel === a.channel &&
      x.fromOther === a.fromOther
  ) === a;
const count = computed(() => ({
  answered: props.beside.documents.filter((d) => d.answers.length).length,
  open: props.beside.documents.filter((d) => d.open.length).length,
  count: props.documents ?? 0,
}));
</script>

<template>
  <Card class="space-y-4 p-4 sm:p-6" data-test="answers-beside">
    <h2 class="text-lg font-semibold">
      {{ t(decided ? 'answers.titleDecided' : 'answers.title') }}
    </h2>
    <p v-if="documents" data-test="answers-count">
      {{ t('answers.batch', count) }}
    </p>
    <section
      v-for="d in beside.documents"
      :key="d.schemaName + d.name"
      class="space-y-3"
      :data-name="d.name"
      data-test="answers-of"
    >
      <h3 v-if="documents" class="font-medium break-words">
        {{ typeName(d.schemaName) }} <span class="id">{{ d.name }}</span>
      </h3>
      <div
        v-for="a in d.answers"
        :key="a.number"
        class="space-y-2"
        :data-number="a.number"
        data-test="answer"
      >
        <Notice
          v-if="a.fromOther"
          level="attention"
          data-test="answer-from-other"
          >{{ t('answers.matchedByOwner', { name: a.person }) }}</Notice
        >
        <p v-if="a.newAddress" class="text-sm" data-test="answer-new-address">
          {{ t('answers.newAddress', { name: a.person }) }}
        </p>
        <p v-if="a.text === null" data-test="answer-only-owner">
          {{
            t(decided ? 'answers.onlyOwnerDecided' : 'answers.onlyOwner', {
              name: a.person,
              day: day(a.day),
            })
          }}
        </p>
        <template v-else>
          <p v-if="firstOf(d, a)" class="text-sm" data-test="answer-recorded">
            {{
              t(a.fromOther ? 'answers.recordedOther' : 'answers.recorded', {
                name: a.person,
                channel: channel(a),
              })
            }}
          </p>
          <div class="space-y-2 rounded-md border border-border p-3">
            <p class="text-sm text-text-muted">
              {{
                a.question.of > 1
                  ? t('answers.questionOf', {
                      n: a.question.nth,
                      count: a.question.of,
                      number: a.question.message,
                    })
                  : t('answers.question', { number: a.question.message })
              }}
            </p>
            <p class="break-words text-sm">{{ a.question.text }}</p>
            <p class="text-sm text-text-muted">
              {{
                t(a.fromOther ? 'answers.fromOther' : 'answers.from', {
                  name: a.person,
                  day: day(a.day),
                })
              }}
            </p>
            <p class="whitespace-pre-wrap break-words" data-test="answer-text">
              {{ a.text || t('answers.filesOnly') }}
            </p>
            <AnswerFiles :files="a.files" />
          </div>
          <Notice
            v-if="a.changedInFile"
            level="attention"
            data-test="answer-changed-in-file"
            >{{ t('answers.changedInFile') }}</Notice
          >
          <Notice
            v-if="a.careful"
            level="attention"
            data-test="answer-careful"
            >{{ t('answers.careful') }}</Notice
          >
        </template>
        <p v-if="a.about" class="text-sm" data-test="answer-about">
          {{
            t('answers.about', {
              document: `${typeName(a.about.schemaName)} ${a.about.name}`,
              day: day(a.about.cancelledOn),
            })
          }}
        </p>
        <p v-if="a.changedOn" class="text-sm" data-test="answer-draft-changed">
          {{ t('answers.draftChanged', { day: day(a.changedOn) }) }}
        </p>
        <p v-if="a.afterPosting" class="text-sm" data-test="answer-late">
          {{
            t(a.matchedLate ? 'answers.matchedLate' : 'answers.late', {
              day: day(a.day),
            })
          }}
        </p>
      </div>
      <p
        v-for="o in d.open"
        :key="o.person + o.askedOn"
        class="text-sm"
        data-test="answer-open"
      >
        {{
          t(o.confirmed ? 'answers.open' : 'answers.openUnconfirmed', {
            name: o.person,
            day: day(o.askedOn),
          })
        }}
      </p>
      <p
        v-for="u in d.unmatched"
        :key="u.number"
        class="text-sm"
        data-test="answer-unmatched"
      >
        {{ t('answers.unmatched', { name: u.person }) }}
      </p>
    </section>
    <p
      v-if="beside.shown.length && !decided"
      class="text-sm"
      data-test="answers-reading"
    >
      {{ t('answers.reading') }}
    </p>
  </Card>
</template>
