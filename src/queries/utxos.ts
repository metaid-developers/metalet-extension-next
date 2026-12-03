import { Chain } from '@/lib/types'
import { MRC20UTXO } from './mrc20'
import { getNet } from '@/lib/network'
import { Ref, ComputedRef } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchBtcTxHex } from '@/queries/transaction'
import { mempoolApi, metaletApiV3, metaletApiV4 } from './request'
import { filterSpendableBtcUtxos, outpointKey } from '@/lib/btc-send'

export interface UTXO {
  txId: string
  outputIndex: number
  satoshis: number
  confirmed: boolean
  rawTx?: string
  inscriptions?: { id: string; num: number }[] | null
  runes?:
    | {
        amount: string
        runeId: string
        rune: string
        spacedRune: string
        symbol: string
        divisibility: number
      }[]
    | null
  mrc20s?: unknown[]
  atomicals?: unknown[]
  pins?: unknown[]
}

export interface RunesUtxo extends UTXO {
  runes: {
    rune: string
    runeId: string
    amount: string
    symbol: string
    spacedRune: string
    divisibility: number
  }[]
}

export type MvcUtxo = {
  flag: string
  address: string
  txid: string
  outIndex: number
  value: number
  height: number
}

const fetchMVCUtxos = async (address: string, useUnconfirmed = true): Promise<MvcUtxo[]> => {
  const net = getNet()
  let allUtxos: MvcUtxo[] = []
  let flag: string | undefined
  let hasMore = true

  while (hasMore) {
    try {
      const { list = [] } = await metaletApiV4<{ list: MvcUtxo[] }>('/mvc/address/utxo-list', {
        withCredential: false,
      }).get({
        address,
        net,
        flag,
      })

      if (list.length === 0) {
        hasMore = false
        break
      }

      flag = list[list.length - 1]?.flag
      const filteredList = list.filter((utxo) => utxo.value >= 600 && (useUnconfirmed || utxo.height > 0))
      allUtxos = [...allUtxos, ...filteredList]
    } catch (error) {
      console.error('Error fetching UTXOs:', error)
      hasMore = false
    }
  }

  return allUtxos
}

export type Utxo = {
  addressType: number
  outputIndex: number
  satoshis: number
  satoshi: number
  txid: string
  txId: string
  vout: number
}

export const fetchUtxos = async (chain: Chain = 'mvc', address: string): Promise<any[]> => {
  if (chain === 'mvc') {
    return (await fetchMVCUtxos(address)) || []
  } else {
    return (await getBtcUtxos(address)) || []
  }
}

export enum AddressType {
  P2PKH,
  P2WPKH,
  P2TR,
  P2SH_P2WPKH,
  M44_P2WPKH,
  M44_P2TR,
}

export interface UnisatUTXO {
  txid: string
  vout: number
  satoshis: number
  scriptPk: string
  addressType: AddressType
  inscriptions: {
    inscriptionId: string
    inscriptionNumber?: number
    offset: number
  }[]
  atomicals: {
    atomicalId: string
    atomicalNumber: number
    type: 'NFT' | 'FT'
    ticker?: string
  }[]

  runes: {
    runeid: string
    rune: string
    amount: string
  }[]
}

// TODO: add mode
export async function getBtcUtxos(address: string, needRawTx = false, useUnconfirmed = true): Promise<UTXO[]> {
  const net = getNet()
  let utxos =
    (await metaletApiV3<UTXO[]>('/address/btc-utxo', { withCredential: false }).get({
      net,
      address,
      unconfirmed: '1',
    })) || []

  // <1000 sat 的小额 UTXO 可能是 MRC20/Pin/BRC20 铭文载体（546 sat），以及带铭刻/资产标记的 UTXO 均不可作为普通 BTC 花费；
  // 服务端对未确认载体的铭文标记有窗口期，客户端按金额与资产标记兜底（与服务端 btcMinSpendableSatoshi、Metalet-APP 同一规则）
  utxos = filterSpendableBtcUtxos(utxos)

  if (!useUnconfirmed) {
    utxos = utxos.filter((utxo) => utxo.confirmed)
  } else {
    // utxos = await getSafeUtxos(address, utxos)
  }
  if (needRawTx) {
    for (let utxo of utxos) {
      utxo.rawTx = await fetchBtcTxHex(utxo.txId, { withCredential: false })
    }
  }
  return utxos.sort((a, b) => {
    if (a.confirmed !== b.confirmed) {
      return b.confirmed ? 1 : -1
    }
    return a.satoshis - b.satoshis
  })
}

export async function getAllBtcUtxos(address: string): Promise<UTXO[]> {
  const net = getNet()
  return (await metaletApiV3<UTXO[]>('/address/btc-utxo').get({ net, address, unconfirmed: '1' })) || []
}

const MRC20_BALANCE_PAGE_SIZE = 100
const MRC20_UTXO_PAGE_SIZE = 50

export async function fetchProtectedMrc20Outpoints(address: string): Promise<Set<string>> {
  const net = getNet()
  const protectedOutpoints = new Set<string>()

  try {
    const tickIds: string[] = []
    let balanceCursor = 0
    while (true) {
      const balanceResp = await metaletApiV3<{
        total?: number
        list?: Array<{ mrc20Id?: string }>
      }>('/mrc20/address/balance-list', { withCredential: false }).get({
        net,
        address,
        cursor: String(balanceCursor),
        size: String(MRC20_BALANCE_PAGE_SIZE),
        source: 'mrc20-v2',
      })
      const items = balanceResp?.list || []
      for (const item of items) {
        if (item?.mrc20Id) {
          tickIds.push(item.mrc20Id)
        }
      }
      balanceCursor += items.length
      if (items.length === 0 || (balanceResp?.total !== undefined && balanceCursor >= balanceResp.total) || items.length < MRC20_BALANCE_PAGE_SIZE) {
        break
      }
    }

    if (tickIds.length === 0) {
      return protectedOutpoints
    }

    await Promise.all(
      tickIds.map(async (tickId) => {
        let utxoCursor = 0
        while (true) {
          const utxoResp = await metaletApiV3<{
            total?: number
            list?: Array<{
              txId?: string
              outputIndex?: number
              mrc20s?: Array<{ txPoint?: string }>
            }>
          }>('/mrc20/address/utxo', { withCredential: false }).get({
            net,
            address,
            tickId,
            cursor: String(utxoCursor),
            size: String(MRC20_UTXO_PAGE_SIZE),
            source: 'mrc20-v2',
          })
          const utxoList = utxoResp?.list || []
          for (const u of utxoList) {
            if (u?.txId && typeof u.outputIndex === 'number') {
              protectedOutpoints.add(outpointKey(u.txId, u.outputIndex))
            }
            if (Array.isArray(u?.mrc20s)) {
              for (const m of u.mrc20s) {
                if (typeof m?.txPoint === 'string' && m.txPoint.includes(':')) {
                  const [txId, voutStr] = m.txPoint.split(':')
                  const vout = Number(voutStr)
                  if (txId && Number.isInteger(vout) && vout >= 0) {
                    protectedOutpoints.add(outpointKey(txId, vout))
                  }
                }
              }
            }
          }
          utxoCursor += utxoList.length
          if (utxoList.length === 0 || (utxoResp?.total !== undefined && utxoCursor >= utxoResp.total) || utxoList.length < MRC20_UTXO_PAGE_SIZE) {
            break
          }
        }
      })
    )
  } catch (err) {
    console.warn('Failed to fetch MRC20 protected outpoints, falling back to <1000 sat & inscription filters:', err)
  }

  return protectedOutpoints
}

export async function getSafeSpendableBtcUtxos(
  address: string,
  needRawTx = false,
  useUnconfirmed = true
): Promise<UTXO[]> {
  const [baseUtxos, protectedMrc20Outpoints] = await Promise.all([
    getBtcUtxos(address, false, useUnconfirmed),
    fetchProtectedMrc20Outpoints(address),
  ])

  const safeUtxos = filterSpendableBtcUtxos(baseUtxos, protectedMrc20Outpoints)

  if (needRawTx) {
    for (const utxo of safeUtxos) {
      utxo.rawTx = await fetchBtcTxHex(utxo.txId, { withCredential: false })
    }
  }

  return safeUtxos
}

export async function getMRC20Utxos(address: string, mrc20TickId: string, needRawTx = false): Promise<MRC20UTXO[]> {
  const net = getNet()

  const { list: utxos } = await metaletApiV3<{
    total: number
    list: MRC20UTXO[]
  }>(`/mrc20/address/utxo`).get({
    net,
    address,
    tickId: mrc20TickId,
    source: 'mrc20-v2',
  })

  if (needRawTx) {
    for (let utxo of utxos) {
      utxo.rawTx = await fetchBtcTxHex(utxo.txId)
    }
  }
  return utxos.sort((a, b) => {
    if (a.confirmed !== b.confirmed) {
      return b.confirmed ? 1 : -1
    }
    return a.satoshis - b.satoshis
  })
}

export async function getRuneUtxos(address: string, runeId: string, needRawTx = false): Promise<RunesUtxo[]> {
  const net = getNet()
  const res =
    (await metaletApiV3<{
      total: number
      cursor: number
      list: RunesUtxo[]
    }>('/runes/address/utxo').get({ net, address, runeId })) || []
  if (needRawTx) {
    for (let utxo of res.list) {
      utxo.rawTx = await fetchBtcTxHex(utxo.txId)
      utxo.rawTx
    }
  }

  return res.list
}

// export async function getInscriptionUtxos(inscriptions: Inscription[]): Promise<UTXO[]> {
//   const unisatUtxos = await unisatApi<UnisatUTXO[]>('/inscription/utxos').post({
//     inscriptionIds: inscriptions.map((inscription) => inscription.inscriptionId),
//   })
//   const utxos = unisatUtxos.map((utxo) => {
//     const inscriptionIds = utxo.inscriptions.map((inscription) => inscription.id)
//     const inscription = inscriptions.find((inscription) => inscriptionIds.includes(inscription.inscriptionId))!
//     return { ...utxo, confirmed: !!inscription.utxoConfirmation }
//   })
//   return utxos.map((utxo) => formatUnisatUTXO(utxo))
// }

export async function getInscriptionUtxo(inscriptionId: string, needRawTx: boolean = false): Promise<UTXO> {
  const net = getNet()
  const utxo = await metaletApiV3<UTXO>('/inscription/utxo').get({ net, inscriptionId })
  if (needRawTx) {
    utxo.rawTx = await fetchBtcTxHex(utxo.txId)
  }
  return utxo
}

export interface MempoolUtxo {
  txid: string
  vout: number
  status: {
    confirmed: boolean
    block_height?: number
    block_hash?: string
    block_time?: number
  }
  value: number
}

function formatMempoolUTXO(utxo: MempoolUtxo): UTXO {
  return {
    txId: utxo.txid,
    outputIndex: utxo.vout,
    satoshis: utxo.value,
    confirmed: utxo.status.confirmed,
  }
}

export async function getUtxos(address: string): Promise<UTXO[]> {
  const utxos = await mempoolApi<MempoolUtxo[]>(`/address/${address}/utxo`).get()
  return utxos.map((utxo) => formatMempoolUTXO(utxo))
}

export const useMVCUtxosQuery = (address: Ref<string>, options: { enabled: ComputedRef<boolean> }) => {
  return useQuery({
    queryKey: ['MVCUTXOs', { address }],
    queryFn: () => fetchMVCUtxos(address.value),
    ...options,
  })
}

export const useBTCUtxosQuery = (
  address: Ref<string>,
  options?: {
    needRawTx?: boolean
    useUnconfirmed?: boolean
    enabled: ComputedRef<boolean>
  }
) => {
  return useQuery({
    queryKey: ['BTC Balance', { address }],
    queryFn: () => {
      return getBtcUtxos(
        address.value,
        options?.needRawTx === undefined ? false : options?.needRawTx,
        options?.useUnconfirmed === undefined ? true : options?.useUnconfirmed
      )
    },
    ...options,
  })
}

export const useSafeSpendableBtcUtxosQuery = (
  address: Ref<string>,
  options?: {
    needRawTx?: boolean
    useUnconfirmed?: boolean
    enabled: ComputedRef<boolean>
  }
) => {
  return useQuery({
    queryKey: ['safeBtcUtxos', { address }],
    queryFn: () => {
      return getSafeSpendableBtcUtxos(
        address.value,
        options?.needRawTx === undefined ? false : options?.needRawTx,
        options?.useUnconfirmed === undefined ? true : options?.useUnconfirmed
      )
    },
    ...options,
  })
}
