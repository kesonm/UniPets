import type { InstitutionApplication } from '../../../shared/institutions.mjs'
import { api } from './client'
import { institutionsPath } from './institutions'

// Personal posts and creations may also be signed by the account's certified retail business.
export async function publishingStoreOptions() {
  const {items} = await api<{items:InstitutionApplication[]}>(institutionsPath+'/workspace')
  const options = [{id:'',label:'个人发布'}]
  for (const grant of items) {
    if (grant.type === 'petStore' && grant.status === 'approved' && grant.available && grant.storeId) {
      options.push({id:grant.storeId,label:grant.name})
    }
  }
  return options
}
