<script setup lang="ts">
import { computed, ref } from 'vue'
import MRC721 from './MRC721.vue'
import { LoadingText } from '@/components'
import ChainBadge from '@/components/ChainBadge.vue'
import MRC721Image from '@/components/MRC721Image.vue'
import LoadingIcon from '@/components/LoadingIcon.vue'
import { Chain } from '@metalet/utxo-wallet-service'
import { ChevronRight } from 'lucide-vue-next'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import { useMRC721CollectionItemsInfiniteQuery } from '@/queries/mrc721'
import { normalizeMrc721Chain, type MRC721Chain, type MRC721Collection } from '@/lib/mrc721'
import { RouterLink } from 'vue-router'

const props = defineProps<{
  collection: MRC721Collection
}>()

const emit = defineEmits<{
  (e: 'select-item', payload: { itemPinId: string; chain: MRC721Chain }): void
}>()

const size = ref(3)

const collectionChain = computed<MRC721Chain>(() => normalizeMrc721Chain(props.collection.chain, Chain.BTC))
const { getAddress } = useChainWalletsStore()
const btcAddress = getAddress(Chain.BTC)
const mvcAddress = getAddress(Chain.MVC)
const address = computed(() => (collectionChain.value === Chain.MVC ? mvcAddress.value : btcAddress.value))

const { data, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useMRC721CollectionItemsInfiniteQuery(
  address,
  computed(() => props.collection.pinId),
  size,
  {
    chain: collectionChain,
    enabled: computed(() => !!address.value && !!props.collection.pinId),
  }
)

const items = computed(() => (data.value ? data.value.pages.flatMap((page) => page.list) : []))
const total = computed(() => data.value?.pages[0]?.total ?? props.collection.ownNum ?? 0)
const displayTitle = computed(() => props.collection.name || props.collection.collectionName || '--')
</script>

<template>
  <div class="space-y-4 py-2">
    <RouterLink
      :to="{
        name: 'mrc721Collection',
        params: { pinId: collection.pinId },
        query: { chain: collectionChain },
      }"
      class="flex items-center justify-between cursor-pointer gap-2"
    >
      <div class="flex items-center gap-3 min-w-0">
        <div class="size-10 rounded-md overflow-hidden bg-[#F5F7F9] shrink-0 flex items-center justify-center">
          <MRC721Image :src="collection.cover" :chain="collectionChain" :alt="displayTitle" img-class="size-10 object-cover">
            <template #fallback>
              <span class="text-sm font-semibold text-gray-500">
                {{ (displayTitle[0] || 'N').toLocaleUpperCase() }}
              </span>
            </template>
          </MRC721Image>
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <h3 class="text-base font-medium truncate" :title="displayTitle">{{ displayTitle }}</h3>
            <ChainBadge :chain="collectionChain" size="xs" />
          </div>
          <div class="text-sm text-gray-500">{{ total }}</div>
        </div>
      </div>
      <ChevronRight class="w-5 h-5 shrink-0 text-gray-400" />
    </RouterLink>
    <LoadingText v-if="isLoading" :text="$t('Common.DataLoading')" />
    <template v-else-if="items.length">
      <div class="grid grid-cols-3 gap-3">
        <div
          v-for="item in items"
          :key="`${collectionChain}:${item.itemPinId}`"
          @click="emit('select-item', { itemPinId: item.itemPinId, chain: collectionChain })"
          class="flex flex-col items-center justify-center cursor-pointer"
        >
          <MRC721
            :chain="collectionChain"
            :popLv="item.popLv"
            :cover="item.cover"
            :pop="item.outpoint"
            :value="item.outValue"
            :content="item.content"
            :contentString="item.contentString"
            :contentSummary="item.desc || item.name"
          />

          <div class="mt-2 text-center w-full">
            <div class="text-sm font-medium truncate" :title="item?.name || '--'">{{ item?.name || '--' }}</div>
            <div class="text-xs text-gray-500">
              <span v-if="item.itemPinNumber !== -1"># {{ item.itemPinNumber }}</span>
              <span v-else>{{ $t('Common.Unconfirmed') }}</span>
            </div>
          </div>
        </div>
      </div>
      <div
        v-if="hasNextPage"
        :disabled="isFetchingNextPage"
        @click="() => fetchNextPage()"
        :class="[
          'text-gray-primary flex items-center gap-2 justify-center mt-4',
          !isFetchingNextPage ? 'cursor-pointer hover:text-blue-500 hover:underline' : 'cursor-not-allowed',
        ]"
      >
        <span class="text-sm">{{ $t('Common.LoadMore') }} NFTs</span>
        <LoadingIcon v-if="isFetchingNextPage" class="!text-gray-primary" />
      </div>
    </template>
  </div>
</template>
