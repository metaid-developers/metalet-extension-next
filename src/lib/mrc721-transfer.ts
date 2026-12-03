import { TxComposer, mvc } from 'meta-contract'
import { MIN_MVC_TX_VERSION, assertValidMvcTxVersion } from './crypto'
import type { MvcUtxo } from '@/queries/utxos'

export interface ParsedOutpoint {
  txid: string
  vout: number
}

export interface MvcFundingUtxo {
  txId: string
  outputIndex: number
  satoshis: number
  height: number
}

export interface BuildMvcMrc721TransferParams {
  senderWif: string
  senderAddress: string
  recipientAddress: string
  itemOutpoint: string
  itemOutputValue: number
  fundingUtxos: Array<MvcUtxo | MvcFundingUtxo>
  feeRate: number
  network?: 'mainnet' | 'testnet' | 'livenet'
}

export interface BuiltMvcMrc721TransferTx {
  rawTx: string
  txId: string
  fee: number
  outputValue: number
  spentOutpoints: string[]
  changeOutpoint: string | null
  changeSatoshis: number
}

const OUTPOINT_RE = /^([0-9a-fA-F]{64}):(\d+)$/
const BASE_TX_OVERHEAD_BYTES = 10
const P2PKH_INPUT_BYTES = 148
const P2PKH_OUTPUT_BYTES = 34
const MIN_FUNDING_UTXO_SATS = 600
const FEE_SAFETY_BUFFER_SATS = 32

export function parseOutpoint(outpoint: string): ParsedOutpoint {
  const trimmed = String(outpoint || '').trim()
  const match = OUTPOINT_RE.exec(trimmed)
  if (!match) {
    throw new Error(`Invalid MRC721 outpoint: "${outpoint}"`)
  }
  return {
    txid: match[1].toLowerCase(),
    vout: Number(match[2]),
  }
}

export function isValidMvcAddress(address: string, net: 'mainnet' | 'testnet' | 'livenet' = 'mainnet'): boolean {
  const trimmed = String(address || '').trim()
  if (!trimmed) return false
  try {
    const mvcNet = net === 'testnet' ? 'testnet' : 'livenet'
    const parsed = new mvc.Address(trimmed, mvcNet)
    return parsed.toString() === trimmed
  } catch {
    return false
  }
}

export function normalizeMvcFundingUtxos(
  utxos: Array<MvcUtxo | MvcFundingUtxo>,
  excludeOutpointKey: string
): MvcFundingUtxo[] {
  const seen = new Set<string>([excludeOutpointKey.toLowerCase()])
  const normalized: MvcFundingUtxo[] = []

  for (const raw of utxos || []) {
    const txId = String(('txId' in raw ? raw.txId : raw.txid) || '').trim().toLowerCase()
    const outputIndex = Number('outputIndex' in raw ? raw.outputIndex : raw.outIndex)
    const satoshis = Number('satoshis' in raw ? raw.satoshis : raw.value)
    const height = Number(raw.height ?? 0)

    if (!/^[0-9a-f]{64}$/.test(txId)) continue
    if (!Number.isInteger(outputIndex) || outputIndex < 0) continue
    if (!Number.isFinite(satoshis) || satoshis < MIN_FUNDING_UTXO_SATS) continue

    const key = `${txId}:${outputIndex}`
    if (seen.has(key)) continue
    seen.add(key)

    normalized.push({
      txId,
      outputIndex,
      satoshis: Math.floor(satoshis),
      height: Number.isFinite(height) ? height : 0,
    })
  }

  // Prefer confirmed UTXOs first, then larger UTXOs to minimize input count
  return normalized.sort((a, b) => {
    const aConfirmed = a.height > 0 ? 1 : 0
    const bConfirmed = b.height > 0 ? 1 : 0
    if (aConfirmed !== bConfirmed) return bConfirmed - aConfirmed
    return b.satoshis - a.satoshis
  })
}

export function selectMvcFundingUtxos(fundingUtxos: MvcFundingUtxo[], feeRate: number): MvcFundingUtxo[] {
  const selected: MvcFundingUtxo[] = []
  let totalFunding = 0

  // Start with input[0] (the MRC721 UTXO) + output[0] (recipient) + potential change output[1]
  let estimatedBytes = BASE_TX_OVERHEAD_BYTES + P2PKH_INPUT_BYTES + P2PKH_OUTPUT_BYTES * 2

  for (const utxo of fundingUtxos) {
    selected.push(utxo)
    totalFunding += utxo.satoshis
    estimatedBytes += P2PKH_INPUT_BYTES

    const requiredFee = Math.ceil(estimatedBytes * feeRate) + FEE_SAFETY_BUFFER_SATS
    if (totalFunding >= requiredFee) {
      return selected
    }
  }

  throw new Error('Insufficient SPACE balance to cover MVC network fee')
}

/**
 * Build and sign an MVC MRC721 transfer transaction (tx.version = 10).
 *
 * MRC721 ownership tracking on MVC keys on:
 *   - inputs[0]: the item's current UTXO (`itemOutpoint`, value `itemOutputValue`, may be 1 sat)
 *   - outputs[0]: P2PKH to `recipientAddress` carrying exact `itemOutputValue`
 *   - inputs[1+]: wallet SPACE funding UTXOs covering the miner fee
 *   - outputs[1] (optional): change back to `senderAddress` if above dust
 */
export function buildMvcMrc721TransferTx(params: BuildMvcMrc721TransferParams): BuiltMvcMrc721TransferTx {
  const mvcNet = params.network === 'testnet' ? 'testnet' : 'livenet'
  const senderAddress = String(params.senderAddress || '').trim()
  const recipientAddress = String(params.recipientAddress || '').trim()

  if (!isValidMvcAddress(senderAddress, mvcNet)) {
    throw new Error('Invalid sender MVC address')
  }
  if (!isValidMvcAddress(recipientAddress, mvcNet)) {
    throw new Error('Invalid recipient MVC address')
  }

  const parsedItem = parseOutpoint(params.itemOutpoint)
  const itemOutputValue = Number(params.itemOutputValue)
  if (!Number.isInteger(itemOutputValue) || itemOutputValue <= 0) {
    throw new Error(`Invalid MRC721 output value: ${params.itemOutputValue}`)
  }

  const feeRate = Number(params.feeRate)
  if (!Number.isFinite(feeRate) || feeRate <= 0) {
    throw new Error(`Invalid MVC fee rate: ${params.feeRate}`)
  }

  const privateKey = mvc.PrivateKey.fromWIF(params.senderWif)
  const senderAddressObj = new mvc.Address(senderAddress, mvcNet)
  const recipientAddressObj = new mvc.Address(recipientAddress, mvcNet)

  const itemOutpointKey = `${parsedItem.txid}:${parsedItem.vout}`
  const availableFunding = normalizeMvcFundingUtxos(params.fundingUtxos, itemOutpointKey)
  const pickedFunding = selectMvcFundingUtxos(availableFunding, feeRate)

  const txComposer = new TxComposer()
  txComposer.tx.version = MIN_MVC_TX_VERSION

  // Input 0: MRC721 item UTXO
  txComposer.appendP2PKHInput({
    address: senderAddressObj,
    txId: parsedItem.txid,
    outputIndex: parsedItem.vout,
    satoshis: itemOutputValue,
  })

  // Inputs 1+: SPACE fee funding UTXOs
  for (const utxo of pickedFunding) {
    txComposer.appendP2PKHInput({
      address: senderAddressObj,
      txId: utxo.txId,
      outputIndex: utxo.outputIndex,
      satoshis: utxo.satoshis,
    })
  }

  // Output 0: recipient receives exact itemOutputValue
  txComposer.appendP2PKHOutput({
    address: recipientAddressObj,
    satoshis: itemOutputValue,
  })

  // Output 1 (optional): change back to sender
  const changeIndex = txComposer.appendChangeOutput(senderAddressObj, feeRate)

  assertValidMvcTxVersion(txComposer.tx)

  for (let i = 0; i < txComposer.tx.inputs.length; i += 1) {
    txComposer.unlockP2PKHInput(privateKey, i)
  }

  const tx = txComposer.tx
  const totalIn = itemOutputValue + pickedFunding.reduce((sum, u) => sum + u.satoshis, 0)
  const totalOut = tx.outputs.reduce((sum, out) => sum + out.satoshis, 0)
  const fee = totalIn - totalOut
  if (fee < 0) {
    throw new Error('Transaction fee calculation failed: negative fee')
  }

  const txId = tx.id
  const rawTx = txComposer.getRawHex()
  const changeSatoshis = changeIndex >= 0 ? tx.outputs[changeIndex].satoshis : 0

  return {
    rawTx,
    txId,
    fee,
    outputValue: itemOutputValue,
    spentOutpoints: [itemOutpointKey, ...pickedFunding.map((u) => `${u.txId}:${u.outputIndex}`)],
    changeOutpoint: changeIndex >= 0 ? `${txId}:${changeIndex}` : null,
    changeSatoshis,
  }
}
