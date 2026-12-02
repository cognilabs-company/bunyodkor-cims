import * as Popover from '@radix-ui/react-popover'
import * as React from 'react'
import { Check, ChevronDown } from 'lucide-react'

import { cn } from '@/lib/utils'
import { hiddenNativeClass, useNativeBridge } from '@/components/ui/native-bridge'

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  contentClassName?: string
}

interface ParsedOption {
  value: string
  label: React.ReactNode
  text: string
  disabled: boolean
  group?: string
}

const nodeText = (node: React.ReactNode): string => {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  if (React.isValidElement(node))
    return nodeText((node.props as { children?: React.ReactNode }).children)
  return ''
}

/** Reads <option>/<optgroup> children (through arrays and fragments). */
function parseOptions(children: React.ReactNode, group?: string): ParsedOption[] {
  const out: ParsedOption[] = []
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return
    const props = child.props as {
      children?: React.ReactNode
      value?: unknown
      label?: unknown
      disabled?: boolean
    }
    if (child.type === React.Fragment) {
      out.push(...parseOptions(props.children, group))
    } else if (child.type === 'optgroup') {
      out.push(...parseOptions(props.children, String(props.label ?? '')))
    } else if (child.type === 'option') {
      const text = nodeText(props.children)
      out.push({
        value: props.value !== undefined ? String(props.value) : text,
        label: props.children,
        text,
        disabled: !!props.disabled,
        group,
      })
    }
  })
  return out
}

/**
 * Dropdown drawn in the app's own style (same popover look as SearchableSelect)
 * instead of the browser's option list.
 *
 * It keeps the <select> API: pass <option> children and use `value`/`onChange`
 * or react-hook-form `register` exactly as before — a hidden native <select>
 * holds the value and fires the change event.
 *
 * Keyboard: Enter/Space/↓ opens, ↑/↓ move, Enter picks, Escape closes, typing
 * a letter jumps to the next option starting with it.
 */
const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      contentClassName,
      children,
      id,
      disabled,
      value: controlledValue,
      onBlur,
      'aria-invalid': ariaInvalid,
      ...props
    },
    ref
  ) => {
    const { setRef, value, commit, blur } = useNativeBridge<HTMLSelectElement>(
      ref,
      controlledValue
    )
    const options = React.useMemo(() => parseOptions(children), [children])
    const selected = options.find((o) => o.value === value)

    const [open, setOpen] = React.useState(false)
    const [active, setActive] = React.useState(-1)
    const listRef = React.useRef<HTMLDivElement | null>(null)
    const triggerRef = React.useRef<HTMLButtonElement | null>(null)

    const firstEnabled = (from: number, step: 1 | -1) => {
      for (let i = from; i >= 0 && i < options.length; i += step)
        if (!options[i].disabled) return i
      return -1
    }

    React.useEffect(() => {
      if (!open) return
      const idx = options.findIndex((o) => o.value === value)
      setActive(idx >= 0 ? idx : firstEnabled(0, 1))
      const frame = requestAnimationFrame(() => {
        listRef.current?.focus()
        listRef.current
          ?.querySelector('[data-selected="true"]')
          ?.scrollIntoView({ block: 'center' })
      })
      return () => cancelAnimationFrame(frame)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    React.useEffect(() => {
      if (!open || active < 0) return
      listRef.current
        ?.querySelector(`[data-index="${active}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }, [active, open])

    const pick = (option: ParsedOption) => {
      if (option.disabled) return
      if (option.value !== value) commit(option.value)
      setOpen(false)
    }

    const handleOpenChange = (next: boolean) => {
      setOpen(next)
      if (!next) blur()
    }

    const typeahead = (key: string) => {
      const start = active + 1
      for (let n = 0; n < options.length; n++) {
        const i = (start + n) % options.length
        const o = options[i]
        if (!o.disabled && o.text.trim().toLowerCase().startsWith(key)) {
          setActive(i)
          return
        }
      }
    }

    const handleListKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        const next = firstEnabled(active + 1, 1)
        if (next >= 0) setActive(next)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        const prev = firstEnabled(active - 1, -1)
        if (prev >= 0) setActive(prev)
      } else if (event.key === 'Home') {
        event.preventDefault()
        setActive(firstEnabled(0, 1))
      } else if (event.key === 'End') {
        event.preventDefault()
        setActive(firstEnabled(options.length - 1, -1))
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (active >= 0) pick(options[active])
      } else if (event.key === 'Tab') {
        setOpen(false)
      } else if (event.key.length === 1 && /\S/.test(event.key)) {
        typeahead(event.key.toLowerCase())
      }
    }

    const handleTriggerKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        setOpen(true)
      }
    }

    const invalid = ariaInvalid === true || ariaInvalid === 'true'

    return (
      <>
        <Popover.Root open={open} onOpenChange={handleOpenChange}>
          <Popover.Trigger asChild>
            <button
              ref={triggerRef}
              id={id}
              type="button"
              disabled={disabled}
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-invalid={invalid || undefined}
              onKeyDown={handleTriggerKeyDown}
              className={cn(
                'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background pl-3 pr-2.5 py-1 text-left text-sm text-foreground shadow-sm transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 data-[state=open]:border-primary data-[state=open]:ring-2 data-[state=open]:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input',
                invalid && 'border-red-500 hover:border-red-500',
                className
              )}
            >
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  (!selected || selected.value === '') && 'text-muted-foreground'
                )}
              >
                {selected ? selected.label : (options[0]?.label ?? '')}
              </span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                  open && 'rotate-180'
                )}
              />
            </button>
          </Popover.Trigger>

          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={12}
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                triggerRef.current?.focus()
              }}
              className={cn(
                'z-[10030] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg outline-none',
                contentClassName
              )}
              style={{
                minWidth: 'var(--radix-popover-trigger-width)',
                maxWidth: 'min(28rem, calc(100vw - 24px))',
              }}
            >
              <div
                ref={listRef}
                role="listbox"
                tabIndex={0}
                onKeyDown={handleListKeyDown}
                className="max-h-72 overflow-y-auto p-1 outline-none"
              >
                {options.length === 0 && (
                  <div className="px-3 py-4 text-center text-sm text-muted-foreground">
                    —
                  </div>
                )}
                {options.map((option, index) => {
                  const isSelected = option.value === value
                  const isActive = index === active
                  const showGroup =
                    option.group && option.group !== options[index - 1]?.group
                  return (
                    <React.Fragment key={`${index}-${option.value}`}>
                      {showGroup && (
                        <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:pt-1">
                          {option.group}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={isSelected}
                        aria-disabled={option.disabled || undefined}
                        disabled={option.disabled}
                        data-index={index}
                        data-selected={isSelected}
                        onMouseEnter={() => !option.disabled && setActive(index)}
                        onClick={() => pick(option)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors',
                          isActive && !isSelected && 'bg-muted/70',
                          isSelected && 'bg-primary/10 font-medium text-primary',
                          isSelected && isActive && 'bg-primary/15',
                          option.disabled && 'cursor-default opacity-50'
                        )}
                      >
                        <Check
                          className={cn(
                            'h-4 w-4 shrink-0 text-primary transition-opacity',
                            isSelected ? 'opacity-100' : 'opacity-0'
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {option.label}
                        </span>
                      </button>
                    </React.Fragment>
                  )
                })}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <select
          {...props}
          ref={setRef}
          value={controlledValue}
          disabled={disabled}
          onBlur={onBlur}
          tabIndex={-1}
          aria-hidden
          className={hiddenNativeClass}
        >
          {children}
        </select>
      </>
    )
  }
)
Select.displayName = 'Select'

export { Select }
