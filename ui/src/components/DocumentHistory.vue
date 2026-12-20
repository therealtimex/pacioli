<script setup lang="ts">
/**
 * #69 D1 (ui r124): a document's history, oldest first, from the view's
 * `history` (lib/settlements historyOf): drafted, each approval asked (its
 * status when the later lines don't tell it, so one never used says "Not
 * used", with why), decided (who, Human or Delegate), posted, cancelled or
 * confirmed.
 */
import {
  historyEventKey,
  historyShowsStatus,
  withoutStatusLead,
  type HistoryRow,
} from '../lib/settlements';
import { unusedWords } from '../lib/view';
import { t } from '../lib/session';
import { when } from '../lib/format';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import DeciderLabel from './DeciderLabel.vue';
import StatusBadge from './StatusBadge.vue';

const props = defineProps<{
  rows: HistoryRow[];
  schemaName: string;
  name: string;
  /** The document as the note names it: its type in words and its name. */
  label: string;
  /** Its status now (a cancelled one's unused note says so). */
  documentStatus: string;
  /**
   * Who did it, as shown (Product/UX r173 S4 2): the page passes
   * `requesterText` (a cashier's name). Without it only the raw `till:` is
   * dropped, so this component reads no server (the gallery's check).
   */
  nameOf?: (who: string) => string;
}>();
/**
 * Sweep 12-19 item 28 (Product/UX 231 p2 S3-2): a person who drafted or
 * asked from the screens is recorded `human:<name>`; the row says the name
 * only, as related.ts drafterOf reads it. The event's own words are kept.
 */
const byText = (who: string) => {
  const plain = who.replace(/^human:/, '').trim();
  return props.nameOf ? props.nameOf(plain) : plain.replace(/^till:/, '');
};

const eventWords = (r: HistoryRow) => {
  const k = historyEventKey(r.event, r.again === true);
  return k ? t(k) : r.event;
};
/** An unused approval's why, in words (as its own page says it). */
const unusedNote = (r: HistoryRow) => {
  const w = r.unused
    ? unusedWords({
        schemaName: props.schemaName,
        name: props.name,
        unused: r.unused,
        documentStatus: props.documentStatus,
      } as Parameters<typeof unusedWords>[0])
    : null;
  // Lead r129 (S3.1): the badge beside it says "Not used": not again here.
  return w
    ? withoutStatusLead(
        t(w.key, { document: props.label, by: w.by ?? '' }),
        t('status.unused')
      )
    : '';
};
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-2" data-test="doc-history">
    <h2 class="font-semibold text-lg">{{ t('history.title') }}</h2>
    <ol class="divide-y divide-border-subtle">
      <li
        v-for="(r, i) in rows"
        :key="i"
        class="py-2 flex flex-wrap items-center gap-x-2 gap-y-1"
        data-test="doc-history-row"
        :data-event="r.event"
      >
        <span class="text-sm text-text-muted whitespace-nowrap num">{{
          when(r.at)
        }}</span>
        <span class="font-medium">{{ eventWords(r) }}</span>
        <router-link
          v-if="r.ref"
          :to="{ name: 'detail', params: { id: r.ref } }"
          class="link id"
          data-test="doc-history-ref"
          >{{ r.ref }}</router-link
        >
        <template v-if="r.event === 'requested'">
          <Badge v-if="r.action === 'cancel'" variant="danger">{{
            t('action.cancel')
          }}</Badge>
          <Badge v-else-if="r.action === 'confirm'" variant="info">{{
            t('action.confirm')
          }}</Badge>
          {{ ' ' }}
          <span
            v-if="r.refKind === 'batch' && r.position !== null"
            class="text-sm text-text-muted"
            >{{
              t('docPage.inBatch', {
                position: r.position,
                count: r.itemCount ?? '?',
              })
            }}</span
          >
          <StatusBadge
            v-if="historyShowsStatus(r.effectiveStatus)"
            :status="r.effectiveStatus!"
            :asked-again-as="r.askedAgainAs ?? null"
            data-test="doc-history-status"
          />
        </template>
        <DeciderLabel v-if="r.decision" :decision="r.decision" />
        <span
          v-else-if="r.by && r.event !== 'drafted'"
          class="text-sm text-text-muted wrap-anywhere"
          >{{ t('history.by', { by: byText(r.by) }) }}</span
        >
        <span
          v-if="r.event === 'drafted'"
          class="text-sm text-text-muted wrap-anywhere"
          >{{
            r.by
              ? t('history.by', { by: byText(r.by) })
              : t('history.byUnknown')
          }}</span
        >
        <p
          v-if="r.unused"
          class="basis-full text-sm text-text-muted"
          data-test="doc-history-unused"
        >
          {{ unusedNote(r) }}
        </p>
      </li>
    </ol>
  </Card>
</template>
