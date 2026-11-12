<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
import MvcTxDetail from './components/MvcTxDetail.vue'
const action = actions.UnlockP2PKHInput

const props = defineProps<{
  params: {
    transaction: { txComposer: string; toSignInputs: number[] }[]
  }
}>()
</script>

<template>
  <h3 class="text-base">{{ action.title }}</h3>

  <ul class="mt-6 space-y-4">
    <li v-for="access in action.description" :key="access" class="flex items-start gap-x-2">
      <CheckBadgeIcon class="h-6 w-6 text-blue-primary" />
      <div class="text-sm text-gray-700">{{ access }}</div>
    </li>
  </ul>

  <div class="mt-4 space-y-4">
    <div v-for="(tx, index) in params?.transaction || []" :key="index" class="rounded bg-white p-2">
      <div class="label mb-1">Transaction #{{ index + 1 }}</div>
      <div class="value mb-2">Inputs to sign: {{ (tx.toSignInputs || []).join(', ') || '-' }}</div>
      <MvcTxDetail :tx-composer="tx.txComposer" />
    </div>
  </div>
</template>
