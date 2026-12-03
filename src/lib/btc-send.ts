import Decimal from 'decimal.js'
import * as bitcoin from 'bitcoinjs-lib'
import * as ecc from '@bitcoinerlab/secp256k1'
import { Buffer } from 'buffer'
import { ScriptType, SignType, type BtcWallet } from '@metalet/utxo-wallet-service'
import type { UTXO } from '@/queries/utxos'

let eccInitialized = false
function ensureEccLib() {
  if (!eccInitialized) {
    bitcoin.initEccLib(ecc)
    eccInitialized = true
  }
}

// <1000 sat UTXOs may carry MRC20 / BRC20 / MetaID PIN inscriptions (commonly 546 sat).
export const MIN_SPENDABLE_BTC_UTXO_SATS = 1000
export const MIN_BTC_SEND_AMOUNT_SATS = 1000
export const MIN_SAFE_CHANGE_SATS = 1000

// Largest standard output size (P2TR / P2WSH: 8 + 1 + 34 = 43 bytes) used when recipient is empty/unknown.
export const DEFAULT_FALLBACK_OUTPUT_BYTES = 43

export interface SpendableBtcUtxoCandidate {
  txId: string
  outputIndex: number
  satoshis: number
  confirmed?: boolean
  rawTx?: string
  inscriptions?: unknown
  mrc20s?: unknown
  runes?: unknown
  atomicals?: unknown
  pins?: unknown
  isInscription?: boolean
  hasInscription?: boolean
  isProtected?: boolean
}

export function outpointKey(txId: string, outputIndex: number): string {
  return `${txId}:${outputIndex}`
}

function hasNonEmptyMarker(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 && trimmed !== '[]' && trimmed !== 'null' && trimmed !== '{}'
  }
  if (typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).length > 0
  }
  return Boolean(value)
}

export function hasProtectedAssetMarker(utxo: SpendableBtcUtxoCandidate): boolean {
  return (
    hasNonEmptyMarker(utxo.inscriptions) ||
    hasNonEmptyMarker(utxo.mrc20s) ||
    hasNonEmptyMarker(utxo.runes) ||
    hasNonEmptyMarker(utxo.atomicals) ||
    hasNonEmptyMarker(utxo.pins) ||
    utxo.isInscription === true ||
    utxo.hasInscription === true ||
    utxo.isProtected === true
  )
}

export function isSpendableBtcUtxo(
  utxo: SpendableBtcUtxoCandidate,
  protectedOutpoints?: ReadonlySet<string>
): boolean {
  if (!utxo || typeof utxo.txId !== 'string' || utxo.txId.length === 0) return false
  if (!Number.isInteger(utxo.outputIndex) || utxo.outputIndex < 0) return false
  if (!Number.isFinite(utxo.satoshis) || !Number.isInteger(utxo.satoshis)) return false
  if (utxo.satoshis < MIN_SPENDABLE_BTC_UTXO_SATS) return false
  if (hasProtectedAssetMarker(utxo)) return false
  if (protectedOutpoints && protectedOutpoints.has(outpointKey(utxo.txId, utxo.outputIndex))) {
    return false
  }
  return true
}

export function filterSpendableBtcUtxos<T extends SpendableBtcUtxoCandidate>(
  utxos: T[],
  protectedOutpoints?: ReadonlySet<string>
): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const utxo of utxos) {
    if (!isSpendableBtcUtxo(utxo, protectedOutpoints)) continue
    const key = outpointKey(utxo.txId, utxo.outputIndex)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(utxo)
  }
  return result
}

function varintSize(n: number): number {
  if (n < 0xfd) return 1
  if (n <= 0xffff) return 3
  if (n <= 0xffffffff) return 5
  return 9
}

// BIP141 weight units per input using upper-bound canonical low-S signature sizes
// (72-byte DER ECDSA sig + sighash for P2PKH/P2SH-P2WPKH/P2WPKH; exact 64-byte Schnorr sig for P2TR).
export function getInputWeight(scriptType: ScriptType): number {
  switch (scriptType) {
    case ScriptType.P2PKH:
      // 32 + 4 + 1 + (1 + 72 + 1 + 33) + 4 = 148 non-witness bytes -> 592 WU
      return 592
    case ScriptType.P2SH_P2WPKH:
      // Non-witness: 32 + 4 + 1 + 23 + 4 = 64 bytes -> 256 WU
      // Witness: 1 + 1 + 72 + 1 + 33 = 108 WU
      return 364
    case ScriptType.P2WPKH:
      // Non-witness: 32 + 4 + 1 + 4 = 41 bytes -> 164 WU
      // Witness: 1 + 1 + 72 + 1 + 33 = 108 WU
      return 272
    case ScriptType.P2TR:
      // Non-witness: 32 + 4 + 1 + 4 = 41 bytes -> 164 WU
      // Witness: 1 + 1 + 64 = 66 WU
      return 230
    default:
      return 592
  }
}

export function getScriptTypeOutputBytes(scriptType: ScriptType): number {
  switch (scriptType) {
    case ScriptType.P2PKH:
      return 34 // 8 + 1 + 25
    case ScriptType.P2SH_P2WPKH:
      return 32 // 8 + 1 + 23
    case ScriptType.P2WPKH:
      return 31 // 8 + 1 + 22
    case ScriptType.P2TR:
      return 43 // 8 + 1 + 34
    default:
      return DEFAULT_FALLBACK_OUTPUT_BYTES
  }
}

export function getRecipientOutputBytes(recipientAddress?: string, network?: bitcoin.Network): number {
  const trimmed = recipientAddress?.trim()
  if (!trimmed) {
    return DEFAULT_FALLBACK_OUTPUT_BYTES
  }
  ensureEccLib()
  try {
    const script = bitcoin.address.toOutputScript(trimmed, network)
    return 8 + varintSize(script.length) + script.length
  } catch {
    return DEFAULT_FALLBACK_OUTPUT_BYTES
  }
}

export function estimateBtcTxVSize({
  scriptType,
  inputCount,
  outputBytesList,
}: {
  scriptType: ScriptType
  inputCount: number
  outputBytesList: number[]
}): number {
  if (inputCount <= 0 || outputBytesList.length <= 0) return 0
  const hasWitness = scriptType !== ScriptType.P2PKH
  const baseBytes = 4 + varintSize(inputCount) + varintSize(outputBytesList.length) + 4
  const headerWeight = baseBytes * 4 + (hasWitness ? 2 : 0)
  const inputsWeight = inputCount * getInputWeight(scriptType)
  const outputsWeight = outputBytesList.reduce((acc, bytes) => acc + bytes * 4, 0)
  return Math.ceil((headerWeight + inputsWeight + outputsWeight) / 4)
}

export function calculateBtcFee(vSize: number, feeRate: number): number {
  if (!Number.isFinite(vSize) || vSize <= 0 || !Number.isFinite(feeRate) || feeRate <= 0) {
    return 0
  }
  return new Decimal(vSize).mul(feeRate).ceil().toNumber()
}

export interface MaxSendableBtcResult<T extends SpendableBtcUtxoCandidate = UTXO> {
  maxSendableSats: number
  estimatedFeeSats: number
  estimatedVSize: number
  spendableTotalSats: number
  selectedUtxos: T[]
  excludedUneconomicalCount: number
}

export function calculateMaxSendableBtc<T extends SpendableBtcUtxoCandidate = UTXO>({
  utxos,
  scriptType,
  feeRate,
  recipientAddress,
  network,
  protectedOutpoints,
}: {
  utxos: T[]
  scriptType: ScriptType
  feeRate: number
  recipientAddress?: string
  network?: bitcoin.Network
  protectedOutpoints?: ReadonlySet<string>
}): MaxSendableBtcResult<T> {
  const safeUtxos = filterSpendableBtcUtxos(utxos, protectedOutpoints)
  const spendableTotalSats = safeUtxos.reduce((acc, u) => acc + u.satoshis, 0)

  if (safeUtxos.length === 0 || !Number.isFinite(feeRate) || feeRate <= 0) {
    return {
      maxSendableSats: 0,
      estimatedFeeSats: 0,
      estimatedVSize: 0,
      spendableTotalSats,
      selectedUtxos: [],
      excludedUneconomicalCount: 0,
    }
  }

  // Sort descending by satoshis (confirmed first on tie) so prefix k maximizes net = sum - fee.
  const sorted = [...safeUtxos].sort((a, b) => {
    if (b.satoshis !== a.satoshis) return b.satoshis - a.satoshis
    return Number(Boolean(b.confirmed)) - Number(Boolean(a.confirmed))
  })

  const recipientOutputBytes = getRecipientOutputBytes(recipientAddress, network)

  let runningTotal = 0
  let bestNet = -Infinity
  let bestK = 0
  let bestFee = 0
  let bestVSize = 0

  for (let k = 1; k <= sorted.length; k++) {
    runningTotal += sorted[k - 1].satoshis
    const vSize = estimateBtcTxVSize({
      scriptType,
      inputCount: k,
      outputBytesList: [recipientOutputBytes],
    })
    const fee = calculateBtcFee(vSize, feeRate)
    const net = runningTotal - fee

    // On ties, prefer larger k so zero-marginal-cost UTXOs are swept cleanly.
    if (net >= bestNet) {
      bestNet = net
      bestK = k
      bestFee = fee
      bestVSize = vSize
    }
  }

  if (bestNet < MIN_BTC_SEND_AMOUNT_SATS) {
    return {
      maxSendableSats: 0,
      estimatedFeeSats: bestFee,
      estimatedVSize: bestVSize,
      spendableTotalSats,
      selectedUtxos: [],
      excludedUneconomicalCount: sorted.length,
    }
  }

  return {
    maxSendableSats: bestNet,
    estimatedFeeSats: bestFee,
    estimatedVSize: bestVSize,
    spendableTotalSats,
    selectedUtxos: sorted.slice(0, bestK),
    excludedUneconomicalCount: sorted.length - bestK,
  }
}

export function formatSatsToBtcString(sats: number): string {
  if (!Number.isFinite(sats) || sats <= 0) return '0'
  return new Decimal(sats).div(1e8).toFixed()
}

export interface BtcUtxoSelectionResult<T extends SpendableBtcUtxoCandidate = UTXO> {
  selectedUtxos: T[]
  totalInputSats: number
  estimatedFeeSats: number
  changeSats: number
  hasChange: boolean
}

export function selectBtcUtxosForSend<T extends SpendableBtcUtxoCandidate = UTXO>({
  utxos,
  amountSats,
  scriptType,
  feeRate,
  recipientAddress,
  network,
  protectedOutpoints,
}: {
  utxos: T[]
  amountSats: number
  scriptType: ScriptType
  feeRate: number
  recipientAddress: string
  network?: bitcoin.Network
  protectedOutpoints?: ReadonlySet<string>
}): BtcUtxoSelectionResult<T> {
  if (!Number.isInteger(amountSats) || amountSats < MIN_BTC_SEND_AMOUNT_SATS) {
    throw new Error(`Minimum amount is ${formatSatsToBtcString(MIN_BTC_SEND_AMOUNT_SATS)} BTC (${MIN_BTC_SEND_AMOUNT_SATS} sats).`)
  }
  if (!Number.isFinite(feeRate) || feeRate <= 0) {
    throw new Error('Invalid fee rate.')
  }

  const safeUtxos = filterSpendableBtcUtxos(utxos, protectedOutpoints)
  if (safeUtxos.length === 0) {
    throw new Error('Insufficient funds')
  }

  const maxResult = calculateMaxSendableBtc({
    utxos: safeUtxos,
    scriptType,
    feeRate,
    recipientAddress,
    network,
  })

  if (amountSats > maxResult.maxSendableSats) {
    throw new Error('Insufficient funds')
  }

  // Exact max sweep: use the exact optimal UTXO set with no change output.
  if (amountSats === maxResult.maxSendableSats) {
    const totalInputSats = maxResult.selectedUtxos.reduce((acc, u) => acc + u.satoshis, 0)
    return {
      selectedUtxos: maxResult.selectedUtxos,
      totalInputSats,
      estimatedFeeSats: totalInputSats - amountSats,
      changeSats: 0,
      hasChange: false,
    }
  }

  const recipientOutputBytes = getRecipientOutputBytes(recipientAddress, network)
  const changeOutputBytes = getScriptTypeOutputBytes(scriptType)
  const inputVBytes = getInputWeight(scriptType) / 4
  const marginalInputCost = new Decimal(inputVBytes).mul(feeRate).ceil().toNumber()

  const tryOrderedSelection = (ordered: T[]): BtcUtxoSelectionResult<T> | null => {
    const selected: T[] = []
    let total = 0
    let bestNoChange: BtcUtxoSelectionResult<T> | null = null

    for (let i = 0; i < ordered.length; i++) {
      selected.push(ordered[i])
      total += ordered[i].satoshis

      const vSizeWithChange = estimateBtcTxVSize({
        scriptType,
        inputCount: selected.length,
        outputBytesList: [recipientOutputBytes, changeOutputBytes],
      })
      const feeWithChange = calculateBtcFee(vSizeWithChange, feeRate)
      const change = total - amountSats - feeWithChange

      if (change >= MIN_SAFE_CHANGE_SATS) {
        const withChangeResult: BtcUtxoSelectionResult<T> = {
          selectedUtxos: [...selected],
          totalInputSats: total,
          estimatedFeeSats: feeWithChange,
          changeSats: change,
          hasChange: true,
        }
        if (bestNoChange && bestNoChange.estimatedFeeSats <= withChangeResult.estimatedFeeSats) {
          return bestNoChange
        }
        return withChangeResult
      }

      const vSizeNoChange = estimateBtcTxVSize({
        scriptType,
        inputCount: selected.length,
        outputBytesList: [recipientOutputBytes],
      })
      const feeNoChange = calculateBtcFee(vSizeNoChange, feeRate)
      if (total >= amountSats + feeNoChange) {
        const noChangeFee = total - amountSats
        if (!bestNoChange || noChangeFee < bestNoChange.estimatedFeeSats) {
          bestNoChange = {
            selectedUtxos: [...selected],
            totalInputSats: total,
            estimatedFeeSats: noChangeFee,
            changeSats: 0,
            hasChange: false,
          }
        }
      }
    }

    return bestNoChange
  }

  // Prefer confirmed economical UTXOs (largest first to minimize input count and fees).
  const economical = safeUtxos.filter((u) => u.satoshis > marginalInputCost)
  const pool = economical.length > 0 ? economical : maxResult.selectedUtxos

  const confirmedFirst = [...pool].sort((a, b) => {
    if (Boolean(a.confirmed) !== Boolean(b.confirmed)) {
      return a.confirmed ? -1 : 1
    }
    return b.satoshis - a.satoshis
  })

  const firstAttempt = tryOrderedSelection(confirmedFirst)
  if (firstAttempt) return firstAttempt

  // Fallback to strictly descending order across maxResult.selectedUtxos (guaranteed feasible).
  const valueDesc = [...maxResult.selectedUtxos].sort((a, b) => b.satoshis - a.satoshis)
  const fallbackAttempt = tryOrderedSelection(valueDesc)
  if (fallbackAttempt) return fallbackAttempt

  throw new Error('Insufficient funds')
}

export interface SignedBtcSendTx {
  txId: string
  rawTx: string
  fee: number
  vSize: number
  txInputs: Array<{ address: string; value: number }>
  txOutputs: Array<{ address: string; value: number }>
}

function createPsbtInputForWallet(wallet: BtcWallet, utxo: UTXO) {
  const scriptType = wallet.getScriptType()
  const payment = wallet.getPayment()
  const input: Parameters<bitcoin.Psbt['addInput']>[0] = {
    hash: utxo.txId,
    index: utxo.outputIndex,
  }

  if (scriptType === ScriptType.P2WPKH || scriptType === ScriptType.P2SH_P2WPKH) {
    if (!payment.output) {
      throw new Error('Wallet payment output script is missing.')
    }
    input.witnessUtxo = {
      script: Buffer.from(payment.output),
      value: utxo.satoshis,
    }
  }

  if (scriptType === ScriptType.P2SH_P2WPKH) {
    if (!payment.redeem?.output) {
      throw new Error('Wallet redeem script is missing.')
    }
    input.redeemScript = Buffer.from(payment.redeem.output)
  }

  if (scriptType === ScriptType.P2TR) {
    if (!payment.output) {
      throw new Error('Wallet taproot output script is missing.')
    }
    input.witnessUtxo = {
      script: Buffer.from(payment.output),
      value: utxo.satoshis,
    }
    input.tapInternalKey = Buffer.from(wallet.getPublicKey()).subarray(1)
  }

  if (scriptType === ScriptType.P2PKH) {
    if (!utxo.rawTx) {
      throw new Error(`Legacy transactions require passing rawTx to the UTXO. The UTXO with id ${utxo.txId} is missing rawTx.`)
    }
    input.nonWitnessUtxo = bitcoin.Transaction.fromHex(utxo.rawTx).toBuffer()
  }

  return input
}

function signBtcPsbt({
  wallet,
  selectedUtxos,
  recipient,
  amountSats,
  changeSats,
}: {
  wallet: BtcWallet
  selectedUtxos: UTXO[]
  recipient: string
  amountSats: number
  changeSats: number
}) {
  ensureEccLib()
  const network = wallet.getNetwork()
  const psbt = new bitcoin.Psbt({ network })

  for (const utxo of selectedUtxos) {
    psbt.addInput(createPsbtInputForWallet(wallet, utxo))
  }

  psbt.addOutput({
    address: recipient,
    value: amountSats,
  })

  if (changeSats >= MIN_SAFE_CHANGE_SATS) {
    psbt.addOutput({
      address: wallet.getAddress(),
      value: changeSats,
    })
  }

  const signed = wallet.signTx(SignType.SIGN_PSBT, {
    psbtHex: psbt.toHex(),
    autoFinalized: true,
  })
  const tx = bitcoin.Transaction.fromHex(signed.rawTx)

  return { psbt, tx }
}

export function buildAndSignBtcSendTx({
  wallet,
  utxos,
  recipient,
  amountSats,
  feeRate,
  protectedOutpoints,
}: {
  wallet: BtcWallet
  utxos: UTXO[]
  recipient: string
  amountSats: number
  feeRate: number
  protectedOutpoints?: ReadonlySet<string>
}): SignedBtcSendTx {
  ensureEccLib()
  const trimmedRecipient = recipient.trim()
  const network = wallet.getNetwork()

  // Validate recipient address before signing.
  try {
    bitcoin.address.toOutputScript(trimmedRecipient, network)
  } catch {
    throw new Error('Invalid recipient BTC address.')
  }

  const selection = selectBtcUtxosForSend({
    utxos,
    amountSats,
    scriptType: wallet.getScriptType(),
    feeRate,
    recipientAddress: trimmedRecipient,
    network,
    protectedOutpoints,
  })

  const { selectedUtxos, totalInputSats } = selection

  let finalSigned = signBtcPsbt({
    wallet,
    selectedUtxos,
    recipient: trimmedRecipient,
    amountSats,
    changeSats: selection.hasChange ? selection.changeSats : 0,
  })

  if (selection.hasChange) {
    const actualVSize1 = finalSigned.tx.virtualSize()
    const exactFee1 = calculateBtcFee(actualVSize1, feeRate)
    const exactChange1 = totalInputSats - amountSats - exactFee1

    if (exactChange1 >= MIN_SAFE_CHANGE_SATS && exactChange1 > selection.changeSats) {
      const refined = signBtcPsbt({
        wallet,
        selectedUtxos,
        recipient: trimmedRecipient,
        amountSats,
        changeSats: exactChange1,
      })
      const requiredFee2 = calculateBtcFee(refined.tx.virtualSize(), feeRate)
      if (totalInputSats - amountSats - exactChange1 >= requiredFee2) {
        finalSigned = refined
      }
    } else if (exactChange1 < MIN_SAFE_CHANGE_SATS) {
      finalSigned = signBtcPsbt({
        wallet,
        selectedUtxos,
        recipient: trimmedRecipient,
        amountSats,
        changeSats: 0,
      })
    }
  }

  const finalTx = finalSigned.tx
  const totalOut = finalTx.outs.reduce((acc, out) => acc + Number(out.value), 0)
  const finalFee = totalInputSats - totalOut
  const finalVSize = finalTx.virtualSize()
  const requiredMinFee = calculateBtcFee(finalVSize, feeRate)

  if (finalFee < requiredMinFee) {
    throw new Error('Insufficient funds')
  }

  return {
    txId: finalTx.getId(),
    rawTx: finalTx.toHex(),
    fee: finalFee,
    vSize: finalVSize,
    txInputs: selectedUtxos.map((u) => ({
      address: wallet.getAddress(),
      value: u.satoshis,
    })),
    txOutputs: finalSigned.psbt.txOutputs.map((out) => ({
      address: out.address || '',
      value: Number(out.value),
    })),
  }
}
