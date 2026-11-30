import { randomUUID } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { HttpError } from './errors.js'

export async function ownedSite(conn: PoolConnection, owner: string, storeId: string) {
  const [[site]] = await conn.execute<RowDataPacket[]>(
    'SELECT id,name,phone,address,latitude,longitude FROM h5_stores WHERE id=? AND owner_user_id=? AND enabled=TRUE FOR SHARE',
    [storeId, owner]
  )
  if (!site) throw new HttpError(403, '请选择自己已绑定且营业中的门店')
  return site
}

export async function resolveSubject(
  conn: PoolConnection,
  owner: string,
  site: RowDataPacket | undefined,
  name: string,
  id?: string
) {
  if (id) {
    const [[org]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_institutions WHERE id=? AND owner_user_id=? AND site_key<=>? FOR SHARE',
      [id, owner, site?.id ?? null]
    )
    if (!org) throw new HttpError(403, '主体与账号或门店不匹配')
    return org.id as string
  }
  const displayName = site?.name || name
  await conn.execute(
    'INSERT INTO h5_institutions (id,owner_user_id,site_key,name) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE id=id',
    [randomUUID(), owner, site?.id ?? null, displayName]
  )
  const [[org]] = await conn.execute<RowDataPacket[]>(
    'SELECT id FROM h5_institutions WHERE owner_user_id=? AND identity_key=?',
    [owner, site ? 'site:' + site.id : 'name:' + displayName]
  )
  return org.id as string
}
