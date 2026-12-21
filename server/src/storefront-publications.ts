import {
  catalogProductHasCover,
  catalogStore,
  catalogVisible,
  servicePostScope,
  servicePostVisible,
} from './catalog.js'
import { applicationFrom, activityAuthorized, taskAuthorized } from './institution-access.js'
import { publicStoreJobScope, storeJobsFrom } from './h5-jobs.js'
import { serviceCategoryColumn, serviceCategoryJoin, serviceCategoryLabel } from './service-categories.js'
import { storeSections, storeSubtypeLabels, type StoreChannel } from '../../shared/storefront.mjs'
import { rows } from './db.js'
import { activityStatus } from './h5-activities.js'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'

export const contentKinds = [
  'product',
  'service',
  'job',
  'post',
  'story',
  'catalog',
  'activity',
  'education',
] as const
export type ContentKind = (typeof contentKinds)[number]
export const primaryProductCategories = ['food', 'care', 'health', 'toys', 'daily', 'culture'] as const
export const productCategorySql = `CASE WHEN i.module='immortality' THEN 'culture' WHEN i.module='medical' THEN 'health'
  WHEN i.category IN ('food','care','health','toys','daily','culture') THEN i.category
  WHEN i.category='package' THEN 'daily' ELSE 'culture' END`

// All three views (lists, totals and home recommendations) use the same store and publication visibility predicates.
type Source = {
  id: string
  title: string
  excerpt: string
  section: string
  subtype: string
  activityAt: string
  from: string
  module?: string
  category?: string
  storeCategory?: string
  employmentType?: string
  hasCover?: string
  priceCents?: string
  detailLabel?: string
  venue?: string
  startsAt?: string
  endsAt?: string
  signupDeadline?: string
  capacity?: string
  signupCount?: string
  qualificationType?: string
}
const catalogFields = {
  id: 'i.id',
  title: 'i.title',
  excerpt: 'LEFT(i.description,130)',
  activityAt: 'i.updated_at',
  module: 'i.module',
  priceCents: 'i.price_cents',
  venue: 'i.venue',
}
const storeCatalog = `FROM h5_catalog_items i ${catalogStore} WHERE store.id=? AND ${catalogVisible}`
const sources: Record<ContentKind, Source> = {
  product: {
    ...catalogFields,
    section: "'goods'",
    subtype: productCategorySql,
    category: productCategorySql,
    storeCategory: 'i.store_category',
    hasCover: catalogProductHasCover,
    from: storeCatalog + " AND i.kind='product'",
  },
  service: {
    ...catalogFields,
    section: "'services'",
    subtype: serviceCategoryColumn,
    detailLabel: serviceCategoryLabel,
    hasCover: 'EXISTS(SELECT 1 FROM h5_service_post_images img WHERE img.item_id=i.id)',
    from: `FROM h5_catalog_items i ${catalogStore} ${serviceCategoryJoin} WHERE store.id=? AND ${servicePostVisible}`,
  },
  catalog: {
    ...catalogFields,
    section:
      "CASE WHEN i.institution_content='place' OR (i.module='travel' AND i.category='places') THEN 'logistics' WHEN i.module='friends' THEN 'activity' WHEN i.module='shop' THEN 'goods' ELSE i.module END",
    subtype: 'COALESCE(i.institution_content,i.category)',
    category: 'i.category',
    qualificationType:
      '(SELECT qa.type FROM h5_store_qualifications qa WHERE qa.id=i.institution_application_id)',
    startsAt: 'i.starts_at',
    hasCover: 'EXISTS(SELECT 1 FROM h5_institution_content_images img WHERE img.item_id=i.id)',
    from: storeCatalog + ` AND i.kind<>'product' AND NOT (${servicePostScope})`,
  },
  job: {
    id: 'j.id',
    title: 'j.title',
    excerpt: 'j.salary',
    activityAt: 'j.published_at',
    section: "'jobs'",
    subtype: 'j.employment_type',
    employmentType: 'j.employment_type',
    category: 'j.category',
    detailLabel: 'j.custom_category',
    qualificationType: 'a.type',
    hasCover: 'EXISTS(SELECT 1 FROM h5_store_job_images img WHERE img.job_id=j.id)',
    from: `FROM ${storeJobsFrom} WHERE s.id=? AND ${publicStoreJobScope}`,
  },
  post: {
    id: 'p.id',
    title: 'p.title',
    excerpt: 'LEFT(p.body,130)',
    activityAt: 'p.created_at',
    section: "'content'",
    subtype: "'social'",
    hasCover: 'p.asset_id IS NOT NULL',
    from: 'FROM h5_posts p JOIN h5_stores s ON s.id=p.store_id AND s.owner_user_id=p.user_id WHERE s.id=? AND s.enabled=TRUE AND p.hidden_at IS NULL',
  },
  story: {
    id: 'p.id',
    title: 'p.title',
    excerpt: "LEFT(JSON_UNQUOTE(JSON_EXTRACT(p.scenes,'$[0]')),130)",
    activityAt: 'p.published_at',
    section: "'content'",
    subtype: 'p.media_type',
    hasCover:
      "(EXISTS(SELECT 1 FROM assets a WHERE a.id=p.cover_asset_id AND a.kind='photo' AND a.pet_id=p.pet_id AND a.user_id=p.user_id) OR EXISTS(SELECT 1 FROM h5_story_scene_images img WHERE img.story_id=p.id))",
    from: 'FROM h5_stories p JOIN h5_stores s ON s.id=p.store_id AND s.owner_user_id=p.user_id WHERE s.id=? AND s.enabled=TRUE AND p.published_at IS NOT NULL AND p.hidden_at IS NULL',
  },
  activity: {
    id: 'act.id',
    title: 'act.title',
    excerpt: 'LEFT(act.description,130)',
    activityAt: 'act.created_at',
    section: "'activity'",
    subtype: "'offlineActivity'",
    qualificationType: 'a.type',
    venue: 'act.venue',
    startsAt: 'act.starts_at',
    endsAt: 'act.ends_at',
    signupDeadline: 'act.signup_deadline',
    capacity: 'act.capacity',
    signupCount:
      "(SELECT COUNT(*) FROM h5_offline_activity_signups s WHERE s.activity_id=act.id AND s.status='confirmed')",
    hasCover: 'EXISTS(SELECT 1 FROM h5_offline_activity_images img WHERE img.activity_id=act.id)',
    priceCents: 'act.price_cents',
    from: `${applicationFrom} JOIN h5_offline_activities act ON act.qualification_id=a.id WHERE a.store_id=? AND act.published=1 AND ${activityAuthorized}`,
  },
  education: {
    id: 't.id',
    title: 't.title',
    excerpt: 't.summary',
    activityAt: 't.created_at',
    section: "'education'",
    subtype: "IF(t.track='pet','petTask','ownerTask')",
    qualificationType: 'a.type',
    hasCover: 't.cover_image IS NOT NULL',
    priceCents: 't.price_cents',
    from: `${applicationFrom} JOIN h5_education_tasks t ON t.qualification_id=a.id WHERE a.store_id=? AND t.published=1 AND ${taskAuthorized}`,
  },
}
const fields = [
  'id',
  'title',
  'excerpt',
  'activityAt',
  'section',
  'subtype',
  'module',
  'category',
  'storeCategory',
  'employmentType',
  'hasCover',
  'priceCents',
  'detailLabel',
  'venue',
  'startsAt',
  'endsAt',
  'signupDeadline',
  'capacity',
  'signupCount',
  'qualificationType',
] as const
type Field = (typeof fields)[number]
interface Filters {
  kind?: ContentKind | 'business' | 'content'
  section?: StoreChannel
  subtype?: string
  q?: string
  category?: string
  subcategory?: string
  id?: string
}
export interface Publication {
  kind: ContentKind
  id: string
  section: StoreChannel
  subtype: string
  title: string
  startsAt: Date
  endsAt: Date
  signupDeadline: Date
  capacity: number
  signupCount: number
}
export interface Facet {
  section: StoreChannel
  subtype: string
  label: string | null
  count: number
}
const sectionKinds: Record<StoreChannel, readonly ContentKind[]> = {
  goods: ['product', 'catalog'],
  services: ['service', 'catalog'],
  jobs: ['job'],
  education: ['catalog', 'education'],
  medical: ['catalog'],
  charity: ['catalog'],
  travel: ['catalog'],
  logistics: ['catalog'],
  immortality: ['catalog'],
  activity: ['activity', 'catalog'],
  content: ['post', 'story'],
}
function sourceQuery(storeId: string, filter: Filters, facets = false) {
  const params: (string | number)[] = []
  const types = contentKinds.filter((k) => {
    if (filter.section && !sectionKinds[filter.section].includes(k)) return false
    if (filter.kind === 'business') return k !== 'story' && k !== 'post'
    if (filter.kind === 'content') return k === 'story' || k === 'post'
    return !filter.kind || filter.kind === k
  })
  const selected: readonly Field[] = facets ? ['section', 'subtype'] : fields
  const sql = types
    .map((kind) => {
      const src = sources[kind]
      const cols = selected.map((key) => (src[key] || (key === 'hasCover' ? '0' : 'NULL')) + ' AS ' + key)
      if (facets) cols.push((kind === 'service' ? serviceCategoryLabel : 'NULL') + ' AS label')
      else cols.push("'" + kind + "' AS kind")
      const conditions: string[] = []
      params.push(storeId)
      const compare = (field: string, value?: string) => {
        if (value) {
          conditions.push(field + '=?')
          params.push(value)
        }
      }
      compare(src.section, filter.section)
      compare(src.subtype, filter.subtype)
      compare(src.id, filter.id)
      if (kind === 'product') {
        compare(productCategorySql, filter.category)
        if (filter.subcategory === '__uncategorized__')
          conditions.push("NULLIF(TRIM(i.store_category),'') IS NULL")
        else compare('i.store_category', filter.subcategory)
      }
      if (filter.q) {
        const q = filter.q,
          texts = [src.title, src.excerpt, src.venue, src.detailLabel, src.storeCategory].filter(Boolean)
        const matches = [`LOCATE(?, CONCAT_WS(' ',${texts.join(',')}))>0`]
        params.push(q)
        for (const [field, keys] of [
          [src.subtype, Object.keys(storeSubtypeLabels).filter((key) => storeSubtypeLabels[key].includes(q))],
          [
            src.section,
            Object.entries(storeSections)
              .filter(([, s]) => s.label.includes(q))
              .map(([key]) => key),
          ],
        ] as const) {
          if (keys.length) {
            matches.push(`${field} IN (${keys.map(() => '?').join(',')})`)
            params.push(...keys)
          }
        }
        conditions.push('(' + matches.join(' OR ') + ')')
      }
      return (
        'SELECT ' +
        cols.join(',') +
        ' ' +
        src.from +
        (conditions.length ? ' AND ' + conditions.join(' AND ') : '')
      )
    })
    .join(' UNION ALL ')
  return { sql, params }
}
export async function publications(
  storeId: string,
  filter: Filters,
  limit: number,
  offset = 0,
  connection?: PoolConnection,
) {
  const { sql, params } = sourceQuery(storeId, filter)
  if (!sql) return []
  const statement = `SELECT * FROM (${sql}) publications ORDER BY activityAt DESC,id DESC,kind ASC LIMIT ? OFFSET ?`
  const args = [...params, limit, offset]
  const records = connection
    ? (await connection.execute<(Publication & RowDataPacket)[]>(statement, args))[0]
    : await rows<Publication>(statement, args)
  return records.map((row) =>
    row.kind === 'activity' ? { ...row, activityStatus: activityStatus(row) } : row,
  )
}
export async function publicationFacets(storeId: string) {
  const { sql, params } = sourceQuery(storeId, {}, true)
  return rows<Facet>(
    `SELECT section,subtype,MAX(label) AS label,COUNT(*) AS count FROM (${sql}) publications GROUP BY section,subtype ORDER BY section,subtype`,
    params,
  )
}
