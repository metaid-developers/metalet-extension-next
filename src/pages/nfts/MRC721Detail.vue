<script setup lang="ts">
import { toTx } from '@/lib/helpers'
import { PopCard } from '@/components'
import Copy from '@/components/Copy.vue'
import { LoadingText } from '@/components'
import ChainBadge from '@/components/ChainBadge.vue'
import MRC721Image from '@/components/MRC721Image.vue'
import { computed, ref } from 'vue'
import { getBrowserHost } from '@/lib/host'
import { useRoute, useRouter } from 'vue-router'
import { Chain } from '@metalet/utxo-wallet-service'
import BtcIcon from '@/assets/icons-v3/network_btc.svg'
import MvcIcon from '@/assets/icons-v3/network_mvc.svg'
import { formatTimestamp, shortestAddress, prettifyTxId, prettifyTokenGenesis } from '@/lib/formatters'
import {
  normalizeMrc721Chain,
  resolveMrc721ItemCoverCandidates,
  type MRC721Chain,
} from '@/lib/mrc721'
import { useMRC721ItemQuery } from '@/queries/mrc721'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import MRC721 from '@/pages/wallet/components/MetaID/MRC721.vue'

const router = useRouter()
const route = useRoute()

const routeAddress = computed(() => String(route.params.address || ''))
const metaPinId = computed(() => String(route.params.metaPinId || ''))
const queryChain = computed<MRC721Chain>(() => normalizeMrc721Chain(route.query.chain as string, Chain.BTC))

const { getAddress } = useChainWalletsStore()
const btcAddress = getAddress(Chain.BTC)
const mvcAddress = getAddress(Chain.MVC)

const { data: metaPin, isLoading } = useMRC721ItemQuery(metaPinId, queryChain)

const effectiveChain = computed<MRC721Chain>(() =>
  normalizeMrc721Chain(metaPin.value?.chain ?? queryChain.value, queryChain.value)
)

const currentChainAddress = computed(() =>
  effectiveChain.value === Chain.MVC ? mvcAddress.value : btcAddress.value
)

const isListed = computed(() => Boolean(metaPin.value?.activeContractListing || metaPin.value?.activeListing))

const showTransferButton = computed(() => {
  if (!metaPin.value) return false
  if (metaPin.value.burned || isListed.value || !metaPin.value.outpoint) return false

  const owner = metaPin.value.address
  if (!owner) return false
  return owner === currentChainAddress.value || owner === routeAddress.value
})

const imageCandidates = computed(() => resolveMrc721ItemCoverCandidates(metaPin.value))
const imageSrc = computed(() => imageCandidates.value[0] || '')

const creatorAvatarSource = computed(() => metaPin.value?.creatorAvatar || metaPin.value?.cover || '')
const genesisTxId = computed(() => metaPin.value?.genesisTx || metaPin.value?.itemPinId?.replace(/i\d+$/i, '') || '')
const currentUtxoTxId = computed(() => metaPin.value?.outpoint?.split(':')[0] || '')
const isContentUrl = computed(() => /^https?:\/\//i.test(metaPin.value?.contentString || ''))

const isDescExpanded = ref(false)

const toSendNFT = (id: string) => {
  if (!metaPin.value) return

  if (effectiveChain.value === Chain.MVC) {
    router.push({
      name: 'transferMRC721',
      params: {
        address: currentChainAddress.value || routeAddress.value,
        metaPinId: id,
      },
    })
    return
  }

  router.push({
    name: 'sendNFT',
    params: {
      id,
      nftType: 'metaPin',
      address: currentChainAddress.value || routeAddress.value,
    },
    query: {
      satoshis: metaPin.value.outValue,
      content: metaPin.value.desc,
      imgUrl: imageSrc.value,
      chain: Chain.BTC,
    },
  })
}

const getHostAndToTx = async (txId: string) => {
  if (!txId) return
  const host = await getBrowserHost(effectiveChain.value === Chain.MVC ? 'mvc' : 'btc')
  toTx(txId, host as string)
}
</script>

<template>
  <LoadingText :text="$t('Common.DetailLoading')" v-if="isLoading" />
  <div class="w-full space-y-4 pb-6" v-else-if="metaPin">
    <div class="w-full flex items-center justify-center">
      <div class="size-[220px]">
        <MRC721
          :chain="effectiveChain"
          :pop="metaPin.name"
          :cover="metaPin.cover"
          :pop-lv="metaPin.popLv"
          :value="metaPin.outValue"
          :content="metaPin.content"
          :content-string="metaPin.contentString"
          :content-summary="metaPin.desc || metaPin.name"
        />
      </div>
    </div>

    <div class="flex flex-col items-center justify-center gap-1.5 text-center">
      <div class="text-lg font-medium break-words max-w-full px-2">{{ metaPin.name || '--' }}</div>
      <div class="flex items-center justify-center gap-2">
        <span class="text-base text-gray-600">
          <span v-if="metaPin.itemPinNumber !== -1"># {{ metaPin.itemPinNumber }}</span>
          <span v-else>{{ $t('Common.Unconfirmed') }}</span>
        </span>
        <ChainBadge :chain="effectiveChain" size="sm" />
        <span
          v-if="isListed"
          class="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-medium text-amber-700"
        >
          {{ $t('Common.Listed') }}
        </span>
      </div>
      <div v-if="metaPin.desc" class="mt-1 px-2 text-xs text-gray-500 max-w-full">
        <p class="break-words" :class="{ 'line-clamp-3': !isDescExpanded }">{{ metaPin.desc }}</p>
        <button
          v-if="metaPin.desc.length > 90"
          type="button"
          @click="isDescExpanded = !isDescExpanded"
          class="text-blue-primary hover:underline mt-0.5"
        >
          {{ isDescExpanded ? $t('Common.ShowLess') : $t('Common.ShowMore') }}
        </button>
      </div>
    </div>

    <div class="flex justify-center" v-if="showTransferButton">
      <button
        @click="toSendNFT(metaPin!.itemPinId)"
        class="w-30 rounded-3xl py-4 text-center text-ss text-blue-primary bg-blue-light mx-auto cursor-pointer"
      >
        {{ $t('Common.Transfer') }}
      </button>
    </div>

    <div class="space-y-4 border-t border-gray-secondary pt-4">
      <div class="row">
        <div class="label">{{ $t('Common.Network') }}</div>
        <div class="flex items-center gap-1.5">
          <BtcIcon class="w-4.5" v-if="effectiveChain === Chain.BTC" />
          <MvcIcon class="w-4.5" v-else-if="effectiveChain === Chain.MVC" />
          <span class="text-sm font-medium">
            {{ effectiveChain === Chain.MVC ? 'MVC (MicroVisionChain)' : 'BTC (Bitcoin)' }}
          </span>
        </div>
      </div>

      <div class="row">
        <div class="label">{{ $t('Common.Collection') }}</div>
        <div class="text-sm truncate max-w-[200px]" :title="metaPin.collectionName">
          {{ metaPin.collectionName || '--' }}
        </div>
      </div>

      <div class="row">
        <div class="label">{{ $t('Common.User') }}</div>
        <div class="flex flex-col items-end gap-1">
          <div class="flex items-center gap-1.5">
            <div class="size-5 rounded-full overflow-hidden bg-btn-blue shrink-0 flex items-center justify-center">
              <MRC721Image
                :src="creatorAvatarSource"
                :chain="effectiveChain"
                :alt="metaPin.creatorName || metaPin.address"
                img-class="size-5 object-cover"
              >
                <template #fallback>
                  <span class="text-white text-xs font-medium">
                    {{ (metaPin.creatorName?.[0] || metaPin.metaId?.[0] || 'U').toLocaleUpperCase() }}
                  </span>
                </template>
              </MRC721Image>
            </div>
            <span class="text-sm" :title="metaPin.address">
              {{ metaPin.creatorName || shortestAddress(metaPin.address, 6) }}
            </span>
          </div>
          <span v-if="metaPin.metaId" class="text-xs text-gray-primary" :title="metaPin.metaId">
            {{ prettifyTxId(metaPin.metaId, 6) }}
          </span>
        </div>
      </div>

      <div v-if="metaPin.popLv > 0" class="row">
        <div class="label">{{ $t('Common.Level') }}</div>
        <PopCard :level="metaPin.popLv" />
      </div>

      <div class="row">
        <div class="label">{{ $t('Common.ID') }}</div>
        <div :title="metaPin.itemPinId" class="flex items-center gap-x-1 text-sm">
          <span>{{ prettifyTxId(metaPin.itemPinId) }}</span>
          <Copy :text="metaPin.itemPinId" :title="$t('CopiedText.MetaPinIDCopiedText')" :show-content="true" />
        </div>
      </div>

      <div class="row">
        <span class="label">{{ $t('Common.Address') }}</span>
        <div :title="metaPin.address || routeAddress" class="flex items-center gap-x-1 text-sm">
          <span>{{ shortestAddress(metaPin.address || routeAddress, 6) }}</span>
          <Copy :text="metaPin.address || routeAddress" :show-content="true" />
        </div>
      </div>

      <div class="row">
        <span class="label">{{ $t('Common.OutputValue') }}</span>
        <div class="text-sm">{{ metaPin.outValue }} sat</div>
      </div>

      <div v-if="metaPin.outpoint" class="row">
        <span class="label">{{ $t('Common.Outpoint') }}</span>
        <div
          @click="getHostAndToTx(currentUtxoTxId)"
          class="text-right w-52 truncate text-sm text-[#5173B9] underline cursor-pointer"
          :title="metaPin.outpoint"
        >
          {{ prettifyTxId(currentUtxoTxId) }}:{{ metaPin.outpoint.split(':')[1] }}
        </div>
      </div>

      <div v-if="imageSrc" class="row">
        <span class="label">{{ $t('Common.Preview') }}</span>
        <a target="_blank" :href="imageSrc" :title="imageSrc" class="w-52 truncate text-right text-sm text-[#5173B9] underline">
          {{ imageSrc }}
        </a>
      </div>

      <div v-if="isContentUrl" class="row">
        <span class="label">{{ $t('Common.Content') }}</span>
        <a
          target="_blank"
          :href="metaPin.contentString"
          :title="metaPin.contentString"
          class="w-52 truncate text-right text-sm text-[#5173B9] underline"
        >
          {{ metaPin.contentString }}
        </a>
      </div>

      <div v-if="metaPin.contentType" class="row">
        <span class="label">{{ $t('Common.ContentType') }}</span>
        <span class="text-sm">{{ metaPin.contentType }}</span>
      </div>

      <div v-if="metaPin.contentTypeDetect" class="row">
        <span class="label">{{ $t('Common.ContentTypeDetect') }}</span>
        <span class="text-sm">{{ metaPin.contentTypeDetect }}</span>
      </div>

      <div class="row">
        <span class="label">{{ $t('Common.Path') }}</span>
        <div class="w-52 truncate text-right text-sm">/nft/mrc721/{{ metaPin.collectionName }}</div>
      </div>

      <div class="row">
        <span class="label">{{ $t('Common.Timestamp') }}</span>
        <div class="text-sm">{{ formatTimestamp(metaPin.createTime) }}</div>
      </div>

      <div v-if="genesisTxId" class="row">
        <span class="label">{{ $t('Common.GenesisTransaction') }}</span>
        <div
          @click="getHostAndToTx(genesisTxId)"
          class="text-right w-52 truncate text-sm text-[#5173B9] underline cursor-pointer"
          :title="genesisTxId"
        >
          {{ prettifyTokenGenesis(genesisTxId) }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.row {
  @apply flex items-center justify-between gap-3;
}

.label {
  @apply text-sm text-gray-primary shrink-0;
}
</style>
