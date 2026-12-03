<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { LoadingText } from '@/components'
import ChainBadge from '@/components/ChainBadge.vue'
import MRC721Image from '@/components/MRC721Image.vue'
import { normalizeMrc721Chain, type MRC721Chain } from '@/lib/mrc721'
import { useRoute, useRouter } from 'vue-router'
import { Chain } from '@metalet/utxo-wallet-service'
import LoadingIcon from '@/components/LoadingIcon.vue'
import MRC721 from '@/pages/wallet/components/MetaID/MRC721.vue'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import {
  useMRC721CollectionItemsInfiniteQuery,
  useMRC721CollectionQuery,
} from '@/queries/mrc721'

const route = useRoute()
const router = useRouter()

const chain = computed<MRC721Chain>(() => normalizeMrc721Chain(route.query.chain as string, Chain.BTC))
const pinId = computed(() => route.params.pinId as string)

const { getAddress } = useChainWalletsStore()
const btcAddress = getAddress(Chain.BTC)
const mvcAddress = getAddress(Chain.MVC)
const address = computed(() => (chain.value === Chain.MVC ? mvcAddress.value : btcAddress.value))

const { data: collection, isLoading: isLoadingCollection } = useMRC721CollectionQuery(pinId, chain)

const {
  data: myItemsData,
  isLoading: isLoadingMyItems,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
} = useMRC721CollectionItemsInfiniteQuery(address, pinId, computed(() => 9), {
  chain,
})

const myItems = computed(() => (myItemsData.value ? myItemsData.value.pages.flatMap((page) => page.list) : []))
const ownedTotal = computed(() => myItemsData.value?.pages[0]?.total ?? myItems.value.length)
const displayTitle = computed(() => collection.value?.name || collection.value?.collectionName || '--')

const handleSelectItem = (itemPinId: string) => {
  if (!address.value) return
  router.push({
    name: 'mrc721Detail',
    params: { metaPinId: itemPinId, address: address.value },
    query: { chain: chain.value },
  })
}

const isDescExpanded = ref(false)

const handleLoadMore = async () => {
  const oldItemsCount = myItems.value.length
  await fetchNextPage()
  await nextTick()
  const firstNewItem = document.querySelector(`[data-index="${oldItemsCount}"]`)
  if (firstNewItem) {
    firstNewItem.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}
</script>

<template>
  <div class="space-y-4">
    <LoadingText v-if="isLoadingCollection" :text="$t('Common.DataLoading')" />
    <template v-else-if="collection">
      <div class="sticky top-0 bg-white z-20">
        <div class="flex flex-col gap-3 pb-4">
          <div class="flex items-start gap-3">
            <div class="size-20 rounded-lg overflow-hidden bg-[#F5F7F9] shrink-0 flex items-center justify-center">
              <MRC721Image
                :src="collection.cover"
                :chain="chain"
                :alt="displayTitle"
                img-class="size-20 object-cover"
              >
                <template #fallback>
                  <span class="text-xl font-semibold text-gray-500">
                    {{ (displayTitle[0] || 'N').toLocaleUpperCase() }}
                  </span>
                </template>
              </MRC721Image>
            </div>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="text-lg font-medium break-words">{{ displayTitle }}</h1>
                <ChainBadge :chain="chain" size="xs" />
              </div>
              <div class="text-sm text-gray-500">
                {{ $t('Common.Total') }}: {{ collection.totalNum || collection.totalSupply }}
                <span v-if="ownedTotal > 0" class="ml-2">· {{ $t('Common.Mine') }}: {{ ownedTotal }}</span>
              </div>
            </div>
          </div>

          <div v-if="collection.desc" class="relative">
            <div class="flex flex-col">
              <div class="text-sm text-gray-500 break-words" :class="{ 'line-clamp-3': !isDescExpanded }">
                {{ collection.desc }}
              </div>
              <div
                v-if="collection.desc.length > 100"
                @click="isDescExpanded = !isDescExpanded"
                class="text-sm text-blue-500 cursor-pointer hover:underline"
              >
                {{ isDescExpanded ? $t('Common.ShowLess') : $t('Common.ShowMore') }}
              </div>
            </div>
          </div>
        </div>

        <div class="border-t border-gray-100">
          <div class="text-lg font-medium pt-4">{{ $t('Common.MyNFTs') }}</div>
        </div>
      </div>

      <div class="relative">
        <LoadingText v-if="isLoadingMyItems" :text="$t('Common.DataLoading')" />
        <template v-else-if="myItems.length">
          <div class="grid grid-cols-3 gap-3">
            <div
              v-for="(item, index) in myItems"
              :key="item.itemPinId"
              :data-index="index"
              @click="handleSelectItem(item.itemPinId)"
              class="flex flex-col items-center justify-center cursor-pointer relative"
            >
              <MRC721
                :chain="chain"
                :cover="item.cover"
                :pop="item.name"
                :pop-lv="item.popLv"
                :value="item.outValue"
                :content="item.content"
                :content-string="item.contentString"
                :content-summary="item.desc || item.name"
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
            @click="handleLoadMore"
            :class="[
              'text-gray-primary flex items-center gap-2 justify-center mt-4',
              !isFetchingNextPage ? 'cursor-pointer hover:text-blue-500 hover:underline' : 'cursor-not-allowed',
            ]"
          >
            <span class="text-sm">{{ $t('Common.LoadMore') }} NFTs</span>
            <LoadingIcon v-if="isFetchingNextPage" class="!text-gray-primary" />
          </div>
        </template>
        <div v-else class="py-10 text-center text-sm text-gray-400">No NFTs found in this collection</div>
      </div>
    </template>
  </div>
</template>
