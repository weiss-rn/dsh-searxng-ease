import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as bridge from '../index.js'

// Run with the installed Harness's Node runtime (Electron in Node mode for Desktop).
const hostRequire = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
const load = name => import(pathToFileURL(hostRequire.resolve(name)).href)
const { Context } = await load('@deepseek-ai/cordis')
const { WebRuntime } = await load('@deepseek-ai/dsh-web')
const { applyWebSearchTool } = await load('@deepseek-ai/dsh-tool-web')
const ctx = new Context()
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname !== '/searxng/search' || url.searchParams.get('format') !== 'json') {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ results: [{
    url: 'https://example.org/result', title: 'Example', content: url.searchParams.get('q'),
  }] }))
})

try {
  await ctx.plugin(WebRuntime, { searchProvider: 'searxng-lan' })
  const empty = ctx.plugin(bridge, {})
  await empty
  assert.equal(ctx.web.listProviders().search[0].id, 'searxng-lan')
  await assert.rejects(ctx.web.search({ query: 'no URL yet' }), { code: 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE' })
  const stopped = await empty
  await stopped.dispose()
  assert.equal(ctx.web.listProviders().search.length, 0)

  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  const baseUrl = `http://127.0.0.1:${server.address().port}/searxng`
  await ctx.plugin(bridge, { baseUrl })
  assert.equal(await ctx.web.searchReady(), true)
  assert.deepEqual(await ctx.web.search({ query: 'LAN example' }), {
    sources: [{ url: 'https://example.org/result', title: 'Example', snippet: 'LAN example' }],
    truncated: false,
  })

  let tool
  applyWebSearchTool({
    web: ctx.web,
    systemPrompt: { section() {}, getSectionOrder: () => 0 },
    tools: { register(definition) { tool = definition } },
  }, 10, 5, 1200, 20_000, false)
  assert.equal(tool.name, 'web_search')
  const result = await tool.execute({ queries: ['using the built-in tool'] }, { signal: AbortSignal.timeout(3000) })
  assert.deepEqual(result.sources, [{ url: 'https://example.org/result', title: 'Example', snippet: 'using the built-in tool' }])
  console.log('Harness Cordis registration, cleanup, provider routing and built-in web_search passed.')
} finally {
  if (server.listening) {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  await ctx.fiber.dispose()
}
