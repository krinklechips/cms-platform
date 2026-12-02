import type { CollectionConfig } from 'payload'

const privateStore = { read: () => false, create: () => false, update: () => false, delete: () => false }

/** Internal frozen website snapshots. No native REST/GraphQL access, including staff. */
export const ProductionReleases: CollectionConfig = {
  slug: 'production-releases', timestamps: false, versions: false, lockDocuments: false,
  admin: { hidden: true }, access: privateStore,
  indexes: [{ fields: ['tenant', 'docCollection', 'documentID'], unique: true }],
  fields: [
    { name: 'tenant', type: 'relationship', relationTo: 'tenants', required: true, index: true },
    { name: 'docCollection', type: 'text', required: true },
    { name: 'documentID', type: 'text', required: true },
    { name: 'snapshots', type: 'json', required: true },
    { name: 'locales', type: 'json', required: true },
    { name: 'revisions', type: 'json', required: true },
    { name: 'releasedAt', type: 'date', required: true },
  ],
}

/** Separate append-only release history; editorial audit and versions are never changed. */
export const ProductionReleaseEvents: CollectionConfig = {
  slug: 'production-release-events', timestamps: false, versions: false, lockDocuments: false,
  admin: { hidden: true }, access: privateStore,
  fields: [
    { name: 'tenant', type: 'relationship', relationTo: 'tenants', required: true, index: true },
    { name: 'docCollection', type: 'text', required: true, index: true },
    { name: 'documentID', type: 'text', required: true, index: true },
    { name: 'locale', type: 'text', required: true },
    { name: 'action', type: 'text', required: true },
    { name: 'previewRevision', type: 'text' },
    { name: 'actorID', type: 'text', required: true },
    { name: 'timestamp', type: 'date', required: true, index: true },
  ],
}
