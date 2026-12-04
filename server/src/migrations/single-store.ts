import { randomUUID } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { resolveSubject } from '../publisher-subject.js'

// Keep application IDs, evidence, content IDs and old public links through the merge.
export async function mergeStoreQualifications(conn: PoolConnection) {
  await conn.beginTransaction()
  try {
    const [owners] = await conn.query<RowDataPacket[]>(`SELECT owner_user_id AS owner FROM h5_stores WHERE owner_user_id IS NOT NULL
      UNION SELECT org.owner_user_id FROM h5_institutions org JOIN h5_institution_applications a ON a.institution_id=org.id`)
    for (const {owner} of owners) {
      await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[owner])
      const [stores] = await conn.execute<RowDataPacket[]>(`SELECT s.*,EXISTS(SELECT 1 FROM h5_catalog_items i WHERE i.store_id=s.id AND i.kind='product') AS sells
        FROM h5_stores s WHERE owner_user_id=? ORDER BY enabled DESC,sells DESC,
        EXISTS(SELECT 1 FROM h5_institution_applications a WHERE a.store_id=s.id AND a.type='petStore' AND a.status='approved') DESC,s.created_at,s.id FOR UPDATE`,[owner])
      const [grants] = await conn.execute<RowDataPacket[]>(`SELECT a.*,org.name AS orgName FROM h5_institution_applications a
        JOIN h5_institutions org ON org.id=a.institution_id WHERE org.owner_user_id=?
        ORDER BY (a.status='approved') DESC,(a.type='petStore') DESC,a.submitted_at,a.id FOR UPDATE`,[owner])
      let site = stores[0]
      const first = grants[0]
      if (!site) {
        if (!first || !grants.some(g => ['pending','approved'].includes(g.status))) continue
        const id = randomUUID()
        await conn.execute(`INSERT INTO h5_stores(id,owner_user_id,name,address,phone,city_code,latitude,longitude)
          VALUES(?,?,?,?,?,?,?,?)`,[id,owner,first.registered_name || first.orgName,first.site_address || '',first.phone,first.site_city_code,first.site_latitude,first.site_longitude])
        const [[created]] = await conn.execute<RowDataPacket[]>('SELECT * FROM h5_stores WHERE id=?',[id])
        site = created
      }
      const storeId = site.id
      const orgId = await resolveSubject(conn,owner,site,site.name)
      const legalName = grants.find(g => g.type==='petStore' && g.store_id===storeId && g.status==='approved')?.registered_name || first?.registered_name || site.name
      const [orgs] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_institutions WHERE owner_user_id=?',[owner])
      const alias = (kind: string, id: string) => conn.execute(
        'INSERT INTO h5_store_aliases(kind,old_id,store_id) VALUES(?,?,?) ON DUPLICATE KEY UPDATE store_id=VALUES(store_id)',[kind,id,storeId])
      for (const org of orgs) await alias('org',org.id)
      for (const grant of grants) {
        await alias('qualification',grant.id)
        const clinical = grant.type==='petHospital' || grant.type==='petClinic'
        const sameSite = grant.site_address===site.address && grant.site_latitude!=null && grant.site_longitude!=null
          && Number(grant.site_latitude)===Number(site.latitude) && Number(grant.site_longitude)===Number(site.longitude)
        const needsReview = grant.status==='approved' && ((grant.registered_name || grant.orgName)!==legalName || (clinical && !sameSite))
        await conn.execute(`UPDATE h5_institution_applications SET institution_id=?,store_id=?,
          reason=IF(?, '合并门店后请重新核对证照主体与经营地点',reason),status=IF(?,'pending',status) WHERE id=?`,
          [orgId,storeId,needsReview,needsReview,grant.id])
      }
      for (const old of stores.slice(1)) {
        await alias('store',old.id)
        for (const table of ['h5_catalog_items','h5_posts','h5_stories','h5_store_drafts','h5_store_jobs']) {
          const preserveDate = table==='h5_catalog_items' || table==='h5_store_drafts' ? ',updated_at=updated_at' : ''
          await conn.execute(`UPDATE ${table} SET store_id=?${preserveDate} WHERE store_id=?`,[storeId,old.id])
        }
        await conn.execute('UPDATE h5_stores SET owner_user_id=NULL,enabled=FALSE,registration_key=NULL WHERE id=?',[old.id])
      }
      await conn.execute(`UPDATE h5_catalog_items i JOIN h5_institution_applications a ON a.id=i.institution_application_id
        SET i.store_id=?,i.updated_at=i.updated_at WHERE a.institution_id=? AND NOT(i.store_id<=>?)`,[storeId,orgId,storeId])
      await conn.execute(`UPDATE h5_store_jobs j JOIN h5_institution_applications a ON a.id=j.qualification_id
        SET j.store_id=? WHERE a.institution_id=? AND NOT(j.store_id<=>?)`,[storeId,orgId,storeId])
      await conn.execute('UPDATE h5_institutions SET account_type=NULL WHERE id=?',[orgId])
    }
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  }
}
