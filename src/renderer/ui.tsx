import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function plainError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : ''
  if (!message || /fetch failed|und_err|ECONN|ENOTFOUND|getaddrinfo/i.test(message)) return fallback
  return message
}

export async function runTask(
  work: () => Promise<unknown>,
  report: { onError: (message: string | null) => void; onNotice?: (message: string | null) => void },
  success?: string,
  fallback = 'That did not finish.'
): Promise<boolean> {
  try {
    await work()
    report.onError(null)
    if (success) report.onNotice?.(success)
    return true
  } catch (error) {
    report.onError(plainError(error, fallback))
    return false
  }
}

export function SelectBox<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const current = options.find((option) => option.value === value) ?? options[0]
  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [open])
  function choose(index: number) {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    setOpen(false)
  }
  return (
    <div className="selectbox" ref={root}>
      <button
        type="button"
        className="selectbox-button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => {
          setCursor(Math.max(0, options.findIndex((option) => option.value === value)))
          setOpen((next) => !next)
        }}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            setCursor((index) => {
              const next = event.key === 'ArrowDown' ? index + 1 : index - 1
              return (next + options.length) % options.length
            })
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            if (open) choose(cursor)
            else setOpen(true)
          } else if (event.key === 'Escape') setOpen(false)
          else if (event.key === 'Home') setCursor(0)
          else if (event.key === 'End') setCursor(options.length - 1)
        }}
      >
        <span>{current?.label ?? 'Choose'}</span>
      </button>
      {open ? (
        <div id={listId} className="selectbox-list" role="listbox" aria-label={label}>
          {options.map((option, index) => (
            <button
              key={String(option.value)}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={index === cursor ? 'active' : undefined}
              onMouseEnter={() => setCursor(index)}
              onClick={() => choose(index)}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function RowMenu({ label, items }: { label: string; items: Array<{ id: string; label: string; onSelect: () => void }> }) {
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState({ top: 0, left: 0, up: false })
  const [cursor, setCursor] = useState(0)
  const itemsRef = useRef(items)
  itemsRef.current = items
  function close(focusButton = true) {
    setOpen(false)
    if (focusButton) button.current?.focus()
  }
  function openAt() {
    const rect = button.current?.getBoundingClientRect()
    if (!rect) return
    const up = window.innerHeight - rect.bottom < 180
    setPlace({ top: up ? rect.top - 8 : rect.bottom + 4, left: Math.max(8, rect.right - 200), up })
    setCursor(0)
    setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    function onScroll() {
      setOpen(false)
    }
    function onPointer(event: MouseEvent) {
      const target = event.target as Node
      if (button.current?.contains(target) || menu.current?.contains(target)) return
      setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((index) => (index + 1) % itemsRef.current.length)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((index) => (index - 1 + itemsRef.current.length) % itemsRef.current.length)
      } else if (event.key === 'Home') setCursor(0)
      else if (event.key === 'End') setCursor(itemsRef.current.length - 1)
      else if (event.key === 'Enter') {
        event.preventDefault()
        itemsRef.current[cursor]?.onSelect()
        close(true)
      }
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, cursor])
  return (
    <>
      <button
        ref={button}
        className="btn-quiet"
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openAt())}
      >
        ···
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              className="row-menu"
              role="menu"
              aria-label={label}
              style={{ top: place.up ? undefined : place.top, bottom: place.up ? window.innerHeight - place.top : undefined, left: place.left }}
            >
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={index === cursor ? 'active' : undefined}
                  onMouseEnter={() => setCursor(index)}
                  onClick={() => {
                    item.onSelect()
                    close(true)
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  )
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm
}: {
  title: string
  message: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="dialog-wrap">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        <div className="actions">
          <button className="btn-quiet" type="button" onClick={onCancel}>Cancel</button>
          <button className="btn" type="button" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
