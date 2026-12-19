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
 */
import { RouterLink } from 'vue-router';
import { controlFindingParts, statementAround } from '../lib/controlFindings';
import { t } from '../lib/session';
import type { ControlFinding } from '../lib/view';
import Notice from './ui/Notice.vue';

withDefaults(
  defineProps<{
    findings?: ControlFinding[];
    inBatch?: boolean;
    unavailable?: string;
    /** The party and date for the statement link; absent: no link. */
    statement?: { party: string; date: string } | null;
  }>(),
  {
    findings: () => [],
    inBatch: false,
    unavailable: undefined,
    statement: null,
  }
);
</script>

<template>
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
    </Notice>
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
