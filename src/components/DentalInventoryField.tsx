'use client'

import { Button, useAuth, useDocumentInfo } from '@payloadcms/ui'
import { useState } from 'react'

type StockResult =
  | { state: 'stock'; quantity: number; unit: string; warehouse: string; checkedAt: string }
  | { state: 'no-stock-record' | 'unconfigured' | 'unlinked' }

const descriptions = {
  'no-stock-record': 'ERPNext has no stock record for this item in the configured warehouse.',
  unconfigured: 'This workspace has no ERPNext connection.',
  unlinked: 'Save an ERPNext item code for this product first.',
}

function StockCheck({ id }: { id: number | string }) {
  const [result, setResult] = useState<StockResult | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function check() {
    setPending(true)
    setResult(null)
    setError('')
    try {
      const response = await fetch(`/api/dental-inventory/${encodeURIComponent(id)}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Stock check failed.')
      setResult(data)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Stock check failed.')
    } finally {
      setPending(false)
    }
  }

  return <div>
    <Button buttonStyle="secondary" onClick={check} disabled={pending}>
      {pending ? 'Checking stock…' : 'Check ERPNext stock'}
    </Button>
    {error && <p role="alert">{error}</p>}
    <div role="status">
      {result?.state === 'stock'
        ? <p><strong>{result.quantity.toLocaleString()} {result.unit}</strong> on hand in {result.warehouse}. Checked {new Date(result.checkedAt).toLocaleTimeString()}.</p>
        : result && <p>{descriptions[result.state]}</p>}
    </div>
  </div>
}

export function DentalInventoryField() {
  const { id } = useDocumentInfo()
  const { user } = useAuth()
  const roles = (user as { roles?: string[] } | null)?.roles
  if (!roles?.some(role => role === 'tenant-admin' || role === 'super-admin')) {
    return <p>Inventory is available to tenant administrators.</p>
  }
  if (!id) return <p>Save this product before checking stock.</p>
  return <StockCheck key={id} id={id} />
}
