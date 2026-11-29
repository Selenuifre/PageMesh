import { useEffect, useRef, type JSX, type ReactNode } from 'react'

export function HelpDialog({ label, className, onClose, children }: {
  label: string
  className: string
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    element?.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true })
    return () => { element?.close() }
  }, [])
  return <dialog ref={dialog} aria-label={label} className={className}
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    {children}
  </dialog>
}
