import useStorage from './storage'

export const AUTHORIZE_PAYLOAD_PREFIX = 'authorize_payload:'
export const AUTHORIZE_PAYLOAD_URL_LIMIT = 1500

export function buildAuthorizePayloadKey(nonce: string): string {
  return `${AUTHORIZE_PAYLOAD_PREFIX}${nonce}`
}

export async function persistAuthorizeParams(
  nonce: string,
  params: unknown
): Promise<{ inlineParams?: string; payloadKey?: string }> {
  const serialized = JSON.stringify(params ?? {})
  if (serialized.length <= AUTHORIZE_PAYLOAD_URL_LIMIT) {
    return { inlineParams: serialized }
  }

  const payloadKey = buildAuthorizePayloadKey(nonce)
  try {
    const sessionStorage = useStorage('session')
    await sessionStorage.set(payloadKey, params ?? {})
    return { payloadKey }
  } catch (error) {
    console.warn('Failed to persist authorize payload in session storage, falling back to URL params:', error)
    return { inlineParams: serialized }
  }
}

export async function loadAuthorizeParams(query: {
  params?: unknown
  payloadKey?: unknown
}): Promise<any> {
  const payloadKey = typeof query.payloadKey === 'string' ? query.payloadKey.trim() : ''
  if (payloadKey) {
    try {
      const sessionStorage = useStorage('session')
      const stored = await sessionStorage.get<any>(payloadKey)
      if (stored !== undefined) {
        return stored
      }
    } catch (error) {
      console.error('Failed to read authorize payload from session storage:', error)
    }
  }

  if (typeof query.params === 'string' && query.params.length > 0) {
    try {
      return JSON.parse(query.params)
    } catch {
      return {}
    }
  }

  return {}
}

export async function clearAuthorizeParams(payloadKey?: string): Promise<void> {
  if (!payloadKey) return
  try {
    const sessionStorage = useStorage('session')
    if (typeof sessionStorage.delete === 'function') {
      await sessionStorage.delete(payloadKey)
    }
  } catch {
    // Best-effort cleanup
  }
}
