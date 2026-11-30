import { randomUUID } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'

// The identifiers and content mapping describe the data as it stood at migration 048.
const replacements = {
  merchant: ['petStore', 'serviceAgency'],
  hospital: ['petHospital', 'petClinic'],
  school: ['petSchool', 'training'],
} as const

interface Previous extends RowDataPacket {
  id: string
  type: keyof typeof replacements
  orgId: string
  owner: string
  storeId: string | null
  status: string
}
interface Target extends RowDataPacket {
  id: string
  status: string
  type: string
}
interface Item extends RowDataPacket {
  id: string
  kind: string
  content: string | null
  requestKey: string | null
}

async function replacement(conn: PoolConnection, old: Previous, type: string): Promise<Target> {
  const [[existing]] = await conn.execute<Target[]>(
    `SELECT a.id,a.type,a.status FROM h5_institution_applications a
     JOIN h5_institutions org ON org.id=a.institution_id
     WHERE org.owner_user_id=? AND a.store_id<=>? AND (a.store_id IS NOT NULL OR a.institution_id=?)
       AND a.type=? AND (a.source_application_id=? OR ? IN ('approved','pending'))
     ORDER BY (a.active_site IS NOT NULL) DESC,(a.source_application_id<=>?) DESC,a.submitted_at DESC,a.id LIMIT 1 FOR UPDATE`,
    [old.owner, old.storeId, old.orgId, type, old.id, old.status, old.id]
  )
  const target = existing || {
    id: randomUUID(),
    type,
    status: old.status === 'approved' ? 'pending' : old.status,
  }
  if (!existing) {
    // An approval under a combined category is not a review of a specific licence.
    await conn.execute(
      `INSERT INTO h5_institution_applications
       (id,institution_id,type,store_id,site_address,site_latitude,site_longitude,phone,reference_no,notes,status,
        reason,submitted_at,reviewed_at,reviewed_by,registered_name,public_details,source_application_id)
       SELECT ?,institution_id,?,store_id,site_address,site_latitude,site_longitude,phone,reference_no,notes,?,
        IF(status='approved','',reason),submitted_at,IF(status='approved',NULL,reviewed_at),
        IF(status='approved',NULL,reviewed_by),registered_name,public_details,id
       FROM h5_institution_applications WHERE id=?`,
      [target.id, type, target.status, old.id]
    )
  }
  const [[proof]] = await conn.execute<RowDataPacket[]>(
    'SELECT position FROM h5_institution_proofs WHERE application_id=? LIMIT 1',
    [target.id]
  )
  if (!proof)
    await conn.execute(
      `INSERT INTO h5_institution_proofs (application_id,position,image)
     SELECT ?,position,image FROM h5_institution_proofs WHERE application_id=?`,
      [target.id, old.id]
    )
  return target
}

function contentTarget(old: Previous, item: Item, first: Target, second: Target) {
  if (old.type === 'merchant') return item.kind === 'product' ? first : second
  if (old.type === 'school')
    return ['ownerClass', 'careerClass', 'classNotice'].includes(item.content || '') ? second : first
  if (item.content === 'sessions') return second
  if (
    ['clinic', 'senior'].includes(item.content || '') &&
    first.status !== 'approved' &&
    second.status === 'approved'
  )
    return second
  return first
}

async function attach(conn: PoolConnection, item: Item, target: Target, keepPublished: boolean) {
  let key = item.requestKey
  if (key) {
    const [[collision]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_catalog_items WHERE institution_application_id=? AND institution_request_key=? FOR UPDATE',
      [target.id, key]
    )
    if (collision) key = null
  }
  await conn.execute(
    `UPDATE h5_catalog_items SET institution_application_id=?,institution_request_key=?,
     published=IF(?,published,FALSE),updated_at=updated_at WHERE id=?`,
    [target.id, key, keepPublished, item.id]
  )
}

export async function migrateCurrentQualifications(conn: PoolConnection) {
  await conn.beginTransaction()
  try {
    const [previous] = await conn.query<Previous[]>(
      `SELECT a.id,a.type,a.status,a.store_id AS storeId,a.institution_id AS orgId,org.owner_user_id AS owner
       FROM h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
       WHERE a.type IN ('merchant','hospital','school') ORDER BY a.submitted_at DESC,a.id FOR UPDATE`
    )
    for (const old of previous) {
      const [a, b] = replacements[old.type]
      const first = await replacement(conn, old, a)
      const second = await replacement(conn, old, b)
      const [items] = await conn.execute<Item[]>(
        `SELECT id,kind,institution_content AS content,institution_request_key AS requestKey
         FROM h5_catalog_items WHERE institution_application_id=? ORDER BY id FOR UPDATE`,
        [old.id]
      )
      for (const item of items) {
        await attach(conn, item, contentTarget(old, item, first, second), old.status === 'approved')
      }
      if (old.type === 'merchant' && old.storeId && old.status === 'approved') {
        // Storefront merchandise and nearby services could have been published before qualifications existed.
        const [untagged] = await conn.execute<Item[]>(
          `SELECT i.id,i.kind,i.institution_content AS content,i.institution_request_key AS requestKey
           FROM h5_catalog_items i JOIN h5_stores s ON s.id=i.store_id
           WHERE s.id=? AND s.owner_user_id=? AND i.institution_application_id IS NULL
             AND (i.publisher_user_id IS NULL OR i.publisher_user_id=s.owner_user_id)
             AND (i.kind='product' OR (i.module='services' AND i.kind<>'group')) ORDER BY i.id FOR UPDATE`,
          [old.storeId, old.owner]
        )
        for (const item of untagged) {
          const target = contentTarget(old, item, first, second)
          if (target.status === 'approved') await attach(conn, item, target, true)
        }
      }
      await conn.execute('DELETE FROM h5_institution_applications WHERE id=?', [old.id])
    }
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  }
}
