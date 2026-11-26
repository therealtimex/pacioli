<script setup lang="ts">
import { isBatchId } from '../lib/api';
import ApprovalDetail from './ApprovalDetail.vue';
import BatchDetail from './BatchDetail.vue';

defineProps<{ id: string }>();
</script>

<template>
  <BatchDetail v-if="isBatchId(id)" :id="id" :key="`b-${id}`" />
  <ApprovalDetail v-else :id="id" :key="`a-${id}`" />
</template>
