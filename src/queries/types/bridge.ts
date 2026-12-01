export type assetReqReturnType = {
  decimals: number
  feeRateConstMint: number
  feeRateConstRedeem: number
  feeRateNumeratorMint: number
  feeRateNumeratorRedeem: number
  isEnableMint: boolean
  isEnableRedeem: boolean
  isBeta?: boolean
  network: 'BTC' | 'MRC20' | string
  originName: string
  originSymbol: string
  originTokenId: string
  price?: number
  targetName: string
  targetSymbol: string
  targetTokenCodeHash: string
  targetTokenGenesis: string
  targetTokenId: string
  trimDecimals: number
}

export type bridgeAssetPairReturnType = {
  amountLimitMaximum: string
  amountLimitMinimum: string
  assetList: assetReqReturnType[]
  btcPrice: number
  mvcPrice: number
  confirmSequence: number[][]
  feeBtc: number
  feeMvc: number
  net: string
  mintPaused?: boolean
  mintPausedMessage?: string
  transactionSize: {
    BTC_MINT: number
    BTC_REDEEM: number
    MRC20_MINT?: number
    MRC20_REDEEM?: number
    BRC20_MINT?: number
    BRC20_REDEEM?: number
    RUNES_MINT?: number
    RUNES_REDEEM?: number
  }
}

export type BridgeFeeQuoteType = {
  scenario: 'btc_mint' | 'mrc20_mint' | 'btc_redeem' | 'mrc20_redeem'
  network: 'BTC' | 'MRC20'
  direction: 'mint' | 'redeem'
  btcFeeRate: number
  mvcFeeRate: number
  safetyMultiplier: number
  btcFeeSats: number
  btcFeeAddress: string
  mvcFeeSats: number
  mvcFeeAddress: string
  assetFeeAmount: '0'
}
