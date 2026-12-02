/**
 * Client half of the composer-tag bundle.
 *
 * One control, two seats: `conversation.hero.options` puts the tag dropdown to
 * the right of the workspace and agent-preset controls on a blank New Session,
 * and `conversation.input.right` keeps it in the composer toolbar once that row
 * unmounts after the first message. Only one of the two renders at a time: the
 * hero seat publishes its presence, the toolbar seat hides while it is up.
 *
 * Selecting a tag rewrites the draft through the public `inputActions.setDraft`
 * face (the same call the composer uses for persisted drafts): the draft body
 * gets the tag's prefix line and one `N. ` number per line. Because the numbers
 * live in the draft text, the message that arrives at the Host is already the
 * requested shape, and Shift+Enter or a multi-line paste only needs one
 * reconcile pass to number the new line. The decoration is idempotent, so
 * ordinary typing never rewrites the draft.
 */

window.__ModuleLoader__.load({
  id: 'dsh-composer-tags',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    /** Tag rows in menu order. `prefix` is both the label's sent text and the draft prefix line. */
    const TAGS = [
      { mode: 'requirement', label: '需求', prefix: '需求：' },
      { mode: 'bug', label: 'BUG', prefix: 'BUG：' },
      { mode: 'design', label: '设计', prefix: '仅设计：' },
    ]

    const BY_MODE = new Map(TAGS.map(tag => [tag.mode, tag]))
    const PREFIXES = TAGS.map(tag => tag.prefix)

    /**
     * Selected tag per Session. Nothing is selected until the user picks one,
     * and a tag never travels into another Session's draft: switching Sessions
     * therefore cannot decorate text the user did not tag.
     */
    const selectionBySession = new Map()
    const selectionListeners = new Set()

    function subscribeSelection(listener) {
      selectionListeners.add(listener)
      return () => { selectionListeners.delete(listener) }
    }

    function readSelection(sessionId) {
      const mode = selectionBySession.get(sessionId)
      return mode === undefined ? null : mode
    }

    function writeSelection(sessionId, next) {
      if (readSelection(sessionId) === next) return
      if (next === null) selectionBySession.delete(sessionId)
      else selectionBySession.set(sessionId, next)
      for (const listener of [...selectionListeners]) listener()
    }

    /** Presence of the New Session row, which owns the same control while it is up. */
    let heroSeats = 0
    const heroListeners = new Set()

    function subscribeHero(listener) {
      heroListeners.add(listener)
      return () => { heroListeners.delete(listener) }
    }

    function readHero() {
      return heroSeats > 0
    }

    function noteHero(delta) {
      heroSeats = Math.max(0, heroSeats + delta)
      for (const listener of [...heroListeners]) listener()
    }

    /**
     * IME composition state. Decorating the draft while a composition is open
     * would replace the editor document mid-keystroke, so the reconcile pass
     * waits for `compositionend`.
     */
    let composing = false
    const composingListeners = new Set()

    function subscribeComposing(listener) {
      composingListeners.add(listener)
      return () => { composingListeners.delete(listener) }
    }

    function readComposing() {
      return composing
    }

    function noteComposing(next) {
      if (next === composing) return
      composing = next
      for (const listener of [...composingListeners]) listener()
    }

    /**
     * Split a tagged draft into its prefix line and the rest (the rest keeps
     * the line break that follows the prefix, if any).
     * @param text - draft text.
     * @returns the recognized prefix, the remaining text, and whether one matched.
     */
    function splitTagged(text) {
      for (const prefix of PREFIXES) {
        if (text === prefix) return { prefix, rest: '', tagged: true }
        if (text.startsWith(prefix)) return { prefix, rest: text.slice(prefix.length), tagged: true }
      }
      return { prefix: '', rest: text, tagged: false }
    }

    /**
     * Drop one leading `N. ` numbering token. The space is required so ordinary
     * text such as `3.14` keeps its digits.
     * @param line - one draft line.
     * @returns the line without its numbering.
     */
    function stripNumber(line) {
      return line.replace(/^\d+\.\s/, '')
    }

    /** Remove the prefix line break from a tagged rest. */
    function bodyOf(rest) {
      return rest.startsWith('\n') ? rest.slice(1) : rest
    }

    /**
     * Apply a tag to plain draft text: the prefix line, then numbered lines.
     * A body with no content is left exactly as the user shaped it (only the
     * prefix line is swapped), so deleting text never summons a new number.
     * @param text - current draft text, tagged or not.
     * @param tag - selected tag row.
     * @returns the decorated draft.
     */
    function decorate(text, tag) {
      const { rest, tagged } = splitTagged(text)
      const body = bodyOf(rest)
      const lines = body.split('\n')
      const hasContent = lines.some(line => stripNumber(line).trim() !== '')
      if (!hasContent) return tagged ? tag.prefix + rest : text
      const numbered = lines.map((line, index) => `${index + 1}. ${stripNumber(line)}`)
      return tag.prefix + '\n' + numbered.join('\n')
    }

    /**
     * Remove the prefix line and the numbers this plugin writes again. Only the
     * number matching the line's own position is removed, so a number the user
     * typed elsewhere survives.
     * @param text - tagged draft text.
     * @returns the plain draft.
     */
    function undecorate(text) {
      const { rest, tagged } = splitTagged(text)
      if (!tagged) return text
      const body = bodyOf(rest)
      if (body.trim() === '') return ''
      return body.split('\n').map((line, index) => {
        const expected = `${index + 1}. `
        return line.startsWith(expected) ? line.slice(expected.length) : line
      }).join('\n')
    }

    /** Menu width and estimated height, used to keep the popup inside the viewport. */
    const MENU_WIDTH = 216
    const MENU_HEIGHT = 138

    /**
     * Every rule is scoped under `dct-` and reads theme tokens with a neutral
     * fallback, so the control follows the host in light and dark themes.
     */
    const STYLES = `
.dct-root { display: inline-flex; align-items: center; }
.dct-trigger {
  display: inline-flex; align-items: center; gap: 5px;
  height: 26px; padding: 0 6px;
  border: 1px solid transparent; border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, currentColor);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap;
  cursor: pointer;
}
.dct-trigger:hover { background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, currentColor); }
.dct-trigger:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 1px; }
.dct-trigger[data-active="true"] {
  color: var(--dsw-alias-brand-primary, currentColor);
  border-color: var(--dsw-alias-border-l1, currentColor);
  background: var(--dsw-alias-bg-layer-1, transparent);
}
.dct-glyph { flex: none; }
.dct-chevron { flex: none; opacity: 0.65; transform: translateY(0.5px); }
.dct-trigger[aria-expanded="true"] .dct-chevron { transform: translateY(0.5px) rotate(180deg); }
.dct-menu {
  position: fixed; z-index: 1200;
  display: flex; flex-direction: column; gap: 1px;
  box-sizing: border-box; width: ${MENU_WIDTH}px; padding: 4px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.25));
  border-radius: 10px;
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, Canvas));
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
  color: var(--dsw-alias-label-primary, CanvasText);
  font-size: 12.5px;
}
.dct-item {
  display: flex; align-items: center; gap: 7px;
  width: 100%; padding: 6px 7px;
  border: 0; border-radius: 7px; background: transparent;
  color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.dct-item:hover, .dct-item:focus-visible { background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.12)); outline: none; }
.dct-item[aria-checked="true"] { color: var(--dsw-alias-brand-primary, currentColor); }
.dct-check { display: inline-flex; width: 12px; flex: none; }
.dct-name { flex: none; }
.dct-preview { margin-left: auto; color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; opacity: 0.95; }
.dct-hint {
  margin-top: 3px; padding: 5px 7px 3px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.2));
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 11px; line-height: 1.35;
}
`

    /** Small tag pictogram for the trigger. */
    function glyph() {
      return h('svg', {
        className: 'dct-glyph', viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': true,
      },
      h('path', {
        d: 'M2.2 2.6h5l6.2 6.2a1.1 1.1 0 0 1 0 1.6l-3.4 3.4a1.1 1.1 0 0 1-1.6 0L2.2 7.6v-5z',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
      }),
      h('circle', { cx: 4.9, cy: 4.9, r: 0.95, fill: 'currentColor' }))
    }

    /** Disclosure chevron. */
    function chevron() {
      return h('svg', {
        className: 'dct-chevron', viewBox: '0 0 16 16', width: 11, height: 11, 'aria-hidden': true,
      }, h('path', {
        d: 'M4 6.2 8 10.2l4-4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /** Selected-row check mark. */
    function check() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': true,
      }, h('path', {
        d: 'M3.2 8.6 6.2 11.6 12.8 5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /** Subscribe one seat to its own Session's tag. */
    function useSessionTag(sessionId) {
      const subscribe = React.useCallback(listener => subscribeSelection(listener), [])
      const read = React.useCallback(() => readSelection(sessionId), [sessionId])
      return React.useSyncExternalStore(subscribe, read, read)
    }

    /** The tag control: a compact trigger plus a right-aligned popup menu. */
    function TagMenu(props) {
      const mode = useSessionTag(props.sessionId)
      const composingNow = React.useSyncExternalStore(subscribeComposing, readComposing, readComposing)
      const draft = props.useInput(state => state.draft)
      const phase = props.useInput(state => state.phase)
      const referenceCount = props.useInput(state => state.occurrences.length)
      const actions = props.inputActions
      const tag = mode === null ? null : BY_MODE.get(mode)
      const lastDraft = React.useRef(draft)
      const focusOnOpen = React.useRef(false)

      const [open, setOpen] = React.useState(false)
      const [place, setPlace] = React.useState(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)

      const measure = React.useCallback(() => {
        const element = triggerRef.current
        if (element === null) return
        const rect = element.getBoundingClientRect()
        const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
        let top = rect.bottom + 6
        if (top + MENU_HEIGHT > window.innerHeight - 8) top = Math.max(8, rect.top - MENU_HEIGHT - 6)
        setPlace({ left, top })
      }, [])

      const close = React.useCallback(() => {
        setOpen(false)
        setPlace(null)
      }, [])

      // Reconcile the draft with the selected tag. A rewrite happens only when
      // the draft is not in the selected tag's shape yet, or when its structure
      // changed (a new line, a paste, a merged line) and the numbers must
      // follow. Plain typing inside an already numbered draft never touches the
      // editor, so the caret stays put. A draft that carries reference chips or
      // quotes is left alone: replacing it would flatten those chips.
      React.useEffect(() => {
        const previous = lastDraft.current
        lastDraft.current = draft
        if (tag === null || actions === undefined) return
        if (composingNow || phase !== 'plain') return
        if (draft === '' || draft.startsWith('/')) return
        if (referenceCount > 0) return
        const current = splitTagged(draft)
        const shaped = current.tagged && current.prefix === tag.prefix
        if (shaped && draft.split('\n').length === previous.split('\n').length) return
        const next = decorate(draft, tag)
        if (next !== draft) {
          lastDraft.current = next
          actions.setDraft(next)
        }
      }, [draft, tag, phase, composingNow, actions, referenceCount])

      React.useLayoutEffect(() => {
        if (!open) return undefined
        measure()
        const onPointerDown = (event) => {
          const target = event.target
          if (menuRef.current !== null && menuRef.current.contains(target)) return
          if (triggerRef.current !== null && triggerRef.current.contains(target)) return
          close()
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          close()
          if (triggerRef.current !== null) triggerRef.current.focus()
        }
        const onViewportChange = () => close()
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', onViewportChange)
        window.addEventListener('scroll', onViewportChange, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', onViewportChange)
          window.removeEventListener('scroll', onViewportChange, true)
        }
      }, [open, close, measure])

      // Keyboard activation drops focus into the menu once it is positioned;
      // the checked row (or the first one) is the natural landing spot.
      React.useEffect(() => {
        if (!open || place === null || !focusOnOpen.current) return
        focusOnOpen.current = false
        const menuElement = menuRef.current
        if (menuElement === null) return
        const checked = menuElement.querySelector('[aria-checked="true"]')
        const first = checked !== null ? checked : menuElement.querySelector('[role="menuitemradio"]')
        if (first !== null) first.focus()
      }, [open, place])

      const choose = (nextMode) => {
        const next = nextMode === mode ? null : nextMode
        const menuFocused = menuRef.current !== null && menuRef.current.contains(document.activeElement)
        close()
        writeSelection(props.sessionId, next)
        if (menuFocused && triggerRef.current !== null) triggerRef.current.focus()
        if (actions === undefined) return
        if (phase !== 'plain' || composingNow) return
        if (referenceCount > 0) return
        if (draft.startsWith('/')) return
        const applied = next === null
          ? (draft === '' ? '' : undecorate(draft))
          : (draft === '' ? `${BY_MODE.get(next).prefix}\n1. ` : decorate(draft, BY_MODE.get(next)))
        if (applied === draft) return
        lastDraft.current = applied
        actions.setDraft(applied)
      }

      const toggle = (event) => {
        if (open) {
          close()
          return
        }
        // `detail === 0` means the click came from the keyboard; only then is
        // focus moved into the menu, so a mouse pick leaves the caret in the
        // composer and the user can keep typing.
        focusOnOpen.current = event.detail === 0
        setOpen(true)
      }

      const menu = open && place !== null
        ? ReactDOM.createPortal(
          h('div', {
            className: 'dct-menu',
            role: 'menu',
            'aria-label': '选择标签',
            ref: menuRef,
            style: { left: `${place.left}px`, top: `${place.top}px` },
            onMouseDown: event => event.preventDefault(),
            onKeyDown: (event) => {
              const menuElement = menuRef.current
              if (menuElement === null) return
              const items = Array.from(menuElement.querySelectorAll('[role="menuitemradio"]'))
              if (items.length === 0) return
              const index = items.indexOf(document.activeElement)
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                items[(index + 1) % items.length].focus()
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                items[(index - 1 + items.length) % items.length].focus()
              } else if (event.key === 'Home') {
                event.preventDefault()
                items[0].focus()
              } else if (event.key === 'End') {
                event.preventDefault()
                items[items.length - 1].focus()
              } else if (event.key === 'Tab') {
                close()
              }
            },
          },
          TAGS.map(item => h('button', {
            key: item.mode,
            type: 'button',
            role: 'menuitemradio',
            'aria-checked': mode === item.mode,
            className: 'dct-item',
            onClick: () => choose(item.mode),
          },
          h('span', { className: 'dct-check' }, mode === item.mode ? check() : null),
          h('span', { className: 'dct-name' }, item.label),
          h('span', { className: 'dct-preview' }, item.prefix))),
          h('div', { className: 'dct-hint', role: 'presentation' },
            mode === null ? '选择一个标签，草稿会自动加前缀并按行编号' : '再次点击已选标签可取消')),
          document.body,
        )
        : null

      return h('div', { className: 'dct-root' },
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'dct-trigger',
          'data-active': tag === null ? 'false' : 'true',
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-label': tag === null ? '选择标签：需求 / BUG / 设计' : `当前标签：${tag.label}`,
          title: '给这条消息打标签：需求 / BUG / 设计',
          onMouseDown: event => event.preventDefault(),
          onClick: toggle,
        },
        glyph(),
        h('span', null, tag === null ? '标签' : tag.label),
        chevron()),
        menu)
    }

    /**
     * New Session seat: right-aligned in the workspace/preset row, and the
     * owner of the control while that row is on screen.
     */
    function HeroSeat(props) {
      React.useLayoutEffect(() => {
        noteHero(1)
        return () => { noteHero(-1) }
      }, [])
      return h(TagMenu, props)
    }

    /** Composer toolbar seat: hides itself while the New Session row holds the control. */
    function ToolbarSeat(props) {
      const heroUp = React.useSyncExternalStore(subscribeHero, readHero, readHero)
      if (heroUp) return null
      return h(TagMenu, props)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-composer-tags', '')
          style.textContent = STYLES
          document.head.append(style)
          const onCompositionStart = () => noteComposing(true)
          const onCompositionEnd = () => noteComposing(false)
          document.addEventListener('compositionstart', onCompositionStart, true)
          document.addEventListener('compositionend', onCompositionEnd, true)
          return () => {
            style.remove()
            document.removeEventListener('compositionstart', onCompositionStart, true)
            document.removeEventListener('compositionend', onCompositionEnd, true)
            noteComposing(false)
          }
        }, 'composer-tags: styles and composition tracking')

        ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
          name: 'conversation.hero.options',
          id: 'dsh-composer-tags.hero',
          order: 100,
          label: '标签',
        }, HeroSeat))

        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'dsh-composer-tags.toolbar',
          order: 0,
          label: '标签',
        }, ToolbarSeat))
      },
    }
  },
})
