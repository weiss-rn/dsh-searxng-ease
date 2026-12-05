import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { resolveSearchUrl, RESPONSE_LIMIT, searchSearxng } from '../searxng.js'

async function serve(t, handler) {
  const server = createServer(handler)
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  t.after(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  return `http://127.0.0.1:${server.address().port}`
}

function sendJson(res, results) {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ results }))
}

test('accepts LAN, IPv6, and proxy prefixes without duplicating /search', () => {
  for (const [input, expected] of [
    [' http://192.168.1.50:8080 ', 'http://192.168.1.50:8080/search'],
    ['http://[fd00::1]:8080/', 'http://[fd00::1]:8080/search'],
    ['https://search.example.test/searxng/', 'https://search.example.test/searxng/search'],
    ['https://search.example.test/searxng/search/', 'https://search.example.test/searxng/search'],
  ]) assert.equal(resolveSearchUrl(input).href, expected)
  assert.equal(resolveSearchUrl('  '), undefined)
})

test('rejects non-HTTP and ambiguous or credential-bearing URLs', () => {
  for (const input of ['192.168.1.50:8080', 'file:///tmp/search', 'http:///host', 'http://host:99999',
    'http://user:pass@host', 'http://@host', 'http://host/path?', 'http://host/#', 'http://host\\foo']) {
    assert.throws(() => resolveSearchUrl(input), /full HTTP\(S\)/u)
  }
})

test('sends a search to the configured path, URL-encodes input, and maps bounded sources', async t => {
  let request
  const baseUrl = await serve(t, (req, res) => {
    request = req
    sendJson(res, [
      { url: 'javascript:void(0)', title: 'invalid link' },
      null,
      { url: 'https://alice:pass@example.test/hidden' },
      { url: 'https://example.test/start#one', title: '  A   guide ', content: 'First line\n中文' },
      { url: 'https://example.test/start#duplicate', title: 'Duplicate' },
      { url: 'https://example.test/next' },
      { url: 'https://example.test/too-many' },
    ])
  })
  const query = 'SearXNG & q=中文?#'
  const result = await searchSearxng({ baseUrl: `${baseUrl}/prefix/`, maxResults: 3 }, { query, maxResults: 2 })
  const url = new URL(request.url, baseUrl)
  assert.equal(request.method, 'GET')
  assert.equal(request.headers.accept, 'application/json')
  assert.equal(url.pathname, '/prefix/search')
  assert.deepEqual([...url.searchParams], [['q', query], ['format', 'json']])
  assert.deepEqual(result, {
    sources: [
      { url: 'https://example.test/start#one', title: 'A guide', snippet: 'First line 中文' },
      { url: 'https://example.test/next' },
    ],
    truncated: true,
  })
})

test('caps long fields and reports truncation only for extra distinct sources', async t => {
  const baseUrl = await serve(t, (_, res) => sendJson(res, [
    { url: 'https://example.test/', title: 'a'.repeat(300), content: 'b'.repeat(1000) },
    { url: 'https://example.test/#dup' },
  ]))
  const result = await searchSearxng({ baseUrl, maxResults: 1 }, { query: 'test', maxResults: 50 })
  assert.equal(result.truncated, false)
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].title.length, 240)
  assert.equal(result.sources[0].snippet.length, 800)
})

test('an empty result list is a successful search', async t => {
  const baseUrl = await serve(t, (_, res) => sendJson(res, []))
  assert.deepEqual(await searchSearxng({ baseUrl }, { query: 'test' }), { sources: [], truncated: false })
})

test('403 and HTML responses explain the JSON requirement', async t => {
  const baseUrl = await serve(t, (req, res) => {
    res.writeHead(req.url.startsWith('/denied/') ? 403 : 200, { 'content-type': 'text/html' })
    res.end('<h1>Example proxy page</h1>')
  })
  await assert.rejects(searchSearxng({ baseUrl: `${baseUrl}/denied` }, { query: 'test' }), /HTTP 403.+search\.formats/)
  await assert.rejects(searchSearxng({ baseUrl }, { query: 'test' }), /did not return JSON/)
})

test('does not follow redirects or treat an unexpected JSON object as search results', async t => {
  let calls = 0
  const baseUrl = await serve(t, (req, res) => {
    calls++
    if (req.url.startsWith('/redirect/')) {
      res.writeHead(302, { location: '/elsewhere' }).end()
    } else {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"login": true}')
    }
  })
  await assert.rejects(searchSearxng({ baseUrl: `${baseUrl}/redirect` }, { query: 'test' }), /redirects are not followed/)
  assert.equal(calls, 1)
  await assert.rejects(searchSearxng({ baseUrl }, { query: 'test' }), /did not contain a results array/)
})

test('bounds chunked response size without a Content-Length header', async t => {
  const baseUrl = await serve(t, (_, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"results":[')
    res.end(' '.repeat(RESPONSE_LIMIT))
  })
  await assert.rejects(searchSearxng({ baseUrl }, { query: 'test' }), /exceeded the 2 MiB limit/)
})

test('times out while reading the body and honors caller cancellation', async t => {
  const controller = new AbortController()
  const baseUrl = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).flushHeaders()
    if (req.url.startsWith('/cancel/')) controller.abort()
  })
  await assert.rejects(searchSearxng({ baseUrl, timeoutMs: 50 }, { query: 'test' }), { code: 'WEB_TIMEOUT' })
  await assert.rejects(searchSearxng({ baseUrl: `${baseUrl}/cancel` }, { query: 'test' }, controller.signal), { code: 'WEB_ABORTED' })
})
