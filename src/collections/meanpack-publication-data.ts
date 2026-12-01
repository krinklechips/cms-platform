import type { Field } from 'payload'

export type MeanpackData = Record<string, unknown>
const object = (value: unknown): MeanpackData => value && typeof value === 'object' && !Array.isArray(value) ? value as MeanpackData : {}
const fieldsAtLevel = (fields: Field[]): Field[] => fields.flatMap(field => field.type === 'tabs'
  ? field.tabs.flatMap(tab => fieldsAtLevel(tab.fields))
  : 'fields' in field && !('name' in field) ? fieldsAtLevel(field.fields) : [field])
const sameRow = (rows: unknown, row: MeanpackData) => Array.isArray(rows) && row.id != null
  ? object(rows.find(existing => existing?.id != null && String(existing.id) === String(row.id))) : {}

/** Match Payload's partial group/row semantics without falling back from one row to another by position. */
export function mergeMeanpackInput(fields: Field[], saved: MeanpackData, input: MeanpackData): MeanpackData {
  const result = { ...saved, ...input }
  for (const field of fieldsAtLevel(fields)) {
    if (!('name' in field) || !Object.hasOwn(input, field.name)) continue
    const value = input[field.name]
    if (field.type === 'group' && value && typeof value === 'object' && !Array.isArray(value)) {
      result[field.name] = mergeMeanpackInput(field.fields, object(saved[field.name]), object(value))
    } else if (field.type === 'array' && Array.isArray(value)) {
      result[field.name] = value.map(row => mergeMeanpackInput(field.fields, sameRow(saved[field.name], object(row)), object(row)))
    }
  }
  return result
}

/** Model the shared structure a publish will expose while keeping this locale's own translated leaves. */
export function projectMeanpackShared(fields: Field[], candidate: MeanpackData, translated: MeanpackData): MeanpackData {
  const result = { ...translated }
  if (candidate.id !== undefined) result.id = candidate.id
  for (const field of fieldsAtLevel(fields)) {
    if (!('name' in field) || ('localized' in field && field.localized) || ('virtual' in field && field.virtual)) continue
    const value = candidate[field.name]
    if (field.type === 'group') {
      result[field.name] = value == null ? value : projectMeanpackShared(field.fields, object(value), object(translated[field.name]))
    } else if (field.type === 'array' && Array.isArray(value)) {
      result[field.name] = value.map(row => projectMeanpackShared(field.fields, object(row), sameRow(translated[field.name], object(row))))
    } else result[field.name] = value
  }
  return result
}
