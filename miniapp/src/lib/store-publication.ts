import type { StoreContent } from '../../../src/h5/types'
import { productCategoryLabel } from '../../../src/h5/catalog'
import { transportRouteFor } from '../../../src/h5/transport-routes'
import { institutionTypes } from '../../../shared/institutions.mjs'
import { jobCategories, type JobCategory } from '../../../shared/h5-jobs.mjs'
import { storeSections, storeSubtypeLabels, type StoreSection } from '../../../shared/storefront.mjs'
import { activityImage, activityStatusLabels, formatActivityRange } from './activities'
import { educationTaskCover } from './education'
import { go, productCover, publicImage, servicePostImage } from './client'
import { institutionImage } from './institutions'
import { money } from './cart'

export function isStoreSection(value: unknown): value is StoreSection {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(storeSections, value)
}
const destinations = {
  product: 'directory',
  service: 'services',
  catalog: 'directory',
  job: 'jobs',
  post: 'feed',
  story: 'stories',
  activity: 'activity-detail',
  education: 'education-task',
}
export function openStorePost(item: StoreContent) {
  const module = item.kind === 'product' ? 'shop' : item.module
  go(destinations[item.kind], { id: item.id, ...(module ? { module } : {}) })
}
export function storePostImage(item: StoreContent) {
  if (!item.hasCover) return ''
  switch (item.kind) {
    case 'product':
      return productCover(item.id)
    case 'service':
      return servicePostImage(item.id)
    case 'catalog':
      return institutionImage(item.id, 1)
    case 'education':
      return educationTaskCover(item.id)
    case 'activity':
      return activityImage(item.id)
    case 'story':
      return publicImage('/h5/stories/' + item.id + '/cover')
    case 'post':
      return publicImage('/h5/posts/' + item.id + '/image')
    case 'job':
      return publicImage('/h5/jobs/' + item.id + '/images/1')
  }
}
export function storePostLabel(item: StoreContent) {
  if (item.kind === 'product') return item.storeCategory || productCategoryLabel(item.category)
  if (item.kind === 'service') return item.detailLabel || '门店服务'
  return (
    storeSubtypeLabels[item.subtype || ''] ||
    (isStoreSection(item.section) ? storeSections[item.section].label : '动态')
  )
}
export function storePostLines(item: StoreContent) {
  const label = storePostLabel(item),
    price = item.priceCents == null ? '' : money(item.priceCents)
  let title = item.title,
    meta = label,
    emphasis = price
  if (item.kind === 'job') {
    meta = [label, item.detailLabel || jobCategories[item.category as JobCategory]]
      .filter(Boolean)
      .join(' · ')
    emphasis = item.excerpt || '薪资面议'
  } else if (item.kind === 'activity') {
    meta = item.startsAt && item.endsAt ? formatActivityRange(item.startsAt, item.endsAt) : label
    emphasis = item.activityStatus ? activityStatusLabels[item.activityStatus] : ''
  } else if (item.kind === 'catalog' && (item.subtype === 'place' || item.category === 'places')) {
    const route = transportRouteFor({
      module: 'travel',
      category: 'places',
      venue: item.venue || null,
      title: item.title,
    })
    if (route) {
      title = route.from + ' → ' + route.to
      meta = item.title
    }
  } else if (item.qualificationType && item.section === 'medical') {
    meta = [institutionTypes[item.qualificationType], label].join(' · ')
  } else if (item.kind === 'education' && item.priceCents === 0) emphasis = '免费'
  return { title, meta, emphasis }
}
