import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { initialPermissions } from '../publication-policy.js'

export async function migrateStorePermissions(conn: PoolConnection) {
  const check = async (sql: string, params: string[]) => {
    const [rows] = await conn.execute<RowDataPacket[]>(sql, params)
    return rows.length > 0
  }
  const objectExists = (name: string) =>
    check('SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?', [name])
  async function add(table: string, column: string, definition: string) {
    if (
      !(await check(
        'SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
        [table, column],
      ))
    ) {
      await conn.query('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + definition)
    }
  }
  // Only updatable aliases remain under the two old names. Old API images can still start during a rolling upgrade.
  for (const [legacy, table] of [
    ['h5_institutions', 'h5_store_subject_links'],
    ['h5_institution_applications', 'h5_store_qualifications'],
  ]) {
    if (!(await objectExists(table))) await conn.query('RENAME TABLE ' + legacy + ' TO ' + table)
    if (!(await objectExists(legacy)))
      await conn.query('CREATE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW ' + legacy + ' AS SELECT * FROM ' + table)
  }
  await add('h5_store_qualifications', 'expires_at', 'DATETIME(3) NULL')
  await conn.query(
    'CREATE OR REPLACE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW h5_institution_applications AS SELECT * FROM h5_store_qualifications',
  )
  await add('h5_stores', 'bio', "VARCHAR(500) NOT NULL DEFAULT ''")
  await conn.query(
    "UPDATE h5_stores s JOIN h5_store_subject_links l ON s.id=l.site_key AND s.owner_user_id=l.owner_user_id SET s.bio=l.bio WHERE s.bio='' AND l.bio<>''",
  )
  const [conflicts] = await conn.query<RowDataPacket[]>(
    'SELECT 1 FROM h5_catalog_items WHERE store_id IS NOT NULL AND institution_request_key IS NOT NULL GROUP BY store_id,institution_request_key HAVING COUNT(*)>1 LIMIT 1',
  )
  if (conflicts.length) throw new Error('门店存在重复提交编号，请先核对历史数据')
  for (const [table, legacyForeignKey] of [
    ['h5_catalog_items', ''],
    ['h5_store_jobs', 'fk_job_qualification'],
    ['h5_education_tasks', 'fk_edu_tasks_qual'],
    ['h5_offline_activities', 'fk_offline_act_qual'],
  ]) {
    const catalog = table === 'h5_catalog_items'
    const grant = catalog ? 'institution_application_id' : 'qualification_id'
    const key = catalog ? 'institution_request_key' : 'request_key'
    await add(table, 'original_qualification_id', 'CHAR(36) NULL')
    if (!catalog) {
      await add(table, 'store_id', 'CHAR(36) NULL, ADD FOREIGN KEY (store_id) REFERENCES h5_stores(id)')
      await add(table, 'request_key', 'VARCHAR(64) NULL')
    }
    await conn.query(
      'UPDATE ' +
        table +
        ' b JOIN h5_store_qualifications q ON q.id=b.' +
        grant +
        ' SET b.original_qualification_id=COALESCE(b.original_qualification_id,q.id),b.store_id=COALESCE(b.store_id,q.store_id)' +
        (table === 'h5_store_jobs' ? '' : ',b.updated_at=b.updated_at') +
        ' WHERE b.original_qualification_id IS NULL OR b.store_id IS NULL',
    )
    if (
      legacyForeignKey &&
      (await check(
        "SELECT 1 FROM information_schema.referential_constraints WHERE constraint_schema=DATABASE() AND table_name=? AND constraint_name=? AND delete_rule='CASCADE'",
        [table, legacyForeignKey],
      ))
    ) {
      await conn.query(
        'ALTER TABLE ' +
          table +
          ' DROP FOREIGN KEY ' +
          legacyForeignKey +
          ', ADD CONSTRAINT ' +
          legacyForeignKey +
          '_retain FOREIGN KEY (' +
          grant +
          ') REFERENCES h5_store_qualifications(id) ON DELETE RESTRICT',
      )
    }
    if (
      !(await check(
        "SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name='store_submission'",
        [table],
      ))
    ) {
      await conn.query(
        'ALTER TABLE ' +
          table +
          ' ADD UNIQUE KEY store_submission (store_id,' +
          key +
          '), ADD FOREIGN KEY (original_qualification_id) REFERENCES h5_store_qualifications(id) ON DELETE RESTRICT',
      )
    }
  }
  await conn.query(
    'INSERT INTO h5_qualification_permissions (qualification_type,action,priority,enabled) VALUES ? ON DUPLICATE KEY UPDATE id=id',
    [initialPermissions.map((p) => [p.type, p.action, p.priority, p.enabled])],
  )
  if (!(await check('SELECT 1 FROM h5_store_permission_history LIMIT 1', []))) {
    await conn.query(`INSERT INTO h5_store_permission_history (store_id,operator_id,action,qualification_type,reason,created_at)
      SELECT store_id,COALESCE(reviewed_by,applicant_user_id),'迁移资质记录',type,
      CASE status WHEN 'approved' THEN '已通过' WHEN 'pending' THEN '待审核' WHEN 'revoked' THEN '已撤销' WHEN 'withdrawn' THEN '已撤回' ELSE '未通过' END,
      COALESCE(reviewed_at,submitted_at) FROM h5_store_qualifications ORDER BY submitted_at,id`)
  }
}
