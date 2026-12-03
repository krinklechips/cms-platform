type ID = string | number
type Section = { id: ID; sourceId?: string | null; title: string }
type Price = {
  id: ID
  name: string
  price?: string | null
  category?: ID | { id: ID } | null
  sourceCategoryId?: string | null
  _status?: 'draft' | 'published' | null
}

export function groupPricingRows(sections: Section[], prices: Price[]) {
  const groups = sections.map(section => ({ ...section, prices: [] as Price[] }))
  const byID = new Map(groups.map(group => [String(group.id), group]))
  const bySource = new Map<string, typeof groups[number]>()
  for (const group of groups) {
    if (group.sourceId && !bySource.has(group.sourceId)) bySource.set(group.sourceId, group)
  }
  const unassigned: Price[] = []
  for (const price of prices) {
    const category = typeof price.category === 'object' ? price.category?.id : price.category
    const group = price.category === undefined
      ? bySource.get(price.sourceCategoryId ?? '')
      : byID.get(String(category))
    const rows = group?.prices ?? unassigned
    rows.push(price)
  }
  return { groups, unassigned }
}

export type PricingWorkspaceGroups = ReturnType<typeof groupPricingRows>
