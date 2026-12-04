'use client'

import { FieldLabel } from '@payloadcms/ui'
import type { ArrayFieldClient, CheckboxFieldClient, FieldLabelClientProps, TextFieldClient } from 'payload'
import { useId } from 'react'

type Props = FieldLabelClientProps<ArrayFieldClient | CheckboxFieldClient | TextFieldClient> & { help: string }

export function FieldHelpLabel({ field, path, help }: Props) {
  const helpID = useId()
  const label = field?.label

  return (
    <span className="cms-field-help">
      <FieldLabel
        as={field?.type === 'array' ? 'span' : 'label'}
        label={label}
        localized={field?.localized}
        path={path}
        required={field?.required}
      />
      <button
        aria-label={typeof label === 'string' ? `Help for ${label}` : 'Field help'}
        className="cms-field-help__button"
        popoverTarget={helpID}
        type="button"
      >
        ?
      </button>
      <span className="cms-field-help__popover" id={helpID} popover="auto">
        {help}
      </span>
    </span>
  )
}
