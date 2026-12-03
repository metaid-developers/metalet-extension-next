<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
import MvcTxDetail from './components/MvcTxDetail.vue'
const action = actions.SignTransactions

const props = defineProps<{
  params: {
    transactions?: {
      txComposer?: string
      txHex?: string
      scriptHex?: string
      scryptHex?: string
      inputIndex?: number
      satoshis?: number
      sigtype?: number
      message?: string
    }[]
  }
}>()
</script>

<template>
  <h3 class="text-base">{{ action.title }}</h3>

  <ul class="mt-6 space-y-4">
    <li v-for="access in action.description" :key="access" class="flex items-start gap-x-2">
      <CheckBadgeIcon class="h-6 w-6 text-blue-primary shrink-0" />
      <div class="text-sm text-gray-700">{{ access }}</div>
    </li>
  </ul>

  <!-- transactions count -->
  <div class="mt-6">
    <div class="label">Transactions Count</div>
    <div class="value text-sm">{{ params?.transactions?.length ?? 0 }}</div>
  </div>

  <div class="mt-4 space-y-4">
    <div v-for="(tx, index) in params?.transactions || []" :key="index" class="rounded bg-white p-2">
      <div class="label mb-1">#{{ index + 1 }}<span v-if="tx.message"> — {{ tx.message }}</span></div>
      <MvcTxDetail
        :tx-composer="tx.txComposer"
        :tx-hex="tx.txHex"
        :input-index="tx.inputIndex"
        :satoshis="tx.satoshis"
        :script-hex="tx.scriptHex || tx.scryptHex"
        :sigtype="tx.sigtype"
      />
    </div>
  </div>
</template>
