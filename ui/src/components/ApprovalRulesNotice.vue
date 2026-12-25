<script setup lang="ts">
/**
 * Issue 359: on the owner's Home: what about the approval rules waits for
 * them, whatever the agent says: rules that can't be trusted, or haven't been
 * confirmed on this computer; people they name who can't approve; what an
 * older Pacioli approved without them. Nothing for anybody else, nor in a
 * company without rules. A read that fails says nothing here: the page says it.
 */
import { computed, onMounted } from 'vue';
import { isOwnerSignIn, t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const load = useLoad(async () =>
  isOwnerSignIn() ? (await api.approvalRules(token())).rules : null
);
onMounted(load.load);
const lines = computed(() => {
  const v = load.data.value;
  if (!v) return [];
  const inForce = v.inForce;
  const named = new Set(inForce?.rules.flatMap((r) => r.approvers) ?? []);
  const cannot = (inForce?.people ?? []).filter(
    (p) => named.has(p.id) && p.signIn !== 'same'
  );
  const { decisions, more } = v.withoutRules;
  const without = decisions.length + more;
  return [
    ...(v.toConfirm
      ? [
          v.toConfirm.why === 'before_passkeys'
            ? t('rules.home.olderFile')
            : v.toConfirm.way === 'newestFile'
            ? t('rules.home.newestFile')
            : t('rules.home.unverified'),
        ]
      : []),
    ...(inForce && !inForce.confirmedHere
      ? [`${t('rules.home.here')}. ${t('rules.home.hereHelp')}`]
      : []),
    ...(cannot.length
      ? [
          t('rules.home.signIns', {
            names: cannot.map((p) => p.name).join(', '),
          }),
        ]
      : []),
    ...(without ? [tn('rules.home.without', without)] : []),
  ];
});
</script>

<template>
  <Notice v-if="lines.length" level="attention" data-test="home-rules">
    <p v-for="l in lines" :key="l">{{ l }}</p>
    <template #action>
      <Button size="sm" :to="{ name: 'approval-rules' }">{{
        t('rules.home.open')
      }}</Button>
    </template>
  </Notice>
</template>
