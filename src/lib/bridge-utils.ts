import dayjs from 'dayjs'
import Decimal from 'decimal.js'
import BigNumber from 'bignumber.js'
import { getBtcUtxos } from '@/queries/utxos'
import {
  createPrepayOrderMintBtc,
  createPrepayOrderMintMrc20,
  createPrepayOrderRedeemBtc,
  createPrepayOrderRedeemMrc20,
  submitPrepayOrderMintBtc,
  submitPrepayOrderMintMrc20,
  submitPrepayOrderRedeemBtc,
  submitPrepayOrderRedeemMrc20,
} from '@/queries/bridge'
import { BridgeFeeQuoteType, assetReqReturnType, bridgeAssetPairReturnType } from '@/queries/types/bridge'
import { BtcWallet, MvcWallet, ScriptType, SignType } from '@metalet/utxo-wallet-service'
import { getMRC20Utxos } from '@/queries/mrc20'
import { process as sendToken, type TransferTask } from '@/lib/actions/transfer'

export const BRIDGE_MINT_PAUSED_MESSAGE = '该功能暂时关闭，重开时间请留意官方公告'

export const formatSat = (value: string | number, dec = 8) => {
  if (value === undefined || value === null || value === '') return '0'

  const v = BigNumber(value).div(Math.pow(10, dec))
  const arr = v.toString().split('.')
  if (v.toString().indexOf('e') > -1 || (arr[1] && arr[1].length > dec)) {
    return BigNumber(v).toFixed(dec).replace(/\.?0+$/, '') || '0'
  }
  return v.toString()
}

export function amountRaw(amount: string, decimals: number, maxValue?: BigNumber | bigint | string) {
  const _amountRaw = new BigNumber(amount).multipliedBy(Math.pow(10, decimals))
  if (maxValue) {
    const _maxValue = new BigNumber(maxValue.toString()).multipliedBy(9999999).div(10000000)
    if (_amountRaw.gte(_maxValue)) {
      return maxValue.toString()
    }
  }
  return _amountRaw.toFixed(0)
}

const confirmNumberBySeqAndAmount = function (
  amount: number,
  seq: number[][],
  network: 'BTC' | 'MVC' | 'MRC20'
) {
  if (!Array.isArray(seq)) return 1
  for (const item of seq) {
    const [start, end, confirmBtc, confirmMvc] = item
    if (end) {
      if (start <= amount && amount <= end) {
        return network === 'MVC' ? confirmMvc : confirmBtc
      }
    } else if (start <= amount) {
      return network === 'MVC' ? confirmMvc : confirmBtc
    }
  }
  return 2
}

export type FeeInfo = {
  receiveAmount: string
  minerFee: string
  bridgeFee: string
  totalFee: string
  confirmNumber: number | string
  btcFeeSats: number
  mvcFeeSats: number
}

function extractErrMsg(err: any): string {
  if (!err) return 'Unknown error'
  if (typeof err === 'string') return err
  return err.message || err.msg || String(err)
}

export function prettyTimestamp(timestamp: number, isInSeconds = false, cutThisYear = false) {
  if (isInSeconds) timestamp = timestamp * 1000
  if (cutThisYear) return dayjs(timestamp).format('MM-DD HH:mm:ss')
  return dayjs(timestamp).format('YYYY-MM-DD HH:mm:ss')
}

/**
 * 1:1 full arrival calculation for BTC Mint (raw satoshis input -> human BTC receiveAmount).
 */
export const calcMintBtcInfo = (
  mintAmountSats: number | string,
  assetInfo: bridgeAssetPairReturnType,
  quote?: BridgeFeeQuoteType,
  userBtcRate?: number
): FeeInfo => {
  const { amountLimitMaximum, amountLimitMinimum, confirmSequence, feeBtc } = assetInfo
  const satsDec = new Decimal(mintAmountSats)
  if (satsDec.lt(amountLimitMinimum)) {
    throw new Error('amount less than minimum amount')
  }
  if (satsDec.gt(amountLimitMaximum)) {
    throw new Error('amount greater than maximum amount')
  }

  const confirmNumber = confirmNumberBySeqAndAmount(satsDec.toNumber(), confirmSequence, 'BTC')
  const btcFeeSats = Number(quote?.btcFeeSats ?? 800)
  const btcRate = Math.max(1, Math.ceil(Number(userBtcRate || quote?.btcFeeRate || feeBtc || 2)))
  const estMinerSats = Math.ceil(160 * btcRate)

  return {
    receiveAmount: formatSat(satsDec.toFixed(0), 8),
    bridgeFee: `${formatSat(btcFeeSats, 8)} BTC`,
    minerFee: `~${formatSat(estMinerSats, 8)} BTC`,
    totalFee: `~${formatSat(btcFeeSats + estMinerSats, 8)} BTC`,
    confirmNumber,
    btcFeeSats,
    mvcFeeSats: 0,
  }
}

/**
 * 1:1 full arrival calculation for BTC Redeem (raw WBTC satoshis input -> human BTC receiveAmount).
 */
export const calcRedeemBtcInfo = (
  redeemAmountSats: number | string,
  assetInfo: bridgeAssetPairReturnType,
  quote?: BridgeFeeQuoteType,
  userBtcRate?: number
): FeeInfo => {
  const { amountLimitMaximum, amountLimitMinimum, confirmSequence, feeBtc } = assetInfo
  const satsDec = new Decimal(redeemAmountSats)
  if (satsDec.lt(amountLimitMinimum)) {
    throw new Error('amount less than minimum amount')
  }
  if (satsDec.gt(amountLimitMaximum)) {
    throw new Error('amount greater than maximum amount')
  }

  const confirmNumber = confirmNumberBySeqAndAmount(satsDec.toNumber(), confirmSequence, 'MVC')
  const mvcFeeSats = Number(quote?.mvcFeeSats ?? 50000)
  const btcFeeSats = Number(quote?.btcFeeSats ?? 880)
  const btcRate = Math.max(1, Math.ceil(Number(userBtcRate || quote?.btcFeeRate || feeBtc || 2)))
  const estBtcMinerSats = Math.ceil(150 * btcRate)
  const estMvcMinerSats = 4500

  return {
    receiveAmount: formatSat(satsDec.toFixed(0), 8),
    bridgeFee: `${formatSat(mvcFeeSats, 8)} SPACE + ${formatSat(btcFeeSats, 8)} BTC`,
    minerFee: `~${formatSat(estMvcMinerSats, 8)} SPACE + ~${formatSat(estBtcMinerSats, 8)} BTC`,
    totalFee: `${formatSat(mvcFeeSats + estMvcMinerSats, 8)} SPACE + ${formatSat(btcFeeSats + estBtcMinerSats, 8)} BTC`,
    confirmNumber,
    btcFeeSats,
    mvcFeeSats,
  }
}

/**
 * 1:1 full arrival calculation for MRC20 Mint (raw MRC20 smallest units -> human token receiveAmount).
 */
export const calcMintMRC20Info = (
  mintRawUnits: number | string,
  assetInfo: bridgeAssetPairReturnType,
  asset: assetReqReturnType,
  quote?: BridgeFeeQuoteType,
  userBtcRate?: number
): FeeInfo => {
  const { confirmSequence, feeBtc } = assetInfo
  const maxPrecision = Math.max(0, asset.decimals - asset.trimDecimals)
  const humanDec = new Decimal(mintRawUnits)
    .div(new Decimal(10).pow(asset.decimals))
    .toDP(maxPrecision, Decimal.ROUND_DOWN)
  if (humanDec.lte(0)) {
    throw new Error('amount must be greater than 0')
  }

  const confirmNumber = confirmNumberBySeqAndAmount(0, confirmSequence, 'MRC20')
  const btcFeeSats = Number(quote?.btcFeeSats ?? 1000)
  const btcRate = Math.max(1, Math.ceil(Number(userBtcRate || quote?.btcFeeRate || feeBtc || 2)))
  const estMinerSats = 546 + Math.ceil(300 * btcRate)

  return {
    receiveAmount: humanDec.toFixed(),
    bridgeFee: `${formatSat(btcFeeSats, 8)} BTC`,
    minerFee: `~${formatSat(estMinerSats, 8)} BTC`,
    totalFee: `~${formatSat(btcFeeSats + estMinerSats, 8)} BTC`,
    confirmNumber,
    btcFeeSats,
    mvcFeeSats: 0,
  }
}

/**
 * 1:1 full arrival calculation for MRC20 Redeem (raw MVC FT units -> human token receiveAmount).
 */
export const calcRedeemMrc20Info = (
  redeemRawUnits: number | string,
  assetInfo: bridgeAssetPairReturnType,
  asset: assetReqReturnType,
  quote?: BridgeFeeQuoteType,
  userBtcRate?: number
): FeeInfo => {
  const { confirmSequence, feeBtc } = assetInfo
  const targetDecimals = Math.max(0, asset.decimals - asset.trimDecimals)
  const humanDec = new Decimal(redeemRawUnits).div(new Decimal(10).pow(targetDecimals))
  if (humanDec.lte(0)) {
    throw new Error('amount must be greater than 0')
  }

  const confirmNumber = confirmNumberBySeqAndAmount(0, confirmSequence, 'MVC')
  const mvcFeeSats = Number(quote?.mvcFeeSats ?? 50000)
  const btcFeeSats = Number(quote?.btcFeeSats ?? 2066)
  const btcRate = Math.max(1, Math.ceil(Number(userBtcRate || quote?.btcFeeRate || feeBtc || 2)))
  const estBtcMinerSats = Math.ceil(150 * btcRate)
  const estMvcMinerSats = 4500

  return {
    receiveAmount: humanDec.toFixed(),
    bridgeFee: `${formatSat(mvcFeeSats, 8)} SPACE + ${formatSat(btcFeeSats, 8)} BTC`,
    minerFee: `~${formatSat(estMvcMinerSats, 8)} SPACE + ~${formatSat(estBtcMinerSats, 8)} BTC`,
    totalFee: `${formatSat(mvcFeeSats + estMvcMinerSats, 8)} SPACE + ${formatSat(btcFeeSats + estBtcMinerSats, 8)} BTC`,
    confirmNumber,
    btcFeeSats,
    mvcFeeSats,
  }
}

export async function mintBtc(
  mintAmount: number | string,
  originTokenId: string,
  scriptType: ScriptType,
  btcWallet: BtcWallet,
  mvcWallet: MvcWallet,
  feeRate: number
) {
  const publicKey = btcWallet.getPublicKey().toString('hex')
  const publicKeySign = btcWallet.signMessage(publicKey, 'base64')
  const publicKeyReceive = mvcWallet.getPublicKey().toString('hex')
  const publicKeyReceiveSign = mvcWallet.signMessage(publicKeyReceive, 'base64')

  try {
    const createResp = await createPrepayOrderMintBtc({
      publicKey,
      originTokenId,
      publicKeySign,
      publicKeyReceive,
      publicKeyReceiveSign,
      addressType: scriptType,
      amount: String(mintAmount),
    })

    const {
      orderId,
      bridgeAddress,
      btcFeeAddress,
      btcFeeSats,
      bridgeRuleServiceAddress,
      bridgeRuleServiceMintFee,
    } = createResp

    const serviceAddress = btcFeeAddress || bridgeRuleServiceAddress
    const serviceFeeSats = Number(btcFeeSats ?? bridgeRuleServiceMintFee ?? 0)

    const outputs = [
      {
        address: bridgeAddress,
        satoshis: Number(mintAmount),
      },
    ]

    if (serviceAddress && serviceFeeSats > 0) {
      outputs.push({
        address: serviceAddress,
        satoshis: serviceFeeSats,
      })
    }

    const utxos = await getBtcUtxos(btcWallet.getAddress(), btcWallet.getScriptType() === ScriptType.P2PKH, false)
    const effectiveFeeRate = Math.max(1, Math.ceil(Number(feeRate || 2)))

    const { rawTx, txId } = btcWallet.signTx(SignType.SEND, {
      utxos,
      outputs,
      feeRate: effectiveFeeRate,
    })

    await submitPrepayOrderMintBtc({
      orderId,
      txHex: rawTx,
    })

    return { txId, recipient: bridgeAddress }
  } catch (error) {
    throw new Error(extractErrMsg(error))
  }
}

export async function mintMrc20(
  mintRawAmount: number | string,
  selectedPair: assetReqReturnType,
  scriptType: ScriptType,
  btcWallet: BtcWallet,
  mvcWallet: MvcWallet,
  feeRate: number
) {
  const publicKey = btcWallet.getPublicKey().toString('hex')
  const publicKeySign = btcWallet.signMessage(publicKey, 'base64')
  const publicKeyReceive = mvcWallet.getPublicKey().toString('hex')
  const publicKeyReceiveSign = mvcWallet.signMessage(publicKeyReceive, 'base64')

  try {
    const maxPrecision = Math.max(0, selectedPair.decimals - selectedPair.trimDecimals)
    const humanAmount = new Decimal(mintRawAmount)
      .div(new Decimal(10).pow(selectedPair.decimals))
      .toDP(maxPrecision, Decimal.ROUND_DOWN)
      .toFixed()

    const createResp = await createPrepayOrderMintMrc20({
      amount: humanAmount,
      originTokenId: selectedPair.originTokenId,
      addressType: scriptType,
      publicKey,
      publicKeySign,
      publicKeyReceive,
      publicKeyReceiveSign,
    })

    const {
      orderId,
      bridgeAddress,
      btcFeeAddress,
      btcFeeSats,
      bridgeRuleServiceAddress,
      bridgeRuleServiceMintFee,
    } = createResp

    const serviceAddress = btcFeeAddress || bridgeRuleServiceAddress
    const serviceFeeSats = Number(btcFeeSats ?? bridgeRuleServiceMintFee ?? 0)
    const effectiveFeeRate = Math.max(1, Math.ceil(Number(feeRate || 2)))

    const needRawTx = btcWallet.getScriptType() === ScriptType.P2PKH
    const utxos = await getBtcUtxos(btcWallet.getAddress(), needRawTx, false)
    const mrc20Utxos = await getMRC20Utxos(btcWallet.getAddress(), selectedPair.originTokenId, needRawTx)

    const { commitTx, revealTx } = btcWallet.signTx(SignType.MRC20_TRANSFER, {
      utxos,
      amount: humanAmount,
      flag: 'metaid',
      commitFeeRate: effectiveFeeRate,
      revealFeeRate: effectiveFeeRate,
      mrc20Utxos,
      body: JSON.stringify([
        {
          vout: 1,
          id: selectedPair.originTokenId,
          amount: humanAmount,
        },
      ]),
      revealAddr: bridgeAddress,
      service:
        serviceAddress && serviceFeeSats > 0
          ? {
              address: serviceAddress,
              satoshis: String(serviceFeeSats),
            }
          : undefined,
    })

    await submitPrepayOrderMintMrc20({
      orderId,
      txHexList: [commitTx.rawTx, revealTx.rawTx],
    })

    return { txId: revealTx.txId, recipient: bridgeAddress }
  } catch (error) {
    throw new Error(extractErrMsg(error))
  }
}

async function signDualChainRedeem(params: {
  redeemAmount: string
  selectedPair: assetReqReturnType
  bridgeAddress: string
  mvcFeeSats: number
  mvcFeeAddress: string
  btcFeeSats: number
  btcFeeAddress: string
  btcWallet: BtcWallet
  btcFeeRate: number
}): Promise<{
  txid: string
  txHexList: string[]
  mvcFeeTxHex?: string
  btcFeeTxHex?: string
}> {
  const {
    redeemAmount,
    selectedPair,
    bridgeAddress,
    mvcFeeSats,
    mvcFeeAddress,
    btcFeeSats,
    btcFeeAddress,
    btcWallet,
    btcFeeRate,
  } = params

  const tasks: TransferTask[] = []
  const needMvcFee = mvcFeeSats > 0 && Boolean(mvcFeeAddress)
  if (needMvcFee) {
    tasks.push({
      receivers: [
        {
          address: mvcFeeAddress,
          amount: String(mvcFeeSats),
          decimal: '8',
        },
      ],
    })
  }

  const targetDecimals = Math.max(0, selectedPair.decimals - selectedPair.trimDecimals)
  tasks.push({
    codehash: selectedPair.targetTokenCodeHash,
    genesis: selectedPair.targetTokenGenesis,
    receivers: [
      {
        address: bridgeAddress,
        amount: redeemAmount,
        decimal: String(targetDecimals),
      },
    ],
  })

  // 1. Local MVC signing with broadcast: false (chains SPACE fee change UTXO -> FT transfer)
  const mvcRes = await sendToken({
    broadcast: false,
    tasks,
  })
  const mvcFeeTxHex = needMvcFee ? mvcRes.res[0]?.txHex : undefined
  const ftRes = needMvcFee ? mvcRes.res[1] : mvcRes.res[0]
  if (!ftRes || !ftRes.txHex || !ftRes.txid) {
    throw new Error('Failed to build MVC FT redeem transaction')
  }
  const txHexList = ftRes.routeCheckTxHex ? [ftRes.routeCheckTxHex, ftRes.txHex] : [ftRes.txHex]

  // 2. Local BTC fee signing without broadcasting
  let btcFeeTxHex: string | undefined
  if (btcFeeSats > 0 && btcFeeAddress) {
    const needRawTx = btcWallet.getScriptType() === ScriptType.P2PKH
    const btcUtxos = await getBtcUtxos(btcWallet.getAddress(), needRawTx, false)
    const effectiveFeeRate = Math.max(1, Math.ceil(Number(btcFeeRate || 2)))
    const signedBtcFee = btcWallet.signTx(SignType.SEND, {
      utxos: btcUtxos,
      outputs: [
        {
          address: btcFeeAddress,
          satoshis: Number(btcFeeSats),
        },
      ],
      feeRate: effectiveFeeRate,
    })
    btcFeeTxHex = signedBtcFee.rawTx
  }

  return {
    txid: ftRes.txid,
    txHexList,
    mvcFeeTxHex,
    btcFeeTxHex,
  }
}

export async function redeemBtc(
  redeemAmount: number | string,
  selectedPair: assetReqReturnType,
  scriptType: ScriptType,
  btcWallet: BtcWallet,
  mvcWallet: MvcWallet,
  btcFeeRate = 2
) {
  try {
    const publicKey = mvcWallet.getPublicKey().toString('hex')
    const publicKeySign = mvcWallet.signMessage(publicKey, 'base64')
    const publicKeyReceive = btcWallet.getPublicKey().toString('hex')
    const publicKeyReceiveSign = btcWallet.signMessage(publicKeyReceive, 'base64')

    const amountStr = String(redeemAmount)
    const createResp = await createPrepayOrderRedeemBtc({
      amount: amountStr,
      originTokenId: selectedPair.originTokenId,
      addressType: scriptType,
      publicKey,
      publicKeySign,
      publicKeyReceive,
      publicKeyReceiveSign,
    })

    const {
      orderId,
      bridgeAddress,
      mvcFeeSats = 0,
      mvcFeeAddress = '',
      btcFeeSats = 0,
      btcFeeAddress = '',
    } = createResp

    const signed = await signDualChainRedeem({
      redeemAmount: amountStr,
      selectedPair,
      bridgeAddress,
      mvcFeeSats: Number(mvcFeeSats || 0),
      mvcFeeAddress,
      btcFeeSats: Number(btcFeeSats || 0),
      btcFeeAddress,
      btcWallet,
      btcFeeRate,
    })

    await submitPrepayOrderRedeemBtc({
      orderId,
      txid: signed.txid,
      txHexList: signed.txHexList,
      mvcFeeTxHex: signed.mvcFeeTxHex,
      btcFeeTxHex: signed.btcFeeTxHex,
    })

    return { txId: signed.txid, recipient: bridgeAddress }
  } catch (error) {
    throw new Error(extractErrMsg(error))
  }
}

export async function redeemMrc20(
  redeemAmount: number | string,
  selectedPair: assetReqReturnType,
  scriptType: ScriptType,
  btcWallet: BtcWallet,
  mvcWallet: MvcWallet,
  btcFeeRate = 2
) {
  try {
    const publicKey = mvcWallet.getPublicKey().toString('hex')
    const publicKeySign = mvcWallet.signMessage(publicKey, 'base64')
    const publicKeyReceive = btcWallet.getPublicKey().toString('hex')
    const publicKeyReceiveSign = btcWallet.signMessage(publicKeyReceive, 'base64')

    const amountStr = String(redeemAmount)
    const createResp = await createPrepayOrderRedeemMrc20({
      amount: amountStr,
      originTokenId: selectedPair.originTokenId,
      addressType: scriptType,
      publicKey,
      publicKeySign,
      publicKeyReceive,
      publicKeyReceiveSign,
    })

    const {
      orderId,
      bridgeAddress,
      mvcFeeSats = 0,
      mvcFeeAddress = '',
      btcFeeSats = 0,
      btcFeeAddress = '',
    } = createResp

    const signed = await signDualChainRedeem({
      redeemAmount: amountStr,
      selectedPair,
      bridgeAddress,
      mvcFeeSats: Number(mvcFeeSats || 0),
      mvcFeeAddress,
      btcFeeSats: Number(btcFeeSats || 0),
      btcFeeAddress,
      btcWallet,
      btcFeeRate,
    })

    await submitPrepayOrderRedeemMrc20({
      orderId,
      txid: signed.txid,
      txHexList: signed.txHexList,
      mvcFeeTxHex: signed.mvcFeeTxHex,
      btcFeeTxHex: signed.btcFeeTxHex,
    })

    return { txId: signed.txid, recipient: bridgeAddress }
  } catch (error) {
    throw new Error(extractErrMsg(error))
  }
}
