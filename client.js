window.__ModuleLoader__.load({
  id: 'dsh-searxng-ease',
  factory(require) {
    const { createElement: h, useCallback, useId, useState, useSyncExternalStore } = require('react')
    const id = 'dsh-searxng-ease'
    const slot = 'plugins.bundle.config'
    const copy = {
      en: {
        label: 'SearXNG URL',
        hint: 'Use a LAN IP or hostname reachable from the Harness host. Add json to search.formats on that SearXNG server.',
        next: 'After saving the URL, select SearXNG bridge as the Web search provider in Plugins → Built-in plugin settings → Web search and fetch, then click Save.',
        save: 'Save URL', clear: 'Clear URL', saving: 'Saving…',
        saved: 'URL saved. The connection has not been tested.',
        clearWarning: 'Clearing the URL stops SearXNG searches. Switch providers first if the bridge is selected.',
        cleared: 'URL cleared. Switch providers if the bridge was selected.',
        invalid: 'Enter a full HTTP or HTTPS URL without credentials, a query, or a fragment.',
        refused: 'Could not save the URL. Reopen this plugin page and try again.',
        changed: 'The stored configuration changed. Reopen this plugin page before editing it again.',
        loading: 'Loading SearXNG settings…', unavailable: 'The bridge settings are not available. Make sure the plugin is enabled.',
        readonly: 'This profile does not allow settings edits.',
      },
      zh: {
        label: 'SearXNG 地址',
        hint: '填写 Harness 主机可访问的局域网 IP 或主机名，并在 SearXNG 服务器的 search.formats 中加入 json。',
        next: '保存地址后，前往「插件 → 内置插件设置 → 网页搜索与获取」，将网页搜索提供方设为 SearXNG bridge，再点击保存。',
        save: '保存地址', clear: '清除地址', saving: '正在保存…',
        saved: '地址已保存，尚未测试连接。',
        clearWarning: '清除地址会停止 SearXNG 搜索。如果正在使用此桥接，请先切换提供方。',
        cleared: '地址已清除。如果正在使用此桥接，请切换提供方。',
        invalid: '请输入完整的 HTTP 或 HTTPS 地址，不要包含凭据、查询参数或片段。',
        refused: '无法保存地址。请重新打开此插件页面并重试。',
        changed: '配置已更改。请重新打开此插件页面后再编辑。',
        loading: '正在加载 SearXNG 设置…', unavailable: '桥接设置不可用，请确保插件已启用。',
        readonly: '此配置档案不允许编辑设置。',
      },
    }
    const css = `
      .dsh-searxng-form { display: grid; gap: 8px; max-width: 540px; padding: 4px 0; }
      .dsh-searxng-form label { font-size: 14px; font-weight: 500; }
      .dsh-searxng-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .dsh-searxng-controls input, .dsh-searxng-controls button {
        min-height: 34px; box-sizing: border-box; padding: 6px 10px; border-radius: var(--dsw-radius-md, 8px);
        color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l2); font: inherit; font-size: 13px;
      }
      .dsh-searxng-controls input { flex: 1 1 220px; min-width: 0; }
      .dsh-searxng-controls button:not(:disabled) { cursor: pointer; }
      .dsh-searxng-controls button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .dsh-searxng-controls button:disabled { opacity: .6; }
      .dsh-searxng-controls :focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .dsh-searxng-form p { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .dsh-searxng-form p[data-error] { color: var(--dsw-alias-state-error-primary); }
    `

    function validUrl(value) {
      if (!value) return true
      const authority = /^https?:\/\/([^/]+)/i.exec(value)?.[1]
      return Boolean(authority && !authority.includes('@') && !/[\\?#\s]/u.test(value) && URL.canParse(value))
    }

    function Settings({ t, formModel }) {
      const subscribe = useCallback(listener => formModel.subscribe(listener), [formModel])
      const read = useCallback(() => formModel.getSnapshot(), [formModel])
      const state = useSyncExternalStore(subscribe, read)
      const inputId = useId()
      const [draft, setDraft] = useState(null)
      const [saving, setSaving] = useState(false)
      const [note, setNote] = useState(null)
      const current = state.value?.baseUrl ?? ''
      const text = draft?.text ?? current
      const editable = state.status === 'ready' && state.writable
      const dirty = text.trim() !== current
      const status = state.status === 'loading' ? 'loading' : state.status !== 'ready' ? 'unavailable' : !editable ? 'readonly' : null

      async function save(event) {
        event.preventDefault()
        if (!editable || !dirty || saving) return
        const value = text.trim()
        if (!validUrl(value)) return setNote('invalid')
        if (draft?.revision !== state.revision) return setNote('changed')
        setSaving(true)
        setNote(null)
        try {
          const accepted = await formModel.mutate([{ op: 'set', path: ['baseUrl'], value }], state.revision)
          if (!accepted) return setNote('refused')
          setDraft(null)
          setNote(value ? 'saved' : 'cleared')
        } catch {
          setNote('refused')
        } finally {
          setSaving(false)
        }
      }

      const error = note === 'invalid' || note === 'changed' || note === 'refused'
      const clearing = dirty && !text.trim()
      const statusId = `${inputId}-status`
      const message = status ?? note ?? (clearing ? 'clearWarning' : null)
      return h('form', { className: 'dsh-searxng-form', onSubmit: save, noValidate: true },
        h('style', null, css),
        h('label', { htmlFor: inputId }, t('label')),
        h('div', { className: 'dsh-searxng-controls' },
          h('input', {
            id: inputId, type: 'url', value: text, placeholder: 'http://192.168.1.50:8080', maxLength: 2048,
            autoComplete: 'off', spellCheck: false, disabled: !editable || saving,
            'aria-describedby': `${inputId}-hint${error ? ` ${statusId}` : ''}`,
            'aria-invalid': note === 'invalid' || undefined,
            onChange: event => {
              setDraft({ text: event.target.value, revision: draft?.revision ?? state.revision })
              setNote(null)
            },
          }),
          h('button', { type: 'submit', disabled: !editable || !dirty || saving }, t(saving ? 'saving' : clearing ? 'clear' : 'save'))),
        h('p', { id: `${inputId}-hint` }, t('hint')),
        h('p', null, t('next')),
        h('p', { role: 'status', id: statusId, 'data-error': (!status && error) || undefined }, message ? t(message) : ''))
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, copy))
        ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot, key: id, locale: id,
          inject: () => ({ formModel: ctx.configForms.get(id) }),
        }, Settings)))
      },
    }
  },
})
