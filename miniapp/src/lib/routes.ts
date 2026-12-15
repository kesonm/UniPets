const subPackageRoots: Record<string, string> = {
  'digital-companion': 'pkg-channels',
  performances: 'pkg-channels',
  meetups: 'pkg-channels',
  activities: 'pkg-channels',
  'activity-detail': 'pkg-channels',
  'activity-edit': 'pkg-channels',
  education: 'pkg-channels',
  'education-stage': 'pkg-channels',
  'education-task': 'pkg-channels',
  'education-task-edit': 'pkg-channels',
  partner: 'pkg-channels',
  rewards: 'pkg-channels',
  offers: 'pkg-channels',
  jobs: 'pkg-channels',
  'store-jobs': 'pkg-channels',
}

export function pagePath(page: string) {
  const root = subPackageRoots[page]
  return root ? `/${root}/${page}/index` : `/pages/${page}/index`
}

// Cards shared before the channel pages moved still contain their original paths.
export function legacyPageUrl(path: string, query: Record<string, unknown> = {}) {
  const page = /^\/?pages\/([a-z-]+)\/index$/.exec(path)?.[1]
  if (!page || !Object.prototype.hasOwnProperty.call(subPackageRoots, page)) return
  const params = Object.entries(query)
    .filter(([, value]) => typeof value === 'string')
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
    .join('&')
  return pagePath(page) + (params ? '?' + params : '')
}
