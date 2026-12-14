import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { getPayload } from 'payload'
import ts from 'typescript'
import { DENTAL_MODULE, DENTAL_PAGES, DENTAL_PRODUCTS, dentalCategories, dentalCollections, getDentalWorkspace } from '../src/lib/dental-workspaces'
import type { DentalPageCopy, DentalProduct } from '../src/payload-types'

const { values } = parseArgs({ args: process.argv.slice(2).filter(arg => arg !== '--'), options: {
  tenant: { type: 'string' }, 'website-source': { type: 'string' },
  'actor-email': { type: 'string' }, apply: { type: 'boolean' },
} })

function literal(node: ts.Expression): unknown {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return node.kind === ts.SyntaxKind.TrueKeyword
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal)
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(node.properties.map(property => {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) throw new Error('Unexpected catalogue field')
      const name = property.name.text
      return [name, ['image', 'heroImage'].includes(name) ? undefined : literal(property.initializer)]
    }))
  }
  throw new Error(`Unexpected catalogue value: ${node.getText()}`)
}

async function readCatalogue(root: string) {
  const filename = resolve(root, 'src/data/productCatalog.ts')
  const file = ts.createSourceFile(filename, await readFile(filename, 'utf8'), ts.ScriptTarget.Latest, true)
  const declarations = file.statements.flatMap(statement =>
    ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [])
  function records(name: string) {
    const initializer = declarations.find(declaration => declaration.name.getText(file) === name)?.initializer
    if (!initializer || !ts.isArrayLiteralExpression(initializer)) throw new Error(`Missing ${name} in ${filename}`)
    return literal(initializer) as Record<string, unknown>[]
  }
  const pages = records('productCategories').map(({ slug, title, intro }) => {
    if (!dentalCategories.some(([category]) => category === slug) || typeof title !== 'string' || typeof intro !== 'string') {
      throw new Error('Unrecognized website category')
    }
    return { websitePage: `/products/${slug}` as DentalPageCopy['websitePage'], heading: title, introduction: intro }
  })
  const products = records('productFamilies').map(row => {
    const category = dentalCategories.find(([key]) => key === row.categorySlug)?.[0]
    if (!category || typeof row.id !== 'string' || typeof row.name !== 'string' ||
        typeof row.shortDesc !== 'string' || typeof row.subcategory !== 'string') throw new Error('Invalid source product')
    return {
      productCode: row.id, category, name: row.name, description: row.shortDesc, subcategory: row.subcategory,
      brand: typeof row.brand === 'string' ? row.brand : undefined,
      specifications: Array.isArray(row.keySpecs) ? row.keySpecs.map(String) : [],
      searchTags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      priceFrom: typeof row.priceFrom === 'number' ? row.priceFrom : undefined,
      featured: row.featured === true, showOnWebsite: true,
    } satisfies Partial<DentalProduct>
  })
  if (pages.length !== dentalCategories.length || new Set(pages.map(page => page.websitePage)).size !== pages.length
    || !products.length || new Set(products.map(product => product.productCode)).size !== products.length) {
    throw new Error('Catalogue is incomplete or has duplicate identifiers')
  }
  return { pages, products }
}

async function onboard() {
  const slug = values.tenant
  const workspace = getDentalWorkspace(slug)
  if (!workspace || (slug !== 'topline' && slug !== 'macadent') || !values['website-source'] || !values['actor-email']
      || !process.env.PAYLOAD_SECRET || !process.env.DATABASE_URI) {
    throw new Error('Set DATABASE_URI and PAYLOAD_SECRET, then pass --tenant topline|macadent --website-source PATH --actor-email EMAIL [--apply]')
  }
  const catalogue = await readCatalogue(values['website-source'])
  catalogue.pages.push(
    {
      websitePage: '/',
      heading: slug === 'topline' ? 'Modern dental equipment for clinics that demand precision.'
        : 'Clinical equipment and consumables support for modern dental practices.',
      introduction: slug === 'topline'
        ? 'We supply advanced chair systems, imaging, and sterilization technology so your team can deliver confident, efficient care.'
        : 'Build or upgrade operatories, imaging, sterilization, and recurring supply systems with category-led procurement support and project-ready planning.',
    },
    {
      websitePage: '/products',
      heading: 'Shop by category',
      introduction: 'Browse dedicated category pages for equipment systems and consumables. Each category page includes tailored guidance, product groupings, and enquiry-ready selection notes.',
    },
  )
  const { default: config } = await import('../src/payload.config')
  const payload = await getPayload({ config: { ...await config, telemetry: false }, cron: false })
  try {
    const { docs: [actor] } = await payload.find({
      collection: 'users', limit: 1, depth: 0, where: { email: { equals: values['actor-email'].trim().toLowerCase() } },
    })
    if (!actor?.roles?.includes('super-admin')) throw new Error('An existing super-admin must own the import')
    const slugs = slug === 'topline' ? ['topline', 'toplinedental'] : [slug]
    const { docs: tenants } = await payload.find({
      collection: 'tenants', limit: 3, depth: 0,
      where: { or: [{ slug: { in: slugs } }, { 'domains.domain': { equals: workspace.cmsHost } }] },
    })
    const [existing] = tenants
    if (tenants.length > 1 || (existing && !slugs.includes(existing.slug))) {
      throw new Error('Existing tenant or domain records conflict. Resolve the mapping before onboarding.')
    }
    const { docs: [currentModule] } = await payload.find({
      collection: 'modules', limit: 1, depth: 0, where: { key: { equals: DENTAL_MODULE } },
    })
    if (currentModule) {
      const collections = currentModule.contentCollections
      if (!Array.isArray(collections) || collections.length !== dentalCollections.length
          || !dentalCollections.every(collection => collections.includes(collection))) throw new Error('Existing module uses different collections')
    }
    const subscriptions = existing?.subscriptions ?? []
    const domains = existing?.domains ?? []
    const moduleEnabled = currentModule && subscriptions.some(row => row.module === currentModule.id && row.active !== false)
    const domainAdded = domains.some(row => row.domain === workspace.cmsHost)
    const existingProducts = existing ? (await payload.find({ collection: DENTAL_PRODUCTS, depth: 0, draft: true, pagination: false,
      where: { tenant: { equals: existing.id } }, select: { productCode: true } })).docs : []
    const existingPages = existing ? (await payload.find({ collection: DENTAL_PAGES, depth: 0, draft: true, pagination: false,
      where: { tenant: { equals: existing.id } }, select: { websitePage: true } })).docs : []
    const missingProducts = catalogue.products.filter(candidate => !existingProducts.some(doc => doc.productCode === candidate.productCode))
    const missingPages = catalogue.pages.filter(candidate => !existingPages.some(doc => doc.websitePage === candidate.websitePage))
    console.log({ tenant: slug, createTenant: !existing, createModule: !currentModule, addDomain: !domainAdded,
      enableModule: !moduleEnabled, newProductDrafts: missingProducts.length, newPageDrafts: missingPages.length, apply: values.apply === true })
    if (!values.apply) return

    const module = currentModule ?? await payload.create({ collection: 'modules', data: {
      name: 'Dental website', key: DENTAL_MODULE, defaultMonthlyPrice: 0, contentCollections: [...dentalCollections],
    }, user: actor })
    const nextSubscriptions = moduleEnabled ? subscriptions : [
      ...subscriptions.filter(row => row.module !== module.id),
      { module: module.id, active: true },
    ]
    const tenant = existing
      ? !moduleEnabled || !domainAdded ? await payload.update({ collection: 'tenants', id: existing.id, user: actor, data: {
        domains: domainAdded ? domains : [...domains, { domain: workspace.cmsHost }], subscriptions: nextSubscriptions,
      } }) : existing
      : await payload.create({ collection: 'tenants', user: actor, data: {
        slug, name: workspace.name, domains: [{ domain: workspace.cmsHost }], subscriptions: nextSubscriptions,
      } })
    for (const data of missingProducts) {
      await payload.create({ collection: DENTAL_PRODUCTS, user: actor, draft: true, data: { ...data, tenant: tenant.id } })
    }
    for (const data of missingPages) {
      await payload.create({ collection: DENTAL_PAGES, user: actor, draft: true, data: { ...data, tenant: tenant.id } })
    }
  } finally {
    await payload.destroy()
  }
}

await onboard()
