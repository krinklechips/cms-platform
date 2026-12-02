// Match the existing code-unit order; locale collation would change comparisons.
const compareKeys = (a: string, b: string): number => a < b ? -1 : Number(a > b)
const comparable = (value: object) => {
  const stable = (item: unknown): unknown => Array.isArray(item) ? item.map(stable)
    : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort(compareKeys).map(key => [key, stable((item as Record<string, unknown>)[key])])) : item
  return JSON.stringify(stable(Object.fromEntries(Object.entries(value).filter(([key]) => !['_status', 'updatedAt', 'createdAt', '_editorialRevision'].includes(key)))))
}

/** Native locale publication may leave a synthetic draft identical to the published document. */
export const hasMeanpackDraftChanges = (draft: object, published: { _status?: unknown }) =>
  published._status !== 'published' || comparable(draft) !== comparable(published)
