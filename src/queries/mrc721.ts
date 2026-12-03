import { network } from '@/lib/network'
import { PageResult } from '@/queries/types'
import { metaletApiV4 } from '@/queries/request'
import { Ref, ComputedRef, computed, unref } from 'vue'
import { Chain } from '@metalet/utxo-wallet-service'
import {
  MRC721Chain,
  MRC721Collection,
  MRC721Item,
  MVC_MRC721_API_HOST,
  normalizeBtcMrc721Collection,
  normalizeBtcMrc721Item,
  normalizeMvcMrc721Collection,
  normalizeMvcMrc721Item,
} from '@/lib/mrc721'
import { useQuery, useInfiniteQuery } from '@tanstack/vue-query'

type MaybeRef<T> = T | Ref<T> | ComputedRef<T>

interface MetaSoEnvelope<T> {
  code: number
  message?: string
  data?: T
}

async function fetchMetaSoMrc721<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  host = MVC_MRC721_API_HOST
): Promise<T | null> {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value))
    }
  }
  const url = `${host}${path}${qs.toString() ? `?${qs.toString()}` : ''}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`MVC MRC721 request failed (${response.status})`)
  }
  const json = (await response.json()) as MetaSoEnvelope<T>
  if (json.code === 1) {
    return (json.data ?? null) as T | null
  }
  // MetaSo-P2P uses code 100 for empty / no-data responses
  if (json.code === 100) {
    return null
  }
  throw new Error(json.message || `MVC MRC721 API error (code ${json.code})`)
}

export async function fetchMvcMRC721Collections(
  address: string,
  cursor?: string | number,
  size = 10
): Promise<PageResult<MRC721Collection>> {
  if (!address || network.value === 'testnet') {
    return { list: [], total: 0 }
  }
  const cursorNum = Number(cursor || 0)
  const data = await fetchMetaSoMrc721<{ list?: Record<string, any>[]; total?: number }>(
    '/api/mrc721/address/collection',
    {
      address,
      cursor: cursorNum,
      size,
    }
  )
  const list = (data?.list || []).map(normalizeMvcMrc721Collection)
  const total = Number(data?.total ?? list.length)
  const nextOffset = cursorNum + list.length
  return {
    list,
    total,
    nextCursor: list.length > 0 && nextOffset < total ? String(nextOffset) : undefined,
  }
}

export async function fetchMvcMRC721CollectionItems(
  address: string,
  pinId: string,
  cursor?: string | number,
  size = 10
): Promise<PageResult<MRC721Item>> {
  if (!address || network.value === 'testnet') {
    return { list: [], total: 0 }
  }
  const cursorNum = Number(cursor || 0)
  const data = await fetchMetaSoMrc721<{ list?: Record<string, any>[]; total?: number }>('/api/mrc721/address/item', {
    address,
    pinId,
    cursor: cursorNum,
    size,
  })
  const list = (data?.list || []).map(normalizeMvcMrc721Item).filter((item) => !item.burned)
  const total = Number(data?.total ?? list.length)
  const nextOffset = cursorNum + (data?.list?.length ?? 0)
  return {
    list,
    total,
    nextCursor: (data?.list?.length ?? 0) > 0 && nextOffset < total ? String(nextOffset) : undefined,
  }
}

export async function fetchMvcMRC721CollectionAllItems(
  pinId: string,
  cursor?: string | number,
  size = 10
): Promise<PageResult<MRC721Item>> {
  if (!pinId || network.value === 'testnet') {
    return { list: [], total: 0 }
  }
  const cursorNum = Number(cursor || 0)
  const data = await fetchMetaSoMrc721<{ list?: Record<string, any>[]; total?: number }>(
    '/api/mrc721/collection/items/pageList',
    {
      pinid: pinId,
      cursor: cursorNum,
      size,
    }
  )
  const list = (data?.list || []).map(normalizeMvcMrc721Item)
  const total = Number(data?.total ?? list.length)
  const nextOffset = cursorNum + list.length
  return {
    list,
    total,
    nextCursor: list.length > 0 && nextOffset < total ? String(nextOffset) : undefined,
  }
}

export async function getMvcMRC721CollectionInfo(pinId: string): Promise<MRC721Collection> {
  const data = await fetchMetaSoMrc721<Record<string, any>>('/api/mrc721/collection/info', { pinId })
  if (!data) {
    throw new Error(`MVC MRC721 collection not found: ${pinId}`)
  }
  return normalizeMvcMrc721Collection(data)
}

export async function getMvcMRC721ItemInfo(pinId: string): Promise<MRC721Item> {
  const data = await fetchMetaSoMrc721<Record<string, any>>('/api/mrc721/item/info', { pinId })
  if (!data) {
    throw new Error(`MVC MRC721 item not found: ${pinId}`)
  }
  return normalizeMvcMrc721Item(data)
}

export async function getMRC721ItemInfo(pinId: string, chain: MRC721Chain = Chain.BTC): Promise<MRC721Item> {
  if (chain === Chain.MVC) {
    return await getMvcMRC721ItemInfo(pinId)
  }
  const net = network.value
  const raw = await metaletApiV4<Record<string, any>>('/man/mrc721/item-info').get({
    net,
    pinId,
  })
  return normalizeBtcMrc721Item(raw)
}

export async function getMRC721CollectionInfo(
  pinId: string,
  chain: MRC721Chain = Chain.BTC
): Promise<MRC721Collection> {
  if (chain === Chain.MVC) {
    return await getMvcMRC721CollectionInfo(pinId)
  }
  const net = network.value
  const raw = await metaletApiV4<Record<string, any>>('/man/mrc721/collection-info').get({
    net,
    pinId,
  })
  return normalizeBtcMrc721Collection(raw)
}

export async function fetchMRC721Collections(
  address: string,
  cursor?: string,
  size = 10,
  chain: MRC721Chain = Chain.BTC
): Promise<PageResult<MRC721Collection>> {
  if (chain === Chain.MVC) {
    return await fetchMvcMRC721Collections(address, cursor, size)
  }
  const net = network.value
  const res = await metaletApiV4<PageResult<Record<string, any>>>('/man/mrc721/address/collection-list').get({
    net,
    address,
    cursor,
    size,
  })
  return {
    ...res,
    list: (res?.list || []).map(normalizeBtcMrc721Collection),
  }
}

export async function fetchMRC721CollectionItems(
  address: string,
  pinId: string,
  cursor?: string,
  size = 10,
  chain: MRC721Chain = Chain.BTC
): Promise<PageResult<MRC721Item>> {
  if (chain === Chain.MVC) {
    return await fetchMvcMRC721CollectionItems(address, pinId, cursor, size)
  }
  const net = network.value
  const res = await metaletApiV4<PageResult<Record<string, any>>>('/man/mrc721/address/collection/item-list').get({
    net,
    address,
    pinId,
    cursor,
    size,
  })
  return {
    ...res,
    list: (res?.list || []).map(normalizeBtcMrc721Item),
  }
}

export async function fetchMRC721CollectionAllItems(
  pinId: string,
  cursor?: string,
  size = 10,
  chain: MRC721Chain = Chain.BTC
): Promise<PageResult<MRC721Item>> {
  if (chain === Chain.MVC) {
    return await fetchMvcMRC721CollectionAllItems(pinId, cursor, size)
  }
  const net = network.value
  const res = await metaletApiV4<PageResult<Record<string, any>>>('/man/mrc721/collection/item-list').get({
    net,
    pinId,
    cursor,
    size,
  })
  return {
    ...res,
    list: (res?.list || []).map(normalizeBtcMrc721Item),
  }
}

export function useMRC721CollectionsInfiniteQuery(
  address: Ref<string> | ComputedRef<string>,
  size: Ref<number> | ComputedRef<number> = computed(() => 10),
  options?: { chain?: MaybeRef<MRC721Chain>; enabled?: Ref<boolean> | ComputedRef<boolean> }
) {
  const chainRef = computed<MRC721Chain>(() => unref(options?.chain) ?? Chain.BTC)
  return useInfiniteQuery({
    queryKey: ['MRC721Collections', { chain: chainRef, address, size, network }],
    queryFn: ({ pageParam }) => fetchMRC721Collections(address.value, pageParam, size.value, chainRef.value),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: computed(() => {
      if (options?.enabled !== undefined) {
        return options.enabled.value
      }
      return !!address.value
    }),
  })
}

export function useMRC721CollectionItemsInfiniteQuery(
  address: Ref<string> | ComputedRef<string>,
  pinId: Ref<string> | ComputedRef<string>,
  size: Ref<number> | ComputedRef<number> = computed(() => 10),
  options?: { chain?: MaybeRef<MRC721Chain>; enabled?: Ref<boolean> | ComputedRef<boolean> }
) {
  const chainRef = computed<MRC721Chain>(() => unref(options?.chain) ?? Chain.BTC)
  return useInfiniteQuery({
    queryKey: ['MRC721CollectionItems', { chain: chainRef, address, pinId, size, network }],
    queryFn: ({ pageParam = 0 }) =>
      fetchMRC721CollectionItems(
        address.value,
        pinId.value,
        pageParam !== undefined ? String(pageParam) : undefined,
        size.value,
        chainRef.value
      ),
    getNextPageParam: (lastPage, pages) => {
      if (lastPage.nextCursor !== undefined) {
        return lastPage.nextCursor
      }
      const loadedItemsCount = pages.reduce((total, page) => total + page.list.length, 0)
      return loadedItemsCount < lastPage.total ? loadedItemsCount : undefined
    },
    enabled: computed(() => {
      if (options?.enabled !== undefined) {
        return options.enabled.value
      }
      return !!address.value && !!pinId.value
    }),
  })
}

export function useMRC721CollectionAllItemsInfiniteQuery(
  pinId: Ref<string> | ComputedRef<string>,
  size: Ref<number> | ComputedRef<number> = computed(() => 10),
  options?: { chain?: MaybeRef<MRC721Chain>; enabled?: Ref<boolean> | ComputedRef<boolean> }
) {
  const chainRef = computed<MRC721Chain>(() => unref(options?.chain) ?? Chain.BTC)
  return useInfiniteQuery({
    queryKey: ['MRC721CollectionAllItems', { chain: chainRef, pinId, size, network }],
    queryFn: ({ pageParam = 0 }) =>
      fetchMRC721CollectionAllItems(
        pinId.value,
        pageParam !== undefined ? String(pageParam) : undefined,
        size.value,
        chainRef.value
      ),
    getNextPageParam: (lastPage, pages) => {
      if (lastPage.nextCursor !== undefined) {
        return lastPage.nextCursor
      }
      const loadedItemsCount = pages.reduce((total, page) => total + page.list.length, 0)
      return loadedItemsCount < lastPage.total ? loadedItemsCount : undefined
    },
    enabled: computed(() => {
      if (options?.enabled !== undefined) {
        return options.enabled.value
      }
      return !!pinId.value
    }),
  })
}

export function useMRC721ItemQuery(
  pinId: MaybeRef<string | undefined>,
  chain: MaybeRef<MRC721Chain> = Chain.BTC
) {
  const pinIdRef = computed(() => unref(pinId))
  const chainRef = computed<MRC721Chain>(() => unref(chain))
  return useQuery({
    queryKey: ['MRC721Item', { chain: chainRef, pinId: pinIdRef, network }],
    queryFn: () => getMRC721ItemInfo(pinIdRef.value!, chainRef.value),
    enabled: computed(() => !!pinIdRef.value),
  })
}

export function useMRC721CollectionQuery(
  pinId: MaybeRef<string | undefined>,
  chain: MaybeRef<MRC721Chain> = Chain.BTC
) {
  const pinIdRef = computed(() => unref(pinId))
  const chainRef = computed<MRC721Chain>(() => unref(chain))
  return useQuery({
    queryKey: ['MRC721Collection', { chain: chainRef, pinId: pinIdRef, network }],
    queryFn: () => getMRC721CollectionInfo(pinIdRef.value!, chainRef.value),
    enabled: computed(() => !!pinIdRef.value),
  })
}
