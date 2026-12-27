<script setup lang="ts">
/**
 * Issue 354: why a request no longer covers its document, when the server can
 * prove it (agent-tools/staleCause.ts): Pacioli was updated since, or an
 * account's exchange rate moved. Without this both read as an edit. A batch
 * lists its documents.
 */
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { day } from '../lib/format';
import {
  exemptionWords,
  staleCauseKey,
  type StaleCause,
  type StaleDates,
  type StaleExemption,
} from '../lib/view';

/** After the title it is a sentence of its own; in a list it follows a name. */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (
  cause: StaleCause,
  dates?: StaleDates,
  exemption?: StaleExemption
) => {
  const of = exemption
    ? {
        signed: exemptionWords(exemption.signed, t, true),
        now: exemptionWords(exemption.now, t, true),
      }
    : {
        signed: dates?.signed ? day(dates.signed) : '',
        now: dates?.now ? day(dates.now) : '',
      };
  const isNumber =
    cause === 'ASKED_BEFORE_NUMBERS' || cause === 'NUMBERS_NOT_COVERED';
  const why = t(staleCauseKey(cause), of);
  // Issue 258: the number and the date were both new.
  return isNumber && dates ? `${why} ${t('staleCause.andDate', of)}` : why;
};

defineProps<{
  cause?: StaleCause;
  dates?: StaleDates;
  /** Issue 407: whether the sale counts as tax-exempt. */
  exemption?: StaleExemption;
  /** A batch: its documents, at most 20 named. */
  items?: {
    schemaName: string;
    name: string;
    cause: StaleCause;
    dates?: StaleDates;
    exemption?: StaleExemption;
  }[];
  /** Issue 407: the batch is approved, and its agent can go on with it. */
  approved?: boolean;
}>();
</script>

<template>
  <div data-test="stale-cause">
    <template v-if="cause">
      <p class="font-semibold">{{ t('staleCause.title') }}</p>
      <p :data-cause="cause">
        {{ sentence(words(cause, dates, exemption)) }}
        {{
          t(
            dates
              ? 'staleCause.askAgainDate'
              : exemption
              ? 'staleCause.askAgainExemption'
              : 'staleCause.askAgain'
          )
        }}
      </p>
    </template>
    <template v-else-if="items?.length">
      <p class="font-semibold">
        {{ t('staleCause.titleBatch', { count: items.length }) }}
      </p>
      <ul class="list-disc pl-5">
        <li
          v-for="i in items.slice(0, 20)"
          :key="`${i.schemaName} ${i.name}`"
          class="break-words"
          :data-document="i.name"
          :data-cause="i.cause"
        >
          {{ documentTypeName(t, i.schemaName) }} {{ i.name }}:
          {{ words(i.cause, i.dates, i.exemption) }}
        </li>
      </ul>
      <p>
        {{
          t(
            items.some((i) => i.dates)
              ? approved
                ? 'staleCause.askAloneBatchDate'
                : 'staleCause.askAgainBatchDate'
              : items.some((i) => i.exemption)
              ? approved
                ? 'staleCause.askAloneBatchExemption'
                : 'staleCause.askAgainBatchExemption'
              : approved
              ? 'staleCause.askAloneBatch'
              : 'staleCause.askAgainBatch'
          )
        }}
      </p>
    </template>
  </div>
</template>
