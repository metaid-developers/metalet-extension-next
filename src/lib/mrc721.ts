import { Chain } from '@metalet/utxo-wallet-service'
import { network } from './network'

export type MRC721Chain = Chain.BTC | Chain.MVC

export interface MRC721Collection {
  collectionName: string
  name: string
  totalSupply: number
  royaltyRate: number
  desc: string
  website: string
  cover: string
  metadata: string
  pinId: string
  address: string
  metaId: string
  createTime: number
  totalNum: number
  ownNum?: number
  chain: MRC721Chain
}

export interface MRC721Item {
  collectionPinId: string
  collectionName: string
  itemPinId: string
  itemPinNumber: number
  descPinId: string
  name: string
  desc: string
  cover: string
  metaData: string
  createTime: number
  address: string
  content: string
  metaId: string
  descadded: boolean
  contentType: string
  contentTypeDetect: string
  contentString: string
  outpoint: string
  outValue: number
  chain: MRC721Chain
  popLv: number
  confirmed?: boolean
  burned?: boolean
  genesisTx?: string
  transferCount?: number
  creatorName?: string
  creatorAvatar?: string
  activeListing?: Record<string, any> | null
  activeContractListing?: Record<string, any> | null
}

const METAFILE_PIN_ID_RE = /^([0-9a-f]{64}i\d+)(?:\.[a-z0-9]{1,8})?$/i

export const MVC_MRC721_API_HOST = 'https://so.metaid.io'
export const METAFILE_INDEXER_BASE = 'https://file.metaid.io/metafile-indexer/api/v1/files'

export function normalizeMrc721Chain(chain?: string | Chain | null, fallback: MRC721Chain = Chain.BTC): MRC721Chain {
  const lower = String(chain || '').trim().toLowerCase()
  if (lower === 'mvc') return Chain.MVC
  if (lower === 'btc') return Chain.BTC
  return fallback
}

/**
 * Extract canonical pinId (`<64-hex>i<index>`) from a `metafile://...` or `/content/...` URI,
 * stripping any trailing file extension (e.g. `.jpg`, `.png`) and query/hash fragments.
 */
export function extractMetafilePinId(metafile?: string | null): string | null {
  if (!metafile) return null
  const trimmed = String(metafile).trim()
  if (!trimmed) return null

  let body = ''
  if (trimmed.startsWith('metafile://')) {
    body = trimmed.slice('metafile://'.length)
  } else if (trimmed.startsWith('/content/')) {
    body = trimmed.slice('/content/'.length)
  } else {
    return null
  }

  const withoutQuery = body.split(/[?#]/)[0].trim()
  const pinMatch = withoutQuery.match(METAFILE_PIN_ID_RE)
  if (pinMatch) {
    return pinMatch[1]
  }
  return withoutQuery || null
}

/**
 * Return ordered artwork URL candidates with CDN fallback.
 * MVC metafile PINs are indexed on `file.metaid.io` (whereas `man.metaid.io/content/<pinId>`
 * often returns 404 for MVC covers).
 */
export function getMetaFileUrlCandidates(
  metafile?: string | null,
  options?: { chain?: string | Chain; net?: string }
): string[] {
  if (!metafile) return []
  const trimmed = String(metafile).trim()
  if (!trimmed) return []

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) {
    return [trimmed]
  }

  const net = options?.net ?? network.value
  const isTestnet = net === 'testnet'
  const manHost = `https://man${isTestnet ? '-test' : ''}.metaid.io`
  const chainLower = String(options?.chain || '').trim().toLowerCase()
  const pinId = extractMetafilePinId(trimmed)

  const candidates: string[] = []
  const push = (url?: string) => {
    if (url && !candidates.includes(url)) {
      candidates.push(url)
    }
  }

  if (pinId) {
    if (isTestnet) {
      push(`${manHost}/content/${pinId}`)
      push(`${METAFILE_INDEXER_BASE}/content/${pinId}`)
    } else if (chainLower === 'btc') {
      push(`${manHost}/content/${pinId}`)
      push(`${METAFILE_INDEXER_BASE}/accelerate/content/${pinId}`)
      push(`${METAFILE_INDEXER_BASE}/content/${pinId}`)
    } else {
      push(`${METAFILE_INDEXER_BASE}/accelerate/content/${pinId}`)
      push(`${METAFILE_INDEXER_BASE}/content/${pinId}`)
      push(`${manHost}/content/${pinId}`)
    }
    return candidates
  }

  if (trimmed.startsWith('/content')) {
    push(`${manHost}${trimmed}`)
    return candidates
  }

  push(trimmed)
  return candidates
}

export function getMetaFileUrl(metafile: string, options?: { chain?: string | Chain; net?: string }): string {
  return getMetaFileUrlCandidates(metafile, options)[0] || ''
}

export function resolveMrc721ItemCoverCandidates(
  item?: Partial<Pick<MRC721Item, 'cover' | 'content' | 'contentString' | 'chain'>> | null,
  options?: { net?: string }
): string[] {
  if (!item) return []
  const chain = item.chain
  const candidates: string[] = []
  const pushAll = (urls: string[]) => {
    for (const url of urls) {
      if (url && !candidates.includes(url)) {
        candidates.push(url)
      }
    }
  }

  if (item.cover) {
    pushAll(getMetaFileUrlCandidates(item.cover, { chain, net: options?.net }))
  }

  if (item.contentString) {
    const raw = item.contentString.trim()
    if (raw.startsWith('metafile://') || raw.startsWith('/content/') || /^https?:\/\//i.test(raw)) {
      pushAll(getMetaFileUrlCandidates(raw, { chain, net: options?.net }))
    } else if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw)
        const attach = parsed?.attachment?.[0]?.content || parsed?.cover || parsed?.icon
        if (typeof attach === 'string' && attach) {
          pushAll(getMetaFileUrlCandidates(attach, { chain, net: options?.net }))
        }
      } catch {
        // Ignore non-JSON contentString
      }
    }
  }

  if (item.content) {
    const rawContent = item.content.trim()
    if (rawContent.startsWith('metafile://') || rawContent.startsWith('/content/') || /^https?:\/\//i.test(rawContent)) {
      pushAll(getMetaFileUrlCandidates(rawContent, { chain, net: options?.net }))
    } else if (typeof atob === 'function') {
      try {
        const decoded = atob(rawContent).trim()
        if (decoded.startsWith('metafile://') || decoded.startsWith('/content/') || /^https?:\/\//i.test(decoded)) {
          pushAll(getMetaFileUrlCandidates(decoded, { chain, net: options?.net }))
        }
      } catch {
        // Ignore non-base64 content
      }
    }
  }

  return candidates
}

function toFiniteNumber(val: unknown, fallback = 0): number {
  const n = Number(val)
  return Number.isFinite(n) ? n : fallback
}

export function normalizeMvcMrc721Collection(raw: Record<string, any>): MRC721Collection {
  const collectionName = String(raw.collectionName ?? raw.collectionname ?? raw.name ?? '').trim()
  const name = String(raw.name ?? raw.caDisplayTitle ?? collectionName).trim()
  const metadata =
    typeof raw.metadata === 'string'
      ? raw.metadata
      : typeof raw.metaData === 'string'
        ? raw.metaData
        : raw.metadata
          ? JSON.stringify(raw.metadata)
          : ''

  return {
    pinId: String(raw.pinid ?? raw.pinId ?? '').trim(),
    collectionName: collectionName || name,
    name: name || collectionName,
    totalSupply: toFiniteNumber(raw.totalSupply ?? raw.totalsupply, 0),
    royaltyRate: toFiniteNumber(raw.royaltyRate ?? raw.royaltyrate, 0),
    desc: String(raw.desc ?? ''),
    website: String(raw.website ?? ''),
    cover: String(raw.cover ?? ''),
    metadata,
    address: String(raw.address ?? raw.createAddress ?? '').trim(),
    metaId: String(raw.metaid ?? raw.createMetaId ?? raw.metaId ?? '').trim(),
    createTime: toFiniteNumber(raw.createTime ?? raw.createtime, 0),
    totalNum: toFiniteNumber(raw.totalnum ?? raw.mintedCount ?? raw.totalNum, 0),
    ownNum: raw.ownnum !== undefined ? toFiniteNumber(raw.ownnum, 0) : undefined,
    chain: Chain.MVC,
  }
}

export function normalizeMvcMrc721Item(raw: Record<string, any>): MRC721Item {
  const rawNumber = raw.itemPinNumber ?? raw.number
  const itemPinNumber = rawNumber !== undefined && rawNumber !== null ? toFiniteNumber(rawNumber, -1) : -1
  const outpoint = String(raw.output ?? raw.txOutput ?? raw.outpoint ?? '').trim()
  const outValue = toFiniteNumber(raw.outputValue ?? raw.txValue ?? raw.outValue, 0)
  const itemPinId = String(raw.itemPinId ?? raw.pinId ?? raw.pinid ?? '').trim()
  const genesisTx = String(raw.genesisTx ?? '').trim() || itemPinId.replace(/i\d+$/i, '')

  return {
    collectionPinId: String(raw.collectionPinId ?? '').trim(),
    collectionName: String(raw.collectionName ?? '').trim(),
    itemPinId,
    itemPinNumber,
    descPinId: String(raw.descPinId ?? '').trim(),
    name: String(raw.name ?? '').trim(),
    desc: String(raw.desc ?? ''),
    cover: String(raw.cover ?? ''),
    metaData:
      typeof raw.metaData === 'string'
        ? raw.metaData
        : typeof raw.metadata === 'string'
          ? raw.metadata
          : raw.metadata
            ? JSON.stringify(raw.metadata)
            : '',
    createTime: toFiniteNumber(raw.createTime, 0),
    address: String(raw.ownerAddress ?? raw.address ?? '').trim(),
    content: String(raw.content ?? ''),
    metaId: String(raw.ownerMetaId ?? raw.metaId ?? '').trim(),
    descadded: Boolean(raw.descadded ?? raw.descConfirmed),
    contentType: String(raw.contentType ?? ''),
    contentTypeDetect: String(raw.contentTypeDetect ?? ''),
    contentString: String(raw.contentString ?? raw.contentSummary ?? ''),
    outpoint,
    outValue,
    chain: Chain.MVC,
    popLv: toFiniteNumber(raw.popLv, 0),
    confirmed: raw.confirmed !== undefined ? Boolean(raw.confirmed) : true,
    burned: Boolean(raw.burned),
    genesisTx,
    transferCount: raw.transferCount !== undefined ? toFiniteNumber(raw.transferCount, 0) : undefined,
    creatorName: String(raw.ownerProfile?.name ?? raw.creatorProfile?.name ?? '').trim() || undefined,
    creatorAvatar: String(raw.ownerProfile?.avatar ?? raw.creatorProfile?.avatar ?? '').trim() || undefined,
    activeListing: raw.activeListing ?? null,
    activeContractListing: raw.activeContractListing ?? null,
  }
}

export function normalizeBtcMrc721Collection(raw: Record<string, any>): MRC721Collection {
  return {
    collectionName: String(raw.collectionName ?? raw.name ?? ''),
    name: String(raw.name ?? raw.collectionName ?? ''),
    totalSupply: toFiniteNumber(raw.totalSupply, 0),
    royaltyRate: toFiniteNumber(raw.royaltyRate, 0),
    desc: String(raw.desc ?? ''),
    website: String(raw.website ?? ''),
    cover: String(raw.cover ?? ''),
    metadata: typeof raw.metadata === 'string' ? raw.metadata : '',
    pinId: String(raw.pinId ?? raw.pinid ?? ''),
    address: String(raw.address ?? ''),
    metaId: String(raw.metaId ?? raw.metaid ?? ''),
    createTime: toFiniteNumber(raw.createTime, 0),
    totalNum: toFiniteNumber(raw.totalNum ?? raw.totalnum, 0),
    ownNum: raw.ownNum !== undefined ? toFiniteNumber(raw.ownNum, 0) : undefined,
    chain: normalizeMrc721Chain(raw.chain ?? raw.chainName, Chain.BTC),
  }
}

export function normalizeBtcMrc721Item(raw: Record<string, any>): MRC721Item {
  const itemPinId = String(raw.itemPinId ?? raw.pinId ?? '')
  return {
    collectionPinId: String(raw.collectionPinId ?? ''),
    collectionName: String(raw.collectionName ?? ''),
    itemPinId,
    itemPinNumber: raw.itemPinNumber !== undefined ? toFiniteNumber(raw.itemPinNumber, -1) : -1,
    descPinId: String(raw.descPinId ?? ''),
    name: String(raw.name ?? ''),
    desc: String(raw.desc ?? ''),
    cover: String(raw.cover ?? ''),
    metaData: typeof raw.metaData === 'string' ? raw.metaData : '',
    createTime: toFiniteNumber(raw.createTime, 0),
    address: String(raw.address ?? ''),
    content: String(raw.content ?? ''),
    metaId: String(raw.metaId ?? ''),
    descadded: Boolean(raw.descadded),
    contentType: String(raw.contentType ?? ''),
    contentTypeDetect: String(raw.contentTypeDetect ?? ''),
    contentString: String(raw.contentString ?? ''),
    outpoint: String(raw.outpoint ?? raw.output ?? ''),
    outValue: toFiniteNumber(raw.outValue ?? raw.outputValue, 0),
    chain: normalizeMrc721Chain(raw.chain ?? raw.chainName, Chain.BTC),
    popLv: toFiniteNumber(raw.popLv, 0),
    genesisTx: String(raw.genesisTx ?? '') || itemPinId.replace(/i\d+$/i, ''),
  }
}
