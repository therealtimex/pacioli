<script setup lang="ts">
/**
 * Issue 237: the open control findings naming a document under review (a
 * possible duplicate bill or payment), read live. Information only: the
 * approve button stays, and none of it is signed. Each other document is a
 * link, to compare (Product/UX 237 S3-1). In a batch, the last line says
 * what Reject does there: the whole batch goes back (S3-3).
 *
 * With no finding but `unavailable` set, the checks could not run: one quiet
 * line says so, so no warning never means the check didn't run (the lead,
 * 237 r1 S4-2). No code on the page (the agent has it; Product/UX r2 Q3);
 * with `statement`, a link to the supplier's statement to check by hand
 * (S4-3).
 *
 * Issue 237 round 3 (Product/UX 237 r3 Q1, S3-3): the other kinds, each a
 * note of its own at the note level (amber stays the duplicates'), their
 * title in bold and, for a manual entry, its markers in words; a dismissed
 * finding as a quiet line in the note's place (who, when, why); and, with
 * `findingsLink`, "See all findings for {month}" (only where the sign-in
 * may open the page).
 *
 * Product/UX 237 r3b S2-1: the page lists manual entries, new pairs and
 * price rises once posted, so on a draft (`draft` set) the note says its
 * own figures (a new pair's accounts, a price rise's prices) and its link
 * is the month's page, not a line on it.
 */
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import {
  categoryKey,
  controlFindingParts,
  draftFigureWords,
  findingAnchor,
  orderedMarkers,
  statementAround,
} from '../lib/controlFindings';
import { amt, num, when } from '../lib/format';
import { session, t } from '../lib/session';
import type { ControlFinding, DismissedControlFinding } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = withDefaults(
  defineProps<{
    findings?: ControlFinding[];
    inBatch?: boolean;
    unavailable?: string;
    /** The party and date for the statement link; absent: no link. */
    statement?: { party: string; date: string } | null;
    /** Round 3: the findings that aren't duplicates (lib otherFindings). */
    others?: ControlFinding[];
    /** Round 3: the dismissed findings naming the document. */
    dismissed?: DismissedControlFinding[];
    /** Round 3: the findings page for the document's month; null: none. */
    findingsLink?: { to: RouteLocationRaw; month: string } | null;
  }>(),
  {
    findings: () => [],
    inBatch: false,
    unavailable: undefined,
    statement: null,
    others: () => [],
    dismissed: () => [],
    findingsLink: null,
  }
);

/** A note's sentence: the markers in words, then what can be done. */
function otherText(f: ControlFinding): string {
  const markers = orderedMarkers(f.markers).map((m) =>
    t(`controlFindings.marker.${m}`)
  );
  // The markers start a sentence after the bold title's full stop.
  const list = markers.join('; ');
  const first = list.charAt(0).toLocaleUpperCase(session.lang);
  return [
    list ? `${first}${list.slice(1)}.` : '',
    draftFigureWords(f, t, (a, c) => (a ? amt(a, c) : ''), num),
    t(`controlFindings.noteBody.${f.rule}`),
  ]
    .filter(Boolean)
    .join(' ');
}
/**
 * The link to one finding on the page (the month's page, at it); for a
 * draft's finding, which the page doesn't list yet, the month's page.
 */
function linkTo(
  fingerprint: string,
  draft?: ControlFinding['draft']
): RouteLocationRaw | null {
  const l = props.findingsLink;
  if (!l) return null;
  if (draft) return l.to;
  return typeof l.to === 'object' && l.to
    ? { ...l.to, hash: `#${findingAnchor(fingerprint)}` }
    : l.to;
}
</script>

<template>
  <div
    v-if="findings.length || others.length || dismissed.length"
    class="space-y-2"
    data-test="control-findings-all"
  >
    <div v-if="findings.length" data-test="control-findings">
      <Notice level="attention" :title="t('controlFindings.title')">
        <p
          v-for="f in findings"
          :key="f.fingerprint"
          class="break-words"
          data-test="control-finding"
        >
          <template v-for="(p, i) in controlFindingParts(f, t)" :key="i"
            ><template v-if="'text' in p">{{ p.text }}</template
            ><template v-else
              ><RouterLink
                class="link id wrap-anywhere"
                :to="{
                  name: 'document',
                  params: { schemaName: p.schemaName, name: p.doc },
                }"
                data-test="control-finding-doc"
                >{{ p.doc + p.glued }}</RouterLink
              ></template
            ></template
          >
        </p>
        <p class="mt-1 text-sm" data-test="control-findings-after">
          {{
            t(inBatch ? 'controlFindings.afterBatch' : 'controlFindings.after')
          }}
        </p>
        <template v-if="findingsLink" #action
          ><RouterLink
            class="link"
            :to="findingsLink.to"
            data-test="control-findings-see-all"
            >{{
              t('controlFindings.seeAll', { month: findingsLink.month })
            }}</RouterLink
          ></template
        >
      </Notice>
    </div>
    <Notice
      v-for="f in others"
      :key="f.fingerprint"
      level="note"
      :data-rule="f.rule"
      data-test="control-finding-other"
      ><strong>{{ t(`controlFindings.noteTitle.${f.rule}`) }}.</strong>
      {{ otherText(f) }}
      <template v-if="linkTo(f.fingerprint, f.draft)" #action
        ><RouterLink
          class="link"
          :to="linkTo(f.fingerprint, f.draft)!"
          :data-draft="f.draft ? 'yes' : undefined"
          data-test="control-findings-see-all"
          >{{
            t(f.draft ? 'controlFindings.seeMonth' : 'controlFindings.seeAll', {
              month: findingsLink!.month,
            })
          }}</RouterLink
        ></template
      ></Notice
    >
    <p
      v-for="d in dismissed"
      :key="d.fingerprint"
      class="text-sm text-text-muted break-words"
      data-test="control-finding-dismissed"
    >
      {{
        t('controlFindings.dismissedLine', {
          by: d.dismissal.by,
          when: when(d.dismissal.at),
          category: d.dismissal.category
            ? t(categoryKey(d.dismissal.category))
            : '',
          note: d.dismissal.note,
        })
      }}
      <RouterLink
        v-if="linkTo(d.fingerprint)"
        class="link"
        :to="linkTo(d.fingerprint)!"
        data-test="control-finding-dismissed-link"
        >{{ t(`controlFindings.kind.${d.rule}`) }}</RouterLink
      >
    </p>
  </div>
  <div v-else-if="unavailable" data-test="control-findings-unavailable">
    <Notice level="note"
      >{{ t('controlFindings.unavailable') }}
      <RouterLink
        v-if="statement"
        class="link"
        :to="statementAround(statement.party, statement.date)"
        data-test="control-findings-statement"
        >{{
          t('controlFindings.checkByHand', { party: statement.party })
        }}</RouterLink
      ></Notice
    >
  </div>
</template>
