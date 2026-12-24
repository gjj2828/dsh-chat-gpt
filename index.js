/**
 * chat-gpt preset · image verification tool.
 *
 * `image_search` returns URLs and titles only, so the model can never tell
 * whether a hit actually shows the subject it was asked for. This plugin adds
 * `image_verify`: it downloads the candidate images, registers them as DSH
 * attachments (the deployment-owned store under the Harness home, not the
 * workspace) and returns the pixels as image blocks, so the model really sees
 * them before it answers.
 *
 * The workspace stays read-only by default. A caller may pass `save_to` to
 * keep a copy in the workspace, and that write only happens after the user
 * approved it through the deployment's approval service.
 */

import { mkdir, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import tls from 'node:tls'

export const name = 'chat-gpt-image-verify'
export const inject = ['tools']

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_URLS = 8
const FETCH_TIMEOUT_MS = 30000
const SUPPORTED_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** Media type and file extension of the image bytes, or undefined for anything else. */
function sniffImage(data) {
  if (!data || data.length < 12) return undefined
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return { mediaType: 'image/png', ext: '.png' }
  }
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { mediaType: 'image/jpeg', ext: '.jpg' }
  }
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) {
    return { mediaType: 'image/gif', ext: '.gif' }
  }
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') {
    return { mediaType: 'image/webp', ext: '.webp' }
  }
  return undefined
}

/** Pixel dimensions of PNG, GIF or JPEG bytes, or undefined when they cannot be read. */
function imageSize(data, mediaType) {
  try {
    if (mediaType === 'image/png' && data.length >= 24) {
      return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
    }
    if (mediaType === 'image/gif' && data.length >= 10) {
      return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) }
    }
    if (mediaType === 'image/jpeg') return jpegSize(data)
  } catch {
    return undefined
  }
  return undefined
}

/** Pixel dimensions of a JPEG, read from its first frame header. */
function jpegSize(data) {
  let offset = 2
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = data[offset + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const length = data.readUInt16BE(offset + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) }
    }
    offset += 2 + length
  }
  return undefined
}

/** The proxy a proxied download goes through. */
function proxyUrl() {
  const raw = process.env.DSH_IMAGE_PROXY || process.env.HTTPS_PROXY || 'http://127.0.0.1:7890'
  return new URL(raw)
}

/** Open a tunnel to the target host through an HTTP proxy. */
function openTunnel(proxy, target, signal) {
  return new Promise((resolve, reject) => {
    const request = (proxy.protocol === 'https:' ? https : http).request({
      host: proxy.hostname,
      port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT',
      path: `${target.hostname}:${target.port || 443}`,
      headers: proxy.username
        ? { 'Proxy-Authorization': `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString('base64')}` }
        : {},
      agent: false,
      signal,
    })
    request.on('connect', (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`proxy CONNECT failed with HTTP ${response.statusCode}`))
        return
      }
      resolve(socket)
    })
    request.on('error', reject)
    request.end()
  })
}

/** Collect a Node HTTP response into a fetch-like object. */
async function readResponse(response) {
  const chunks = []
  for await (const chunk of response) chunks.push(chunk)
  return {
    ok: response.statusCode >= 200 && response.statusCode < 300,
    status: response.statusCode,
    statusText: response.statusMessage ?? '',
    headers: { get: name => response.headers[String(name).toLowerCase()] ?? null },
    arrayBuffer: async () => {
      const buffer = Buffer.concat(chunks)
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    },
  }
}

/** Download through the configured proxy. */
async function fetchThroughProxy(url, { headers, signal }) {
  const proxy = proxyUrl()
  const target = new URL(url)
  if (target.protocol === 'http:') {
    const response = await new Promise((resolve, reject) => {
      const request = http.request({
        host: proxy.hostname,
        port: proxy.port || 80,
        path: target.href,
        method: 'GET',
        headers: { ...headers, host: target.host },
        signal,
      }, resolve)
      request.on('error', reject)
      request.end()
    })
    return readResponse(response)
  }
  const tunnel = await openTunnel(proxy, target, signal)
  const response = await new Promise((resolve, reject) => {
    const request = https.request({
      host: target.hostname,
      port: target.port || 443,
      path: `${target.pathname}${target.search}`,
      method: 'GET',
      headers,
      signal,
      createConnection: () => tls.connect({ socket: tunnel, servername: target.hostname }),
    }, resolve)
    request.on('error', reject)
    request.end()
  })
  return readResponse(response)
}

/** Download one image and describe its bytes. */
async function downloadImage(url, { referer, proxy, signal }) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.8' }
  if (referer) headers.Referer = referer
  const response = proxy
    ? await fetchThroughProxy(url, { headers, signal })
    : await fetch(url, { headers, redirect: 'follow', signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`)
  const declared = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length === 0) throw new Error('empty response body')
  if (data.length > MAX_IMAGE_BYTES) throw new Error(`image is larger than ${MAX_IMAGE_BYTES} bytes`)
  const sniffed = sniffImage(data)
  const mediaType = sniffed?.mediaType ?? (SUPPORTED_MEDIA_TYPES.includes(declared) ? declared : undefined)
  if (mediaType === undefined) {
    throw new Error(`not a supported image (content-type: ${declared || 'unknown'}; PNG, JPEG, WebP and GIF are accepted)`)
  }
  const size = imageSize(data, mediaType)
  return { data, mediaType, ext: sniffed?.ext ?? '.img', bytes: data.length, ...size }
}

/** The file name a URL suggests, without its query string. */
function nameFromUrl(url, index, ext) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const stem = path.posix.basename(parsed.pathname).replace(/\.[^.]+$/, '')
      if (stem) return `${stem}${ext}`
    }
  } catch {
    // fall through to the generic name
  }
  return `image-${index + 1}${ext}`
}

/** The workspace directory of the running session. */
function workspaceOf(exec) {
  return exec?.agent?.session?.header?.cwd || process.cwd()
}

/** The attachment store of the deployment, or undefined when none is mounted. */
function attachmentsOf(ctx) {
  if (typeof ctx.get === 'function') {
    const service = ctx.get('attachments')
    if (service !== undefined) return service
  }
  try {
    return ctx.attachments
  } catch {
    return undefined
  }
}

/** Ask the user for permission before a write touches the workspace. */
async function requestWriteApproval(ctx, exec, target) {
  const approval = typeof ctx.get === 'function' ? ctx.get('approval') : ctx.approval
  if (approval === undefined || typeof approval.request !== 'function') {
    return { approved: false, reason: 'this session has no approval channel, so nothing was written' }
  }
  if (exec?.agent === undefined) {
    return { approved: false, reason: 'this call has no agent to route an approval request through' }
  }
  const outcome = await approval.request({
    agent: exec.agent,
    toolName: 'image_verify',
    callId: exec.callId,
    reason: `Save the downloaded image into the workspace at ${target}.`,
    displayReason: `Save image to workspace: ${target}`,
    signal: exec.signal,
  })
  if (outcome === 'allowed-once') return { approved: true }
  if (outcome === 'rejected') return { approved: false, reason: 'the user rejected the write' }
  if (outcome === 'cancelled') return { approved: false, reason: 'the write approval was cancelled' }
  return { approved: false, reason: 'no approval channel is available for this write' }
}

/** Write bytes into the workspace, refusing any path that leaves it. */
async function writeIntoWorkspace(cwd, relativePath, data) {
  const base = path.resolve(cwd)
  const target = path.resolve(base, relativePath)
  const relative = path.relative(base, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('save_to must name a file inside the workspace')
  }
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, data)
  return relative.split(path.sep).join('/')
}

/**
 * Register the `image_verify` tool.
 * @param ctx - the plugin context providing the tool registry and the attachment store.
 * @param config - the plugin configuration; `maxUrls` caps one call's batch size.
 */
export function apply(ctx, config = {}) {
  const maxUrls = Number.isInteger(config.maxUrls) ? Math.min(Math.max(config.maxUrls, 1), MAX_URLS) : MAX_URLS
  const schema = { type: 'object', additionalProperties: true }

  ctx.tools.register({
    name: 'image_verify',
    description:
      'Download candidate images and actually look at them. Use it after image_search (or whenever a page promises an image) to confirm that a hit shows the subject, product, part or setting the user asked for. The bytes are registered as a session attachment outside the workspace and returned as visible images, so the workspace stays untouched; pass save_to only when the user asks for the file to be kept, and that write is asked for first.',
    timeoutMs: 120000,
    parameters: {
      type: 'object',
      properties: {
        urls: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: maxUrls,
          description: 'Image URLs to inspect, usually the full-size URLs returned by image_search',
        },
        referer: { type: 'string', description: 'Referer header for hosts that refuse hot-linked requests' },
        proxy: { type: 'boolean', description: 'Download through the local proxy (needed by some foreign image hosts)' },
        save_to: {
          type: 'string',
          description: 'Optional workspace-relative file name; the user is asked to approve the write',
        },
      },
      required: ['urls'],
      additionalProperties: false,
    },
    async execute(args, exec) {
      const urls = (args.urls ?? []).slice(0, maxUrls)
      const checked = []
      const errors = []
      const images = []
      const saved = []
      const attachments = attachmentsOf(ctx)
      if (attachments === undefined) throw new Error('no attachment store is mounted, so the images cannot be shown')
      for (const [index, url] of urls.entries()) {
        try {
          const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
          const signal = exec?.signal ? AbortSignal.any([exec.signal, timeout]) : timeout
          const image = await downloadImage(url, { referer: args.referer, proxy: args.proxy === true, signal })
          const name = nameFromUrl(url, index, image.ext)
          const attachment = await attachments.saveImage({ data: image.data, mediaType: image.mediaType, name })
          images.push(attachment)
          const record = {
            url,
            name,
            mediaType: image.mediaType,
            bytes: image.bytes,
            ...image.width === undefined ? {} : { width: image.width, height: image.height },
          }
          if (args.save_to) {
            const approval = await requestWriteApproval(ctx, exec, args.save_to)
            if (!approval.approved) {
              record.write = `not saved: ${approval.reason}`
            } else {
              try {
                record.savedTo = await writeIntoWorkspace(workspaceOf(exec), args.save_to, image.data)
                saved.push({ url, path: record.savedTo })
              } catch (error) {
                record.write = `not saved: ${error instanceof Error ? error.message : String(error)}`
              }
            }
          }
          checked.push(record)
        } catch (error) {
          errors.push({ url, error: error instanceof Error ? error.message : String(error) })
        }
      }
      return { checked, errors, saved, images }
    },
    output: {
      schema,
      render: (_args, value) => [
        {
          type: 'text',
          text: JSON.stringify(
            { checked: value.checked ?? [], errors: value.errors ?? [], saved: value.saved ?? [] },
            null,
            2,
          ),
        },
        ...(value.images ?? []).map(attachment => ({ type: 'image', attachment })),
      ],
    },
  })
}
