<script setup lang="ts">
import { computed } from 'vue'
import { PopCard } from '@/components'
import ChainBadge from '@/components/ChainBadge.vue'
import MRC721Image from '@/components/MRC721Image.vue'
import { Chain } from '@metalet/utxo-wallet-service'
import { normalizeMrc721Chain, resolveMrc721ItemCoverCandidates } from '@/lib/mrc721'

const props = withDefaults(
  defineProps<{
    pop: string
    value: number
    popLv: number
    cover?: string
    content?: string
    contentString?: string
    contentSummary: string
    chain?: Chain | string
    showChainBadge?: boolean
  }>(),
  {
    chain: Chain.BTC,
    showChainBadge: true,
  }
)

const normalizedChain = computed(() => normalizeMrc721Chain(props.chain, Chain.BTC))

const imageCandidates = computed(() =>
  resolveMrc721ItemCoverCandidates({
    cover: props.cover,
    content: props.content,
    contentString: props.contentString,
    chain: normalizedChain.value,
  })
)
</script>

<template>
  <div
    class="relative w-full aspect-square bg-white rounded-lg overflow-hidden border border-[#f0f0f0]"
  >
    <PopCard :level="popLv" class="absolute left-0 top-0 z-10" v-show="!!popLv" />
    <ChainBadge
      v-if="showChainBadge"
      :chain="normalizedChain"
      variant="corner"
      size="xs"
      class="absolute right-1 top-1 z-10"
    />
    <div class="w-full h-full flex items-center justify-center bg-[#FAFAFA]">
      <MRC721Image
        :candidates="imageCandidates"
        :chain="normalizedChain"
        :alt="contentSummary"
        img-class="w-full h-full object-cover"
      >
        <template #fallback>
          <div class="line-clamp-6 text-xs break-all px-1.5 text-gray-500 text-center">
            {{ contentSummary || pop || '--' }}
          </div>
        </template>
      </MRC721Image>
    </div>
    <span
      :title="`${value} sat`"
      class="absolute rounded right-0 bottom-1 py-3px px-1.5 bg-[#E2F4FF]/85 text-[#1472FF] text-xs scale-75"
    >
      {{ value }} sat
    </span>
  </div>
</template>
