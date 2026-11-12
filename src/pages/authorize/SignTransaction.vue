<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
import MvcTxDetail from './components/MvcTxDetail.vue'
const action = actions.SignTransaction

const props = defineProps<{
  params: {
    transaction: { txComposer: string; message?: string }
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

  <div class="mt-6 space-y-2">
    <div v-if="params?.transaction?.message" class="break-all text-sm text-gray-700">
      Message: {{ params.transaction.message }}
    </div>
    <div class="label">Transaction Detail</div>
    <MvcTxDetail v-if="params?.transaction?.txComposer" :tx-composer="params.transaction.txComposer" />
  </div>
</template>
