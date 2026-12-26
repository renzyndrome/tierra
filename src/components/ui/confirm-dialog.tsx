// In-app dialogs in place of window.confirm() and window.prompt().
// DialogsProvider is mounted once in __root.tsx.

import * as React from 'react'

import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog'
import { Input } from './input'

export interface ConfirmOptions {
  title: string
  description?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
}

export interface TextPromptOptions {
  title: string
  confirmLabel: string
  cancelLabel?: string
  defaultValue?: string
  /** Default true: a blank value cannot be submitted. */
  required?: boolean
  /** Shows a value to copy: no cancel button. */
  readOnly?: boolean
}

type Request =
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: 'prompt'; options: TextPromptOptions; resolve: (value: string | null) => void }

interface DialogsApi {
  open: (request: Request) => void
  cancel: (request: Request) => void
}

const DialogsContext = React.createContext<DialogsApi | null>(null)

function dismiss(request: Request) {
  if (request.kind === 'confirm') request.resolve(false)
  else request.resolve(null)
}

function RequestDialog({ request, onDone }: { request: Request; onDone: () => void }) {
  const { options } = request
  const [value, setValue] = React.useState(request.kind === 'prompt' ? (request.options.defaultValue ?? '') : '')
  const isPrompt = request.kind === 'prompt'
  const required = request.kind === 'prompt' && (request.options.required ?? true)
  const readOnly = request.kind === 'prompt' && Boolean(request.options.readOnly)
  const description = request.kind === 'confirm' ? request.options.description : undefined
  const destructive = request.kind === 'confirm' && request.options.destructive
  const blocked = required && !value.trim()

  const cancel = () => {
    dismiss(request)
    onDone()
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    // A dialog opened from inside a form must not submit that form too.
    event.stopPropagation()
    if (blocked) return
    if (request.kind === 'confirm') request.resolve(true)
    else request.resolve(value)
    onDone()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && cancel()}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-md"
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <form onSubmit={submit} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle className="leading-snug break-words">{options.title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {isPrompt && (
            <Input
              aria-label={options.title}
              value={value}
              required={required}
              readOnly={readOnly}
              onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => e.target.select()}
            />
          )}
          <DialogFooter>
            {!readOnly && (
              <Button type="button" variant="outline" onClick={cancel}>
                {options.cancelLabel ?? 'Cancel'}
              </Button>
            )}
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={blocked}>
              {options.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DialogsProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = React.useState<{ id: number; request: Request } | null>(null)
  const pending = React.useRef<Request | null>(null)
  const nextId = React.useRef(0)

  const api = React.useMemo<DialogsApi>(
    () => ({
      open: (request) => {
        if (pending.current) dismiss(pending.current)
        pending.current = request
        setCurrent({ id: ++nextId.current, request })
      },
      cancel: (request) => {
        if (pending.current !== request) return
        dismiss(request)
        pending.current = null
        setCurrent(null)
      },
    }),
    [],
  )

  const done = React.useCallback(() => {
    pending.current = null
    setCurrent(null)
  }, [])

  return (
    <DialogsContext.Provider value={api}>
      {children}
      {current && <RequestDialog key={current.id} request={current.request} onDone={done} />}
    </DialogsContext.Provider>
  )
}

/** Opens a request. A caller that unmounts (e.g. browser Back) cancels it. */
function useDialogRequest() {
  const api = React.useContext(DialogsContext)
  if (!api) throw new Error('Dialog hooks require DialogsProvider')
  const own = React.useRef<Request | null>(null)

  React.useEffect(
    () => () => {
      if (own.current) api.cancel(own.current)
    },
    [api],
  )

  return React.useCallback(
    (request: Request) => {
      own.current = request
      api.open(request)
    },
    [api],
  )
}

export function useConfirm() {
  const open = useDialogRequest()
  return React.useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => open({ kind: 'confirm', options, resolve })),
    [open],
  )
}

export function useTextPrompt() {
  const open = useDialogRequest()
  return React.useCallback(
    (options: TextPromptOptions) =>
      new Promise<string | null>((resolve) => open({ kind: 'prompt', options, resolve })),
    [open],
  )
}
