import { publicImage } from './client'

export const institutionsPath = '/h5/catalog/institutions'
export function institutionImage(id: string, position: number) {
  return publicImage(institutionsPath + '/items/' + encodeURIComponent(id) + '/images/' + position)
}
