import type { CollectionConfig } from 'payload'
import { altTextAdmin } from '../lib/alt-text-help'

/**
 * NewsArticles — mirrors the live site's `news_articles` table (Supabase).
 * Title, description, and body are localized from content_translations.
 */
export const NewsArticles: CollectionConfig = {
  slug: 'news-articles',
  admin: {
    group: 'Education & News',
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'date', 'published', 'order'],
  },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'sourceId',
      type: 'text',
      index: true,
      admin: {
        position: 'sidebar',
        description: 'Supabase news_articles.id — used by the sync for idempotent upserts.',
        readOnly: true,
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      index: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'date',
      type: 'text',
      admin: { position: 'sidebar' },
    },
    {
      name: 'title',
      type: 'text',
      required: true,
      localized: true,
    },
    {
      name: 'description',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'imageUrl',
      label: 'Image URL (All languages)',
      type: 'text',
      admin: {
        components: { afterInput: ['/components/ImageUrlPreview#ImageUrlPreview'], Cell: '/components/ImageCell#ImageCell' },
        description: 'R2 image URL (carried from news_articles.image).',
      },
    },
    {
      name: 'imageAlt',
      type: 'text',
      admin: altTextAdmin,
      localized: true,
    },
    {
      name: 'body',
      type: 'array',
      localized: true,
      fields: [{ name: 'paragraph', type: 'text', required: true }],
    },
    {
      name: 'order',
      type: 'number',
      defaultValue: 0,
      admin: { position: 'sidebar' },
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: true,
      admin: { position: 'sidebar' },
    },
  ],
}
