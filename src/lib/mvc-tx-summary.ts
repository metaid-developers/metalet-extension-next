import { Buffer } from 'buffer'
import { TxComposer, mvc } from 'meta-contract'

export interface MvcTxInputSummary {
  inputIndex: number
  satoshis?: number
  sigtype?: number
  sigtypeLabel: string
  scriptKind: 'p2pkh' | 'contract' | 'unknown'
  scriptLabel: string
  scriptBytes?: number
}

export interface MvcTxOutputSummary {
  index: number
  satoshis: number
  kind: 'p2pkh' | 'op_return' | 'contract' | 'unknown'
  address: string
  label: string
  data: string
  scriptBytes: number
}

export interface MvcTxSummary {
  version: number
  txid: string
  inputsCount: number
  outputs: MvcTxOutputSummary[]
  estimatedFee: number | null
  signingInput: MvcTxInputSummary | null
}

const KNOWN_PROTO_LABELS: Record<number, string> = {
  1: 'MetaContract FT',
  3: 'MetaContract NFT',
  104: 'MRC721 Sell (SPACE)',
  105: 'MRC721 Sell (FT)',
  106: 'MRC721 Buy Escrow',
}

const METACONTRACT_FLAG_HEX = Buffer.from('metacontract', 'ascii').toString('hex')

export function formatSigHashType(sigtype?: number): string {
  const value = sigtype || (mvc.crypto.Signature.SIGHASH_ALL | mvc.crypto.Signature.SIGHASH_FORKID)
  const base = value & 0x1f
  const parts: string[] = []
  if (base === 0x01) parts.push('ALL')
  else if (base === 0x02) parts.push('NONE')
  else if (base === 0x03) parts.push('SINGLE')
  else parts.push(`0x${base.toString(16)}`)

  if (value & 0x40) parts.push('FORKID')
  if (value & 0x80) parts.push('ANYONECANPAY')
  return `${parts.join(' | ')} (0x${value.toString(16)})`
}

function detectMetaContractProtoLabel(scriptBuf: Buffer): string | null {
  if (scriptBuf.length < 25) return null
  const hex = scriptBuf.toString('hex')
  const flagIdx = hex.lastIndexOf(METACONTRACT_FLAG_HEX)
  if (flagIdx < 8) return null
  // protoType (u32le, 4 bytes = 8 hex chars) sits immediately before "metacontract"
  const protoTypeHex = hex.slice(flagIdx - 8, flagIdx)
  if (protoTypeHex.length !== 8) return null
  const protoType = Buffer.from(protoTypeHex, 'hex').readUInt32LE(0)
  return KNOWN_PROTO_LABELS[protoType] || `MetaContract (proto ${protoType})`
}

function isOpReturnScript(script: any): boolean {
  try {
    return !!(script?.isDataOut?.() || script?.isSafeDataOut?.())
  } catch {
    return false
  }
}

function tryScriptAddress(script: any): string {
  try {
    if (isOpReturnScript(script)) return ''
    const addr = script?.toAddress?.()
    if (!addr) return ''
    const str = addr.toString()
    return str && str !== 'false' ? str : ''
  } catch {
    return ''
  }
}

function extractOpReturnPreview(script: any): string {
  try {
    const buf: Buffer = script.toBuffer()
    if (buf.length === 2 && buf[0] === 0x00 && buf[1] === 0x6a) {
      return '(padding output)'
    }
    const chunks = script?.chunks || []
    const parts = chunks
      .filter((c: any) => c.buf && c.buf.length)
      .map((c: any) => Buffer.from(c.buf).toString('utf-8'))
      .filter((s: string) => /^[\x20-\x7e\s\u4e00-\u9fa5]*$/.test(s))
    return parts.join(' | ')
  } catch {
    return ''
  }
}

export function classifyMvcScript(script: any): {
  kind: 'p2pkh' | 'op_return' | 'contract' | 'unknown'
  address: string
  label: string
  data: string
  scriptBytes: number
} {
  const buf: Buffer = script?.toBuffer?.() ?? Buffer.alloc(0)
  const scriptBytes = buf.length

  if (isOpReturnScript(script)) {
    return {
      kind: 'op_return',
      address: '',
      label: 'OP_RETURN data',
      data: extractOpReturnPreview(script),
      scriptBytes,
    }
  }

  const address = tryScriptAddress(script)
  if (address) {
    return {
      kind: 'p2pkh',
      address,
      label: `P2PKH (${address})`,
      data: '',
      scriptBytes,
    }
  }

  const protoLabel = detectMetaContractProtoLabel(buf)
  if (protoLabel) {
    return {
      kind: 'contract',
      address: '',
      label: `${protoLabel} (${scriptBytes} B)`,
      data: '',
      scriptBytes,
    }
  }

  if (scriptBytes > 100) {
    return {
      kind: 'contract',
      address: '',
      label: `Smart Contract (${scriptBytes} B)`,
      data: '',
      scriptBytes,
    }
  }

  return {
    kind: 'unknown',
    address: '',
    label: `(unrecognized script, ${scriptBytes} B)`,
    data: '',
    scriptBytes,
  }
}

export function summarizeMvcTx(input: {
  txComposer?: string
  txHex?: string
  inputIndex?: number
  satoshis?: number
  scriptHex?: string
  sigtype?: number
}): MvcTxSummary | null {
  let tx: mvc.Transaction | null = null
  try {
    if (input.txComposer) {
      tx = TxComposer.deserialize(input.txComposer).getTx()
    } else if (input.txHex) {
      tx = new mvc.Transaction(input.txHex)
    }
  } catch {
    return null
  }

  if (!tx) return null

  const outputs: MvcTxOutputSummary[] = (tx.outputs || []).map((output: any, index: number) => {
    const classified = classifyMvcScript(output.script)
    return {
      index,
      satoshis: output.satoshis,
      kind: classified.kind,
      address: classified.address,
      label: classified.label,
      data: classified.data,
      scriptBytes: classified.scriptBytes,
    }
  })

  const inputs = tx.inputs || []
  let estimatedFee: number | null = null
  if (inputs.length > 0 && inputs.every((i: any) => i.output)) {
    const totalIn = inputs.reduce((acc: number, i: any) => acc + i.output.satoshis, 0)
    const totalOut = (tx.outputs || []).reduce((acc: number, o: any) => acc + o.satoshis, 0)
    const fee = totalIn - totalOut
    if (fee >= 0) estimatedFee = fee
  }

  let signingInput: MvcTxInputSummary | null = null
  if (input.inputIndex !== undefined && Number.isInteger(input.inputIndex)) {
    let scriptKind: 'p2pkh' | 'contract' | 'unknown' = 'unknown'
    let scriptLabel = 'Unknown script'
    let scriptBytes: number | undefined

    if (input.scriptHex) {
      try {
        const script = new mvc.Script(input.scriptHex)
        const classified = classifyMvcScript(script)
        scriptBytes = classified.scriptBytes
        scriptKind = classified.kind === 'p2pkh' ? 'p2pkh' : classified.kind === 'contract' ? 'contract' : 'unknown'
        scriptLabel = classified.label
      } catch {
        scriptLabel = `Script (${Math.floor(input.scriptHex.length / 2)} B)`
      }
    }

    signingInput = {
      inputIndex: input.inputIndex,
      satoshis: input.satoshis !== undefined ? Number(input.satoshis) : undefined,
      sigtype: input.sigtype,
      sigtypeLabel: formatSigHashType(input.sigtype),
      scriptKind,
      scriptLabel,
      scriptBytes,
    }
  }

  return {
    version: tx.version,
    txid: tx.id,
    inputsCount: inputs.length,
    outputs,
    estimatedFee,
    signingInput,
  }
}
