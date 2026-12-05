export const DEFAULT_TIMEOUT_MS = 15_000
export const DEFAULT_MAX_RESULTS = 10
export const RESPONSE_LIMIT = 2 * 1024 * 1024

const URL_HELP = 'Enter a full HTTP(S) SearXNG URL, such as http://192.168.1.50:8080, without credentials, query parameters, or a fragment.'

export class SearxngError extends Error {
  constructor(message, code = 'WEB_PROVIDER_ERROR') {
    super(message)
    this.name = 'SearxngError'
    this.code = code
  }
}

export function resolveSearchUrl(baseUrl = '') {
  if (typeof baseUrl !== 'string') throw new SearxngError(URL_HELP)
  const value = baseUrl.trim()
  if (!value) return undefined
  const authority = /^https?:\/\/([^/]+)/i.exec(value)?.[1]
  if (!authority || authority.includes('@') || /[\\?#\s]/u.test(value) || value.length > 2048) {
    throw new SearxngError(URL_HELP)
  }
  const url = URL.parse(value)
  if (!url) throw new SearxngError(URL_HELP)
  const prefix = url.pathname.replace(/\/+$/, '')
  url.pathname = prefix.endsWith('/search') ? prefix : `${prefix}/search`
  return url
}

function httpError(status) {
  if (status >= 300 && status < 400) {
    return `SearXNG redirected the request (HTTP ${status}). Set the bridge URL to the final SearXNG address; redirects are not followed.`
  }
  switch (status) {
    case 401: return 'SearXNG requires authentication (HTTP 401). The bridge needs a search endpoint accessible to the Harness host without a login.'
    case 403: return 'SearXNG denied the JSON search (HTTP 403). Enable json under search.formats on the server and check its access rules.'
    case 404: return 'SearXNG search was not found (HTTP 404). Check the port and any reverse-proxy path prefix in the bridge URL.'
    case 429: return 'SearXNG rate-limited the search (HTTP 429). Wait and retry, or check the instance’s rate limits.'
    default: return `SearXNG search failed (HTTP ${status}). Check your SearXNG server or reverse proxy.`
  }
}

async function readJson(response) {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  const tooLarge = Number(response.headers.get('content-length')) > RESPONSE_LIMIT
  if (!response.ok || (contentType !== 'application/json' && !contentType?.endsWith('+json')) || tooLarge) {
    await response.body?.cancel().catch(() => {})
    if (!response.ok) throw new SearxngError(httpError(response.status))
    if (tooLarge) throw new SearxngError('SearXNG response exceeded the 2 MiB limit.')
    throw new SearxngError('SearXNG did not return JSON. Check search.formats and make sure the reverse proxy is not serving a login page.')
  }

  const reader = response.body?.getReader()
  if (!reader) throw new SearxngError('SearXNG returned an empty JSON body.')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > RESPONSE_LIMIT) throw new SearxngError('SearXNG response exceeded the 2 MiB limit.')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof TypeError && error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA')) {
      throw new SearxngError('SearXNG returned invalid JSON.')
    }
    throw error
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function normalizeText(value, limit) {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\s+/gu, ' ').trim()
  if (!text) return undefined
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
}

function mapResults(data, limit) {
  if (!Array.isArray(data?.results)) throw new SearxngError('SearXNG JSON did not contain a results array. Check that the URL points to a SearXNG search endpoint.')
  const sources = []
  const seen = new Set()
  for (const result of data.results) {
    const rawUrl = result?.url
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048 || !/^https?:\/\//i.test(rawUrl)) continue
    const url = URL.parse(rawUrl)
    if (!url || url.username || url.password) continue
    const href = url.href
    url.hash = ''
    if (seen.has(url.href)) continue
    if (sources.length === limit) return { sources, truncated: true }
    seen.add(url.href)
    const title = normalizeText(result.title, 240)
    const snippet = normalizeText(result.content, 800)
    sources.push({ url: href, ...(title && { title }), ...(snippet && { snippet }) })
  }
  return { sources, truncated: false }
}

export async function searchSearxng({ baseUrl, timeoutMs = DEFAULT_TIMEOUT_MS, maxResults = DEFAULT_MAX_RESULTS }, request, signal) {
  const url = resolveSearchUrl(baseUrl)
  if (!url) throw new SearxngError('Set the SearXNG URL in the bridge settings first.')
  const query = typeof request?.query === 'string' ? request.query.trim() : ''
  if (!query || query.length > 2048) throw new SearxngError('SearXNG requires a query between 1 and 2,048 characters.')
  const requestedLimit = request.maxResults
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, maxResults) : maxResults
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'json')

  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'manual',
      signal: combined,
    })
    return mapResults(await readJson(response), limit)
  } catch (error) {
    if (signal?.aborted) throw new SearxngError('SearXNG search was canceled.', 'WEB_ABORTED')
    if (timeout.aborted) throw new SearxngError(`SearXNG did not respond within ${timeoutMs} ms. Check that the server is reachable from the Harness host.`, 'WEB_TIMEOUT')
    if (error instanceof SearxngError) throw error
    throw new SearxngError('Could not reach or read from SearXNG. Check the URL, network/firewall, and TLS certificate from the Harness host.')
  }
}
