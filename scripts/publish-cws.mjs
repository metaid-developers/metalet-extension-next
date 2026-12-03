#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

const CWS_API_BASE = 'https://chromewebstore.googleapis.com'
const CWS_SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
const DEFAULT_EXTENSION_ID = 'lbjapbcmmceacocpimbpbidpgmlmoaao'

export function parseEnvFile(content) {
  const vars = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    vars[key] = val
  }
  return vars
}

export function loadCwsEnv(envDir = rootDir, baseEnv = process.env) {
  const merged = {}
  for (const fileName of ['.env.cws', '.env.cws.local']) {
    const filePath = path.join(envDir, fileName)
    if (fs.existsSync(filePath)) {
      Object.assign(merged, parseEnvFile(fs.readFileSync(filePath, 'utf8')))
    }
  }
  return { ...merged, ...baseEnv }
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8')
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function createServiceAccountJwt(serviceAccount, nowSec = Math.floor(Date.now() / 1000)) {
  const header = { alg: 'RS256', typ: 'JWT' }
  const payload = {
    iss: serviceAccount.client_email,
    scope: CWS_SCOPE,
    aud: serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  }
  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`
  const signer = crypto.createSign('RSA-SHA256')
  signer.update(signingInput)
  signer.end()
  const signature = signer.sign(serviceAccount.private_key)
  return `${signingInput}.${base64UrlEncode(signature)}`
}

export async function getAccessToken(env, fetchImpl = fetch) {
  if (env.CWS_ACCESS_TOKEN) {
    return env.CWS_ACCESS_TOKEN
  }

  // Option 1: Service Account JSON (recommended by Chrome Web Store API v2)
  if (env.CWS_SERVICE_ACCOUNT_KEY_PATH || env.CWS_SERVICE_ACCOUNT_JSON) {
    const rawJson = env.CWS_SERVICE_ACCOUNT_JSON
      ? env.CWS_SERVICE_ACCOUNT_JSON
      : fs.readFileSync(path.resolve(rootDir, env.CWS_SERVICE_ACCOUNT_KEY_PATH), 'utf8')
    const sa = JSON.parse(rawJson)
    if (!sa.client_email || !sa.private_key) {
      throw new Error('Invalid service account JSON: missing client_email or private_key')
    }
    const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token'
    const assertion = createServiceAccountJwt(sa)
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    })
    const res = await fetchImpl(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const json = await res.json()
    if (!res.ok || !json.access_token) {
      throw new Error(`Service account token exchange failed (${res.status}): ${JSON.stringify(json)}`)
    }
    return json.access_token
  }

  // Option 2: OAuth 2.0 Refresh Token
  const clientId = env.CWS_CLIENT_ID
  const clientSecret = env.CWS_CLIENT_SECRET
  const refreshToken = env.CWS_REFRESH_TOKEN
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Missing Chrome Web Store credentials. Provide either CWS_SERVICE_ACCOUNT_KEY_PATH (recommended for API v2) ' +
        'or CWS_CLIENT_ID + CWS_CLIENT_SECRET + CWS_REFRESH_TOKEN in .env.cws.local / environment variables.'
    )
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  })
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const json = await res.json()
  if (!res.ok || !json.access_token) {
    throw new Error(`OAuth token refresh failed (${res.status}): ${JSON.stringify(json)}`)
  }
  return json.access_token
}

/**
 * @returns {Promise<Record<string, any>>}
 */
async function parseApiResponse(res, actionLabel) {
  const text = await res.text()
  /** @type {Record<string, any>} */
  let data = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    throw new Error(`${actionLabel} failed (HTTP ${res.status}): ${JSON.stringify(data)}`)
  }
  return data
}

export async function fetchItemStatus({ publisherId, itemId, accessToken }, fetchImpl = fetch) {
  const url = `${CWS_API_BASE}/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:fetchStatus`
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return parseApiResponse(res, 'fetchStatus')
}

export async function uploadPackage({ publisherId, itemId, zipPath, accessToken }, fetchImpl = fetch) {
  const url = `${CWS_API_BASE}/upload/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:upload`
  const zipBytes = fs.readFileSync(zipPath)
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/zip',
    },
    body: zipBytes,
  })
  return parseApiResponse(res, 'media.upload')
}

export async function waitForUploadCompletion(
  { publisherId, itemId, accessToken, initialUploadState, pollIntervalMs = 3000, maxAttempts = 40 },
  fetchImpl = fetch
) {
  let state = initialUploadState
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (state === 'SUCCEEDED') {
      return state
    }
    if (state === 'FAILED' || state === 'NOT_FOUND') {
      throw new Error(`Chrome Web Store async upload ended in state: ${state}`)
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
    const status = await fetchItemStatus({ publisherId, itemId, accessToken }, fetchImpl)
    state = status.lastAsyncUploadState
    console.log(`[poll ${attempt}/${maxAttempts}] lastAsyncUploadState = ${state}`)
  }
  throw new Error(`Timed out waiting for Chrome Web Store upload completion (last state: ${state})`)
}

export async function publishItem(
  { publisherId, itemId, accessToken, staged = false, skipReview = false, deployPercentage = undefined },
  fetchImpl = fetch
) {
  const url = `${CWS_API_BASE}/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:publish`
  const body = {
    publishType: staged ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH',
  }
  if (skipReview) {
    body.skipReview = true
  }
  if (typeof deployPercentage === 'number' && Number.isFinite(deployPercentage)) {
    body.deployInfos = [{ deployPercentage }]
  }
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  return parseApiResponse(res, 'items.publish')
}

function parseCliArgs(argv) {
  const opts = {
    statusOnly: false,
    uploadOnly: false,
    staged: false,
    skipReview: false,
    dryRun: false,
    zipPath: null,
    deployPercentage: undefined,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--status') opts.statusOnly = true
    else if (arg === '--upload-only') opts.uploadOnly = true
    else if (arg === '--staged') opts.staged = true
    else if (arg === '--skip-review') opts.skipReview = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--zip' && argv[i + 1]) opts.zipPath = argv[++i]
    else if (arg === '--deploy-percentage' && argv[i + 1]) opts.deployPercentage = Number(argv[++i])
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/publish-cws.mjs [options]

Options:
  --status                  Fetch current store & review status only
  --upload-only             Upload package draft without submitting for review
  --staged                  Publish with STAGED_PUBLISH (manual release after approval)
  --deploy-percentage <N>   Optional initial rollout percentage (1-100)
  --zip <path>              Path to zip package (default: metalet-<package.json version>.zip)
  --dry-run                 Validate config & zip path without making network calls
`)
      process.exit(0)
    }
  }
  return opts
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  const env = loadCwsEnv(rootDir, process.env)
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))

  const publisherId = env.CWS_PUBLISHER_ID
  const itemId = env.CWS_EXTENSION_ID || DEFAULT_EXTENSION_ID
  const zipPath = path.resolve(rootDir, opts.zipPath || `metalet-${pkg.version}.zip`)

  if (!publisherId) {
    throw new Error(
      'Missing CWS_PUBLISHER_ID. Find your Publisher ID in Chrome Web Store Developer Dashboard -> Publisher -> Settings, and set it in .env.cws.local.'
    )
  }

  if (!opts.statusOnly && !fs.existsSync(zipPath)) {
    throw new Error(`Package not found: ${zipPath}. Run \`yarn bm && yarn pack:cws\` first.`)
  }

  if (opts.dryRun) {
    console.log('[dry-run] Config validated:')
    console.log(`  publisherId: ${publisherId}`)
    console.log(`  itemId:      ${itemId}`)
    console.log(`  mode:        ${opts.statusOnly ? 'status' : opts.uploadOnly ? 'upload-only' : opts.staged ? 'upload+staged-publish' : 'upload+publish'}`)
    if (!opts.statusOnly) {
      const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(2)
      console.log(`  zipPath:     ${zipPath} (${sizeMb} MB)`)
    }
    return
  }

  const accessToken = await getAccessToken(env)

  if (opts.statusOnly) {
    const status = await fetchItemStatus({ publisherId, itemId, accessToken })
    console.log(JSON.stringify(status, null, 2))
    return
  }

  console.log(`Uploading ${path.basename(zipPath)} to publishers/${publisherId}/items/${itemId}...`)
  const uploadRes = await uploadPackage({ publisherId, itemId, zipPath, accessToken })
  console.log('Upload response:', JSON.stringify(uploadRes, null, 2))

  if (uploadRes.uploadState === 'UPLOAD_IN_PROGRESS' || uploadRes.uploadState === 'IN_PROGRESS') {
    console.log('Upload is processing asynchronously, polling fetchStatus...')
    await waitForUploadCompletion({
      publisherId,
      itemId,
      accessToken,
      initialUploadState: uploadRes.uploadState,
    })
  } else if (uploadRes.uploadState && uploadRes.uploadState !== 'SUCCEEDED') {
    throw new Error(`Unexpected uploadState: ${uploadRes.uploadState}`)
  }

  if (opts.uploadOnly) {
    console.log('Upload complete (--upload-only). Draft is ready in Chrome Web Store Developer Dashboard.')
    return
  }

  console.log(`Submitting for review (${opts.staged ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH'})...`)
  const publishRes = await publishItem({
    publisherId,
    itemId,
    accessToken,
    staged: opts.staged,
    skipReview: opts.skipReview,
    deployPercentage: opts.deployPercentage,
  })
  console.log('Publish response:', JSON.stringify(publishRes, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('CWS publish error:', err.message || err)
    process.exit(1)
  })
}
