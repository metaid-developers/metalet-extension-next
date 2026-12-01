import { ComputedRef, Ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { BridgeFeeQuoteType, bridgeAssetPairReturnType } from './types/bridge'
import { octopusApi, octopusApiOuter } from './request'

export const getBridgePairInfo = async (): Promise<bridgeAssetPairReturnType> => {
  return await octopusApi<bridgeAssetPairReturnType>('/assetList').get()
}

export const getBridgeFeeQuote = async (params: {
  network: 'BTC' | 'MRC20'
  direction: 'mint' | 'redeem'
  originTokenId?: string
}): Promise<BridgeFeeQuoteType> => {
  return await octopusApi<BridgeFeeQuoteType>('/feeQuote').get(params)
}

export async function createPrepayOrderMintBtc(data: any) {
  return await octopusApi<{
    orderId: string
    bridgeAddress: string
    btcFeeSats?: number
    btcFeeAddress?: string
    bridgeRuleServiceAddress?: string
    bridgeRuleServiceMintFee?: number
  }>('/createPrepayOrderMintBtc').post(data)
}

export async function createPrepayOrderMintMrc20(data: any) {
  return await octopusApi<{
    orderId: string
    bridgeAddress: string
    btcFeeSats?: number
    btcFeeAddress?: string
    bridgeRuleServiceAddress?: string
    bridgeRuleServiceMintFee?: number
  }>('/createPrepayOrderMintMrc20').post(data)
}

export async function createPrepayOrderRedeemBtc(data: any) {
  return await octopusApi<{
    orderId: string
    bridgeAddress: string
    mvcFeeSats?: number
    mvcFeeAddress?: string
    btcFeeSats?: number
    btcFeeAddress?: string
  }>('/createPrepayOrderRedeemBtc').post(data)
}

export async function createPrepayOrderRedeemMrc20(data: any) {
  return await octopusApi<{
    orderId: string
    bridgeAddress: string
    mvcFeeSats?: number
    mvcFeeAddress?: string
    btcFeeSats?: number
    btcFeeAddress?: string
  }>('/createPrepayOrderRedeemMrc20').post(data)
}

export async function submitPrepayOrderMintBtc(data: { orderId: string; txHex: string }) {
  return await octopusApi<any>('/submitPrepayOrderMintBtc').post(data)
}

export async function submitPrepayOrderMintMrc20(data: { orderId: string; txHexList: string[] }) {
  return await octopusApi<any>('/submitPrepayOrderMintMrc20').post(data)
}

export async function submitPrepayOrderRedeemBtc(data: {
  orderId: string
  txid: string
  txHexList?: string[]
  mvcFeeTxHex?: string
  btcFeeTxHex?: string
}) {
  return await octopusApi<any>('/submitPrepayOrderRedeemBtc').post(data)
}

export async function submitPrepayOrderRedeemMrc20(data: {
  orderId: string
  txid: string
  txHexList?: string[]
  mvcFeeTxHex?: string
  btcFeeTxHex?: string
}) {
  return await octopusApi<any>('/submitPrepayOrderRedeemMrc20').post(data)
}

export const useBridgeInfoQuery = () => {
  return useQuery({
    queryKey: ['BridgePairList'],
    queryFn: () => getBridgePairInfo(),
  })
}

export const useBridgeFeeQuoteQuery = (
  assetNetwork: 'BTC' | 'MRC20',
  direction: ComputedRef<'mint' | 'redeem'>,
  originTokenId?: Ref<string> | ComputedRef<string>,
  options?: { enabled?: ComputedRef<boolean> }
) => {
  return useQuery({
    queryKey: ['BridgeFeeQuote', assetNetwork, direction, originTokenId],
    queryFn: () =>
      getBridgeFeeQuote({
        network: assetNetwork,
        direction: direction.value,
        originTokenId: originTokenId?.value || undefined,
      }),
    refetchInterval: 20000,
    ...(options || {}),
  })
}

export async function getBridgeHistory(params: {
  type: string
  cursor: string
  size: string
  order: string
  address: string
}) {
  return await octopusApiOuter<any>('/queryTransactionsByAddress').get(params)
}
