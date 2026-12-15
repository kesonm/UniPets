import { watch } from 'vue'

// Keep the same key for retries until a field in the submitted form changes.
export function usePublicationKey(fields: () => unknown) {
  let key = ''
  watch(fields, () => { key = '' }, { deep: true, flush: 'sync' })
  const suffix = () => Math.random().toString(36).slice(2)
  return () => key ||= [Date.now().toString(36), suffix(), suffix()].join('-').padEnd(16, '0')
}
