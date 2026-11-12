<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
const action = actions.TransferNFT

const props = defineProps<{
  params: {
    codehash: string
    genesis: string
    tokenIndex: string
    recipient: string
  }
}>()
</script>

<template>
  <h3 class="text-base">{{ action.title }}</h3>

  <ul class="mt-6 space-y-4">
    <li class="flex items-start gap-x-2">
      <CheckBadgeIcon class="h-6 w-6 text-blue-primary shrink-0" />
      <div class="text-sm text-gray-700">Transfer an NFT from my wallet to another address</div>
    </li>
  </ul>

  <div class="mt-6 space-y-2">
    <div class="label">Recipient Address</div>
    <div class="value break-all">{{ params?.recipient }}</div>

    <div class="label mt-4">NFT Genesis</div>
    <div class="value break-all">{{ params?.genesis }}</div>

    <div class="label mt-4">Codehash</div>
    <div class="value break-all">{{ params?.codehash }}</div>

    <div class="label mt-4">Token Index</div>
    <div class="value break-all">{{ params?.tokenIndex }}</div>
  </div>
</template>
