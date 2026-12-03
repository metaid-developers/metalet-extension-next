import { describe, it, expect, vi } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createServiceAccountJwt,
  fetchItemStatus,
  getAccessToken,
  parseEnvFile,
  publishItem,
  uploadPackage,
  waitForUploadCompletion,
} from '../../../scripts/publish-cws.mjs'

describe('Chrome Web Store API v2 publish script', () => {
  it('parses .env.cws.local files with comments and quoted values', () => {
    const parsed = parseEnvFile(`
# comment line
CWS_PUBLISHER_ID="pub-12345"
CWS_EXTENSION_ID=lbjapbcmmceacocpimbpbidpgmlmoaao
CWS_CLIENT_SECRET='sec-xyz'
`)
    expect(parsed).toEqual({
      CWS_PUBLISHER_ID: 'pub-12345',
      CWS_EXTENSION_ID: 'lbjapbcmmceacocpimbpbidpgmlmoaao',
      CWS_CLIENT_SECRET: 'sec-xyz',
    })
  })

  it('creates a valid RS256 JWT assertion for service account authentication', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    const sa = {
      client_email: 'cws-bot@example.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      token_uri: 'https://oauth2.googleapis.com/token',
    }
    const jwt = createServiceAccountJwt(sa, 1700000000)
    const [hdr, pay, sig] = jwt.split('.')
    expect(JSON.parse(Buffer.from(hdr, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    const claims = JSON.parse(Buffer.from(pay, 'base64url').toString())
    expect(claims.iss).toBe(sa.client_email)
    expect(claims.scope).toBe('https://www.googleapis.com/auth/chromewebstore')
    expect(claims.exp - claims.iat).toBe(3600)

    const verify = crypto.createVerify('RSA-SHA256')
    verify.update(`${hdr}.${pay}`)
    verify.end()
    expect(verify.verify(publicKey, Buffer.from(sig, 'base64url'))).toBe(true)
  })

  it('exchanges OAuth refresh token, uploads zip, polls async status, and publishes via v2 endpoints', async () => {
    const tmpZip = path.join(os.tmpdir(), `cws-test-${Date.now()}.zip`)
    fs.writeFileSync(tmpZip, Buffer.from('PK\x03\x04dummy'))

    try {
      const fetchMock = vi.fn()
      // 1. OAuth refresh token
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'tok-abc' }),
      })
      const token = await getAccessToken(
        {
          CWS_CLIENT_ID: 'cid',
          CWS_CLIENT_SECRET: 'csec',
          CWS_REFRESH_TOKEN: 'rtok',
        },
        fetchMock
      )
      expect(token).toBe('tok-abc')

      // 2. Upload zip to v2 media upload endpoint
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ itemId: 'item1', uploadState: 'UPLOAD_IN_PROGRESS' }),
      })
      const up = await uploadPackage(
        { publisherId: 'pub1', itemId: 'item1', zipPath: tmpZip, accessToken: token },
        fetchMock
      )
      expect(up.uploadState).toBe('UPLOAD_IN_PROGRESS')
      expect(fetchMock.mock.calls[1][0]).toBe(
        'https://chromewebstore.googleapis.com/upload/v2/publishers/pub1/items/item1:upload'
      )

      // 3. Poll fetchStatus until SUCCEEDED
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ lastAsyncUploadState: 'UPLOAD_IN_PROGRESS' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ lastAsyncUploadState: 'SUCCEEDED' }),
        })
      const finalState = await waitForUploadCompletion(
        {
          publisherId: 'pub1',
          itemId: 'item1',
          accessToken: token,
          initialUploadState: up.uploadState,
          pollIntervalMs: 1,
          maxAttempts: 5,
        },
        fetchMock
      )
      expect(finalState).toBe('SUCCEEDED')

      // 4. Publish via v2 items.publish
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ itemId: 'item1', state: 'PENDING_REVIEW' }),
      })
      const pub = await publishItem(
        { publisherId: 'pub1', itemId: 'item1', accessToken: token, staged: true },
        fetchMock
      )
      expect(pub.state).toBe('PENDING_REVIEW')
      const pubCall = fetchMock.mock.calls[4]
      expect(pubCall[0]).toBe('https://chromewebstore.googleapis.com/v2/publishers/pub1/items/item1:publish')
      expect(JSON.parse(pubCall[1].body)).toEqual({ publishType: 'STAGED_PUBLISH' })

      // 5. Status check
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ itemId: 'item1', publishedItemRevisionStatus: { state: 'PUBLISHED' } }),
      })
      const st = await fetchItemStatus({ publisherId: 'pub1', itemId: 'item1', accessToken: token }, fetchMock)
      expect(st.publishedItemRevisionStatus.state).toBe('PUBLISHED')
    } finally {
      fs.rmSync(tmpZip, { force: true })
    }
  })
})
