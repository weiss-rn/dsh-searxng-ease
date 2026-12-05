import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DEFAULT_MAX_RESULTS, DEFAULT_TIMEOUT_MS, SearxngError, searchSearxng } from './searxng.js'

// Linked bundles live outside the profile's node_modules. Use the Harness's
// bundled packages so the plugin works without npm dependencies of its own.
function resolveHostPackage(specifier) {
  const installDir = process.env.DSH_INSTALL_DIR
  const anchors = [installDir && resolve(installDir, 'package.json'), process.argv[1], import.meta.url]
  for (const anchor of anchors) {
    if (!anchor) continue
    try {
      return pathToFileURL(createRequire(anchor).resolve(specifier)).href
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error
    }
  }
  throw new Error(`Cannot resolve ${specifier} from this DeepSeek Harness installation.`)
}

const { default: Schema } = await import(resolveHostPackage('@deepseek-ai/schemastery'))
const { WebError } = await import(resolveHostPackage('@deepseek-ai/dsh-web'))

export const name = 'dsh-searxng-ease'
export const inject = ['web']
export const Config = Schema.object({
  baseUrl: Schema.string().default('').volatile()
    .description('Full HTTP or HTTPS URL of your SearXNG server, e.g. http://192.168.1.50:8080. Leave blank until configured.'),
  timeoutMs: Schema.natural().min(1000).max(60_000).default(DEFAULT_TIMEOUT_MS).volatile()
    .description('Time limit for one search, in milliseconds (1,000–60,000).'),
  maxResults: Schema.natural().min(1).max(50).default(DEFAULT_MAX_RESULTS).volatile()
    .description('Maximum number of sources returned for each query (1–50).'),
})

export function apply(ctx, config) {
  ctx.effect(() => ctx.web.registerSearchProvider({
    id: 'searxng-lan',
    title: 'SearXNG bridge',
    description: {
      en: 'Sends search terms to the server you set in Plugins → SearXNG bridge. The server must allow JSON search.',
      zh: '将搜索词发送到在「插件 → SearXNG 桥接」中配置的服务器。服务器必须启用 JSON 搜索。',
    },
    available: () => Boolean(config.baseUrl.get()?.trim()),
    async search(request, signal) {
      try {
        return await searchSearxng({
          baseUrl: config.baseUrl.get(),
          timeoutMs: config.timeoutMs.get(),
          maxResults: config.maxResults.get(),
        }, request, signal)
      } catch (error) {
        if (!(error instanceof SearxngError)) throw error
        throw new WebError(error.message, error.code)
      }
    },
  }))
}
