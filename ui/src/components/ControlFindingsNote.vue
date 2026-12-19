<script setup lang="ts">
/**
 * Issue 237: the open control findings naming a document under review (a
 * possible duplicate bill or payment), read live. Information only: the
 * approve button stays, and none of it is signed. Each other document is a
 * link, to compare (Product/UX 237 S3-1). In a batch, the last line says
 * what Reject does there: the whole batch goes back (S3-3).
 */
import { RouterLink } from 'vue-router';
import { controlFindingParts } from '../lib/controlFindings';
import { t } from '../lib/session';
import type { ControlFinding } from '../lib/view';
import Notice from './ui/Notice.vue';

defineProps<{ findings: ControlFinding[]; inBatch?: boolean }>();
</script>

<template>
  <div data-test="control-findings">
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
</template>
