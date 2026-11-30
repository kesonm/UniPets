import { randomUUID } from 'node:crypto'
import type { QualificationType } from '../../shared/institutions.mjs'
import { db, transaction } from '../src/db.js'

export async function approveStoreFixture(storeId: string, type: QualificationType) {
  const institutionId = randomUUID()
  await transaction(async connection => {
    await connection.execute(
      'INSERT INTO h5_institutions (id,owner_user_id,name,site_key) SELECT ?,owner_user_id,name,id FROM h5_stores WHERE id=?',
      [institutionId,storeId])
    await connection.execute(
      `INSERT INTO h5_institution_applications (id,institution_id,type,store_id,phone,reference_no,notes,status)
       SELECT ?,?,?,id,phone,'test','','approved' FROM h5_stores WHERE id=?`,
      [randomUUID(),institutionId,type,storeId])
  })
}

export async function clearStoreFixtureQualifications(stores: string[]) {
  for (const id of stores) await db.execute('DELETE FROM h5_institutions WHERE site_key=?',[id])
}
