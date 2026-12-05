# SearXNG bridge for DeepSeek Harness

Use Harness’s built-in `web_search` with a SearXNG server you already run. The Harness host sends the query directly to your configured server and receives source links and snippets. The bridge does not start or download SearXNG, require a DeepSeek search API key, or change `web_fetch`.

## Set up

1. If the plugin is not installed, open **Plugins → Add plugin → Install a third-party plugin** and enter the absolute path to this bundle directory (the one containing the manifest). On this machine that is `C:\Saturn-Tools\dsh-searxng-ease`. An installation from the local directory is linked, so leave it in place.
2. On the **SearXNG server**, add `json` to `search.formats` in its `settings.yml`. Merge this with the server’s existing search settings and restart SearXNG after saving:

   ```yaml
   search:
     formats:
       - html
       - json
   ```

3. In Harness, open **Plugins → SearXNG bridge**. Enter your real **SearXNG URL** and select **Save URL**. Examples: `http://192.168.1.50:8080` or `https://search.example.org/searxng`. The bridge appends `/search` if it is not already present. The address must be reachable from the machine running Harness, not just from the browser.
4. Open **Plugins → Built-in plugin settings → Web search and fetch**. Set **Web search provider** to **SearXNG bridge** and click **Save**. Leave **Web fetch provider** unchanged. In a session whose agent preset has `web_search`, ask: “Use `web_search` to find the SearXNG Search API docs and cite the links.” With **SearXNG bridge** still selected, check that the chat shows a successful `web_search` tool call.

The bridge starts with an empty URL and does not replace your current provider automatically. To stop using it, switch to another **Web search provider** before disabling or removing the bundle.

## Troubleshooting

Test from the Harness host. Replace the example IP and port with your own, and keep any reverse-proxy prefix before `/search`:

```sh
curl "http://192.168.1.50:8080/search?q=searxng&format=json"
```

| What you see | What to check |
| --- | --- |
| HTTP 403 | Enable `json` under `search.formats`. If already enabled, check the SearXNG or reverse-proxy access rules. |
| HTTP 200 with HTML, or HTTP 401 | Use the actual SearXNG endpoint, not a login page. The bridge does not send login cookies or credentials. |
| HTTP 404 or a redirect | Check the port, path prefix, and scheme. Use the final address; the bridge does not follow redirects. |
| Timeout or connection failure | Check that the service listens on a LAN-reachable address and that the port and firewall allow the Harness host. For HTTPS, use a certificate trusted by the Harness host. |
| Provider shown but unavailable | Open **SearXNG bridge** and make sure the server URL is saved and nonempty. |
| Provider not shown | Make sure the bundle is enabled. If Harness reports that a restart is required, restart it. |

Only use a SearXNG server you trust. It receives search terms and may send them to its configured upstream engines. Use HTTPS on untrusted networks. No browser CORS configuration is needed because requests originate from the Harness host. The bridge uses one request per search, with a 15-second default timeout, a 2 MiB response limit, and up to 10 distinct sources by default.

See the [SearXNG Search API documentation](https://docs.searxng.org/dev/search_api.html). Run `npm test` from the source directory to test against a mock SearXNG server. The bundle targets Harness 0.2.2-rc.5 and later 0.2.x releases; it has no npm runtime dependencies of its own.
