'use client'

import { FieldLabel } from '@payloadcms/ui'
import type { CheckboxFieldClient, FieldLabelClientProps, TextFieldClient } from 'payload'
import React, { useEffect, useId, useState } from 'react'
import styles from './MeanpackCropFieldLabel.module.css'

type Props = FieldLabelClientProps<CheckboxFieldClient | TextFieldClient> & { help: string }

export function MeanpackCropFieldLabel({ field, path, help }: Props) {
  const [open, setOpen] = useState(false)
  const helpId = useId()
  const label = field?.label

  useEffect(() => {
    if (!open) return

    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [open])

  return <div
    className={styles.label}
    onPointerLeave={(event) => {
      if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) setOpen(false)
    }}
  >
    <FieldLabel label={label || undefined} localized={field?.localized} path={path} required={field?.required} />
    <button
      type="button"
      className={styles.trigger}
      aria-label={typeof label === 'string' ? `Help for ${label}` : 'Help for this field'}
      aria-describedby={helpId}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setOpen(true) }}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={(event) => {
        event.currentTarget.focus()
        setOpen(true)
      }}
    >
      <span aria-hidden="true">?</span>
    </button>
    <span className={styles.tooltip} id={helpId} role="tooltip" hidden={!open}>{help}</span>
  </div>
}
