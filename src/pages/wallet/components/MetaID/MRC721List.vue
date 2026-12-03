<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import NO_NFT_DATA from './NoNFTData.vue'
import { LoadingText } from '@/components'
import { Chain } from '@metalet/utxo-wallet-service'
import LoadingIcon from '@/components/LoadingIcon.vue'
import { Service, getServiceNetwork } from '@/lib/network'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import CollectionItems from './CollectionItems.vue'
import { useMRC721CollectionsInfiniteQuery } from '@/queries/mrc721'
import type { MRC721Chain, MRC721Collection } from '@/lib/mrc721'

type ChainFilter = 'all' | 'mvc' | 'btc'

const router = useRouter()
const size = ref(9)
const chainFilter = ref<ChainFilter>('all')
const service = ref<Service>(Object.values(Chain))

getServiceNetwork().then((_service) => {
  service.value = _service
})

const { getAddress } = useChainWalletsStore()
const mvcAddress = getAddress(Chain.MVC)
const btcAddress = getAddress(Chain.BTC)

const mvcEnabled = computed(() => service.value.includes(Chain.MVC) && !!mvcAddress.value)
const btcEnabled = computed(() => service.value.includes(Chain.BTC) && !!btcAddress.value)

const {
  data: mvcCollectionsData,
  isLoading: isLoadingMvcCollections,
  hasNextPage: hasNextMvcCollections,
  fetchNextPage: fetchNextMvcCollections,
  isFetchingNextPage: isFetchingNextMvcCollections,
} = useMRC721CollectionsInfiniteQuery(mvcAddress, size, {
  chain: Chain.MVC,
  enabled: mvcEnabled,
})

const {
  data: btcCollectionsData,
  isLoading: isLoadingBtcCollections,
  hasNextPage: hasNextBtcCollections,
  fetchNextPage: fetchNextBtcCollections,
  isFetchingNextPage: isFetchingNextBtcCollections,
} = useMRC721CollectionsInfiniteQuery(btcAddress, size, {
  chain: Chain.BTC,
  enabled: btcEnabled,
})

const mvcCollections = computed<MRC721Collection[]>(() =>
  mvcCollectionsData.value ? mvcCollectionsData.value.pages.flatMap((page) => page.list) : []
)

const btcCollections = computed<MRC721Collection[]>(() =>
  btcCollectionsData.value ? btcCollectionsData.value.pages.flatMap((page) => page.list) : []
)

const mvcTotalCount = computed(() => mvcCollectionsData.value?.pages[0]?.total ?? mvcCollections.value.length)
const btcTotalCount = computed(() => btcCollectionsData.value?.pages[0]?.total ?? btcCollections.value.length)

const showChainFilter = computed(() => mvcEnabled.value && btcEnabled.value)

const visibleCollections = computed<MRC721Collection[]>(() => {
  if (chainFilter.value === 'mvc') return mvcCollections.value
  if (chainFilter.value === 'btc') return btcCollections.value
  return [...mvcCollections.value, ...btcCollections.value]
})

const isInitialLoading = computed(() => {
  if (chainFilter.value === 'mvc') return mvcEnabled.value && isLoadingMvcCollections.value
  if (chainFilter.value === 'btc') return btcEnabled.value && isLoadingBtcCollections.value
  const waitingMvc = mvcEnabled.value && isLoadingMvcCollections.value
  const waitingBtc = btcEnabled.value && isLoadingBtcCollections.value
  return visibleCollections.value.length === 0 && (waitingMvc || waitingBtc)
})

const hasNextCollections = computed(() => {
  if (chainFilter.value === 'mvc') return !!hasNextMvcCollections?.value
  if (chainFilter.value === 'btc') return !!hasNextBtcCollections?.value
  return !!hasNextMvcCollections?.value || !!hasNextBtcCollections?.value
})

const isFetchingNextCollections = computed(() => {
  if (chainFilter.value === 'mvc') return isFetchingNextMvcCollections.value
  if (chainFilter.value === 'btc') return isFetchingNextBtcCollections.value
  return isFetchingNextMvcCollections.value || isFetchingNextBtcCollections.value
})

const loadMoreCollections = async () => {
  if (isFetchingNextCollections.value) return
  const tasks: Promise<unknown>[] = []
  if (chainFilter.value !== 'btc' && hasNextMvcCollections?.value) {
    tasks.push(fetchNextMvcCollections())
  }
  if (chainFilter.value !== 'mvc' && hasNextBtcCollections?.value) {
    tasks.push(fetchNextBtcCollections())
  }
  await Promise.allSettled(tasks)
}

const handleSelectItem = ({ itemPinId, chain }: { itemPinId: string; chain: MRC721Chain }) => {
  const addr = chain === Chain.MVC ? mvcAddress.value : btcAddress.value
  if (!addr) return
  router.push({
    name: 'mrc721Detail',
    params: { metaPinId: itemPinId, address: addr },
    query: { chain },
  })
}
</script>

<template>
  <div class="space-y-3 pt-2">
    <div v-if="showChainFilter" class="flex items-center gap-2">
      <button
        type="button"
        @click="chainFilter = 'all'"
        :class="[
          'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
          chainFilter === 'all'
            ? 'bg-blue-primary text-white'
            : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
        ]"
      >
        {{ $t('Common.All') }}
        <span v-if="mvcTotalCount + btcTotalCount > 0" class="ml-0.5 opacity-80">
          ({{ mvcTotalCount + btcTotalCount }})
        </span>
      </button>
      <button
        type="button"
        @click="chainFilter = 'mvc'"
        :class="[
          'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
          chainFilter === 'mvc'
            ? 'bg-[#2563EB] text-white'
            : 'bg-[#EEF2FF] text-[#2563EB] hover:bg-[#DBEAFE]',
        ]"
      >
        MVC
        <span v-if="mvcTotalCount > 0" class="ml-0.5 opacity-80">({{ mvcTotalCount }})</span>
      </button>
      <button
        type="button"
        @click="chainFilter = 'btc'"
        :class="[
          'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
          chainFilter === 'btc'
            ? 'bg-[#F7931A] text-white'
            : 'bg-[#FFF4E5] text-[#D97706] hover:bg-[#FDE68A]/60',
        ]"
      >
        BTC
        <span v-if="btcTotalCount > 0" class="ml-0.5 opacity-80">({{ btcTotalCount }})</span>
      </button>
    </div>

    <LoadingText v-if="isInitialLoading" :text="$t('Common.DataLoading')" />
    <div v-else-if="visibleCollections.length" class="divide-y divide-gray-100">
      <div v-for="collection in visibleCollections" :key="`${collection.chain}:${collection.pinId}`">
        <CollectionItems :collection="collection" @select-item="handleSelectItem" />
      </div>
      <div
        v-if="hasNextCollections"
        :disabled="isFetchingNextCollections"
        @click="loadMoreCollections"
        :class="[
          'text-gray-primary flex items-center gap-2 justify-center pt-4',
          !isFetchingNextCollections ? 'cursor-pointer hover:text-blue-500 hover:underline' : 'cursor-not-allowed',
        ]"
      >
        <span class="text-sm">{{ $t('Common.LoadMore') }} collections</span>
        <LoadingIcon v-if="isFetchingNextCollections" class="!text-gray-primary" />
      </div>
    </div>
    <NO_NFT_DATA v-else />
  </div>
</template>

<style lang="less" scoped></style>
