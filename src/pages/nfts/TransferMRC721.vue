<script lang="ts" setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { Chain } from '@metalet/utxo-wallet-service'
import { Divider, LoadingText } from '@/components'
import Copy from '@/components/Copy.vue'
import ChainBadge from '@/components/ChainBadge.vue'
import MRC721Image from '@/components/MRC721Image.vue'
import MVCFeeRateSelector from '@/components/MVCFeeRateSelector.vue'
import { FEEB } from '@/data/config'
import { network } from '@/lib/network'
import { prettifyBalanceFixed, shortestAddress } from '@/lib/formatters'
import { resolveMrc721ItemCoverCandidates } from '@/lib/mrc721'
import {
  buildMvcMrc721TransferTx,
  isValidMvcAddress,
  type BuiltMvcMrc721TransferTx,
} from '@/lib/mrc721-transfer'
import { getMvcMRC721ItemInfo, useMRC721ItemQuery } from '@/queries/mrc721'
import { broadcastTx } from '@/queries/transaction'
import { fetchUtxos, type MvcUtxo } from '@/queries/utxos'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import TransactionResultModal, { type TransactionResult } from './components/TransactionResultModal.vue'

const route = useRoute()
const queryClient = useQueryClient()
const { getAddress, currentMVCWallet } = useChainWalletsStore()

const metaPinId = computed(() => String(route.params.metaPinId || ''))
const walletAddress = getAddress(Chain.MVC)
const senderAddress = computed(() => walletAddress.value || String(route.params.address || ''))

const { data: item, isLoading } = useMRC721ItemQuery(metaPinId, Chain.MVC)

const recipient = ref('')
const currentMVCRateFee = ref<number>(FEEB)
const operationLock = ref(false)
const isShowConfirm = ref(false)
const builtTx = ref<BuiltMvcMrc721TransferTx | null>(null)
const isOpenResultModal = ref(false)
const transactionResult = ref<TransactionResult | undefined>()

const trimmedRecipient = computed(() => recipient.value.trim())

const recipientError = computed(() => {
  if (!trimmedRecipient.value) return ''
  const net = network.value === 'testnet' ? 'testnet' : 'mainnet'
  if (!isValidMvcAddress(trimmedRecipient.value, net)) {
    return 'Please enter a valid MVC address.'
  }
  return ''
})

const canProceed = computed(
  () =>
    !!item.value &&
    !!trimmedRecipient.value &&
    !recipientError.value &&
    !operationLock.value &&
    Number(currentMVCRateFee.value) > 0
)

const imageCandidates = computed(() => resolveMrc721ItemCoverCandidates(item.value))
const primaryCoverUrl = computed(() => imageCandidates.value[0] || '')

function cancelConfirm() {
  isShowConfirm.value = false
  builtTx.value = null
}

async function prepareTransfer() {
  if (!canProceed.value || !currentMVCWallet.value) return

  operationLock.value = true
  try {
    // Re-fetch latest item info before signing to ensure we spend the current UTXO
    const latestItem = await getMvcMRC721ItemInfo(metaPinId.value)
    if (latestItem.burned) {
      throw new Error('This MRC721 NFT has been burned.')
    }
    if (latestItem.activeContractListing || latestItem.activeListing) {
      throw new Error('This MRC721 NFT is currently listed on a marketplace. Cancel the listing first.')
    }
    if (latestItem.address !== senderAddress.value) {
      throw new Error('This MRC721 NFT is no longer owned by the current MVC address.')
    }
    if (!latestItem.outpoint) {
      throw new Error('This MRC721 NFT has no spendable outpoint.')
    }

    const fundingUtxos = (await fetchUtxos('mvc', senderAddress.value)) as MvcUtxo[]
    const privateKeyWif = currentMVCWallet.value.getPrivateKey()
    const feeRate = Number(currentMVCRateFee.value || FEEB)

    builtTx.value = buildMvcMrc721TransferTx({
      senderWif: privateKeyWif,
      senderAddress: senderAddress.value,
      recipientAddress: trimmedRecipient.value,
      itemOutpoint: latestItem.outpoint,
      itemOutputValue: latestItem.outValue,
      fundingUtxos,
      feeRate,
      network: network.value === 'testnet' ? 'testnet' : 'mainnet',
    })

    isShowConfirm.value = true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    transactionResult.value = {
      status: 'failed',
      message,
    }
    isOpenResultModal.value = true
  } finally {
    operationLock.value = false
  }
}

async function confirmSend() {
  if (!builtTx.value || operationLock.value) return

  operationLock.value = true
  try {
    const broadcastRes = await broadcastTx(builtTx.value.rawTx, Chain.MVC)
    const txId = typeof broadcastRes === 'string' && broadcastRes.trim() ? broadcastRes.trim() : builtTx.value.txId

    isShowConfirm.value = false
    transactionResult.value = {
      status: 'success',
      txId,
      recipient: trimmedRecipient.value,
      nft: {
        name: item.value?.name || 'MRC721 NFT',
        tokenIndex: item.value?.itemPinNumber ?? 0,
        cover: primaryCoverUrl.value,
      },
    }
    isOpenResultModal.value = true

    queryClient.invalidateQueries({ queryKey: ['MRC721Collections'] })
    queryClient.invalidateQueries({ queryKey: ['MRC721CollectionItems'] })
    queryClient.invalidateQueries({ queryKey: ['MRC721Item'] })
    queryClient.invalidateQueries({ queryKey: ['balance', { address: senderAddress.value, symbol: 'SPACE' }] })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    isShowConfirm.value = false
    transactionResult.value = {
      status: 'failed',
      message,
    }
    isOpenResultModal.value = true
  } finally {
    operationLock.value = false
  }
}
</script>

<template>
  <div class="h-full">
    <TransactionResultModal v-model:is-open-result="isOpenResultModal" :result="transactionResult" />

    <LoadingText v-if="isLoading" :text="$t('Common.DetailLoading')" />

    <!-- Step 1: Input recipient & fee rate -->
    <div v-else-if="item && !isShowConfirm" class="space-y-4 w-full min-h-full pb-4 flex flex-col">
      <div class="grow space-y-4">
        <div class="flex items-center gap-3 rounded-md py-2">
          <div class="size-[68px] overflow-hidden rounded-lg bg-[#F5F7F9] shrink-0 border border-[#f0f0f0]">
            <MRC721Image
              :candidates="imageCandidates"
              :chain="Chain.MVC"
              :alt="item.name"
              img-class="size-[68px] object-cover"
            >
              <template #fallback>
                <div class="size-full flex items-center justify-center text-xs text-gray-400 px-1 text-center">
                  {{ item.name || 'NFT' }}
                </div>
              </template>
            </MRC721Image>
          </div>

          <div class="space-y-1 min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs text-blue-primary truncate max-w-[160px]">{{ item.collectionName }}</span>
              <ChainBadge :chain="Chain.MVC" size="xs" />
            </div>
            <div class="text-base font-medium truncate" :title="item.name">{{ item.name || '--' }}</div>
            <div class="text-xs text-gray-500">
              <span v-if="item.itemPinNumber !== -1">#{{ item.itemPinNumber }}</span>
              <span v-else>{{ $t('Common.Unconfirmed') }}</span>
              <span class="ml-2">· {{ item.outValue }} sat</span>
            </div>
          </div>
        </div>

        <Divider />

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">{{ $t('Common.ReceiveAddress') }}</span>
            <ChainBadge :chain="Chain.MVC" size="xs" />
          </div>
          <textarea
            v-model="recipient"
            placeholder="Recipient's MVC address"
            class="border border-blue-primary w-full rounded-lg p-2 text-sm h-16 focus:outline-none focus:ring-0"
          />
          <div v-if="recipientError" class="text-xs text-red-500">{{ recipientError }}</div>
        </div>

        <MVCFeeRateSelector class="w-full" v-model:currentMVCRateFee="currentMVCRateFee" />
      </div>

      <div v-if="operationLock" class="w-full py-3 text-center text-sm text-gray-500">
        {{ $t('Common.Loading') }}...
      </div>
      <button
        v-else
        @click="prepareTransfer"
        :disabled="!canProceed"
        :class="!canProceed ? 'opacity-50 cursor-not-allowed' : ''"
        class="w-61.5 rounded-3xl py-3 bg-blue-primary text-center text-base text-white disabled:opacity-50 mx-auto"
      >
        {{ $t('Common.Next') }}
      </button>
    </div>

    <!-- Step 2: Confirm MVC MRC721 Transfer -->
    <div v-else-if="item && isShowConfirm && builtTx" class="min-h-full pb-4 flex flex-col">
      <div class="grow space-y-6">
        <div class="flex items-center gap-3 rounded-lg bg-[#F9FBFC] p-3 border border-gray-100">
          <div class="size-14 overflow-hidden rounded-md bg-white shrink-0 border border-[#f0f0f0]">
            <MRC721Image
              :candidates="imageCandidates"
              :chain="Chain.MVC"
              :alt="item.name"
              img-class="size-14 object-cover"
            >
              <template #fallback>
                <div class="size-full flex items-center justify-center text-xs text-gray-400">NFT</div>
              </template>
            </MRC721Image>
          </div>
          <div class="min-w-0 flex-1 space-y-0.5">
            <div class="flex items-center gap-1.5">
              <span class="text-sm font-medium truncate">{{ item.name || '--' }}</span>
              <ChainBadge :chain="Chain.MVC" size="xs" />
            </div>
            <div class="text-xs text-gray-500 truncate">{{ item.collectionName }}</div>
            <div class="text-xs text-gray-400">
              <span v-if="item.itemPinNumber !== -1">#{{ item.itemPinNumber }}</span>
              <span v-else>{{ $t('Common.Unconfirmed') }}</span>
            </div>
          </div>
        </div>

        <div class="space-y-4 text-sm">
          <div class="flex items-center justify-between">
            <span class="text-gray-primary">{{ $t('Common.Network') }}</span>
            <ChainBadge :chain="Chain.MVC" size="sm" />
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-primary">{{ $t('Common.From') }}</span>
            <span class="flex items-center gap-x-2">
              <span :title="senderAddress">{{ shortestAddress(senderAddress, 6) }}</span>
              <Copy :text="senderAddress" />
            </span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-primary">{{ $t('Common.To') }}</span>
            <span class="flex items-center gap-x-2">
              <span :title="trimmedRecipient">{{ shortestAddress(trimmedRecipient, 6) }}</span>
              <Copy :text="trimmedRecipient" />
            </span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-primary">{{ $t('Common.OutputValue') }}</span>
            <span>{{ builtTx.outputValue }} sat</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-primary">{{ $t('Common.NetworkFee') }}</span>
            <span>{{ prettifyBalanceFixed(builtTx.fee, 'SPACE', 8) }}</span>
          </div>
        </div>
      </div>

      <div v-if="operationLock" class="w-full py-3 text-center text-sm text-gray-500">
        {{ $t('Common.Loading') }}...
      </div>
      <div v-else class="flex items-center justify-center gap-x-2 pt-4">
        <button @click="cancelConfirm" class="w-30 rounded-3xl bg-blue-light py-4 text-ss text-blue-primary">
          {{ $t('Common.Cancel') }}
        </button>
        <button @click="confirmSend" class="w-30 rounded-3xl bg-blue-primary py-4 text-ss text-white">
          {{ $t('Common.Confirm') }}
        </button>
      </div>
    </div>
  </div>
</template>
