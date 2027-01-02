'use client'

import { FieldLabel } from '@payloadcms/ui'
import type { TextFieldLabelClientComponent } from 'payload'
import { useEffect, useId, useState } from 'react'

type AltTextLabelProps = {
  label: string
  path?: string
  localized?: boolean
  required?: boolean
  hasPlaceholders?: boolean
}

export function AltTextLabel({ label, path, localized, required, hasPlaceholders }: AltTextLabelProps) {
  const id = useId()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [open])

  return (
    <div
      className="cms-alt-text-label"
      onMouseLeave={event => {
        if (!event.currentTarget.contains(document.activeElement)) setOpen(false)
      }}
    >
      <FieldLabel
        htmlFor={path && `field-${path.replaceAll('.', '__')}`}
        label={label}
        localized={localized}
        required={required}
      />
      <button
        type="button"
        aria-label="About alt text"
        aria-describedby={id}
        onMouseEnter={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={event => {
          event.currentTarget.focus()
          setOpen(true)
        }}
      >
        ?
      </button>
      <span id={id} role="tooltip" hidden={!open}>
        Describe what the image shows for people using screen readers.
        {required ? ' Use a short description in the selected language.'
          : ' For decorative images, leave this blank if the field allows it.'}
        {hasPlaceholders && ' Keep any placeholders in the description.'}
      </span>
    </div>
  )
}

export const NativeAltTextLabel: TextFieldLabelClientComponent = ({ field, path }) => (
  <AltTextLabel label="Alt text" path={path} localized={field?.localized} required={field?.required} />
)
