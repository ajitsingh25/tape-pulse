import { useEffect, useRef, type ReactNode } from 'react'

interface ModalDialogProps {
  open: boolean
  onClose: () => void
  labelledBy?: string
  ariaLabel?: string
  className?: string
  children: ReactNode
}

export function ModalDialog({
  open,
  onClose,
  labelledBy,
  ariaLabel,
  className = '',
  children,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return

    const handleClose = () => {
      dialog.returnValue = ''
      onClose()
    }
    dialog.addEventListener('close', handleClose)

    // Light-dismiss fallback when closedby="any" is unsupported (per modern-web-guidance)
    let pressedOutside = false
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e) && dialog.open) {
        dialog.close()
      }
      pressedOutside = false
    }

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('pointerdown', onDown)
      dialog.addEventListener('pointerup', onUp)
    }

    return () => {
      dialog.removeEventListener('close', handleClose)
      dialog.removeEventListener('pointerdown', onDown)
      dialog.removeEventListener('pointerup', onUp)
    }
  }, [onClose])

  return (
    <dialog
      ref={ref}
      closedby="any"
      aria-labelledby={labelledBy}
      aria-label={!labelledBy ? ariaLabel : undefined}
      className={`m-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-0 text-[var(--text-primary)] shadow-[var(--shadow-elevated)] ${className}`}
    >
      {children}
    </dialog>
  )
}
