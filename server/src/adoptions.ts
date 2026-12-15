import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import type { AdoptionStatus } from '../../shared/institutions.mjs'
import { db, transaction } from './db.js'
import { optionalAuth, requireAuth } from './auth.js'
import { approvedApplication, hasRule } from './institution-access.js'
import { HttpError } from './errors.js'

export const adoptionInfoInput = z.object({
  petName: z.string().trim().max(60).default(''),
  petType: z.enum(['cat', 'dog', 'rabbit', 'other']),
  city: z.string().trim().min(1, '请填写所在城市').max(60),
  requirements: z.string().trim().min(1, '请填写领养条件').max(500),
}).strict()

export const adoptionsRouter = Router({ mergeParams: true })
const uuid = z.string().uuid()
const pageSize = 20

interface CaseRow extends RowDataPacket {
  owner: string
  status: AdoptionStatus
  selectedUserId: string | null
  revision: number
  petType: string | null
  petName: string
  city: string
  requirements: string
}

async function readCase(conn: Pick<PoolConnection, 'execute'>, id: string, lock = false) {
  // Serialize writers before reading the state, including older posts with no case row yet.
  if (lock) await conn.execute('SELECT id FROM h5_catalog_items WHERE id=? FOR UPDATE',[id])
  const [[item]] = await conn.execute<CaseRow[]>(`SELECT org.owner_user_id AS owner,
    COALESCE(c.status,'open') AS status,c.selected_user_id AS selectedUserId,COALESCE(c.revision,0) AS revision,
    COALESCE(c.pet_name,'') AS petName,c.pet_type AS petType,COALESCE(c.city,'') AS city,
    COALESCE(c.requirements,'') AS requirements
    FROM h5_catalog_items i JOIN h5_store_qualifications a ON a.id=i.institution_application_id
    JOIN h5_store_subject_links org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id
    LEFT JOIN h5_adoption_cases c ON c.item_id=i.id
    WHERE i.id=? AND i.published=TRUE AND i.institution_content='adoption' AND a.store_id=i.store_id AND ${hasRule("'adoption'")}
    AND ${approvedApplication} ${lock ? 'FOR UPDATE OF i,a' : ''}`, [id])
  if (!item) throw new HttpError(404, '领养帖不存在或已下架')
  return item
}

adoptionsRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next() })
adoptionsRouter.get('/', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page)
  const { owner, selectedUserId, ...details } = await readCase(db, id)
  const userId = req.user?.id
  const isOwner = owner === userId
  if (isOwner) {
    const [requests] = await db.execute<RowDataPacket[]>(`SELECT r.user_id AS userId,u.display_name AS name,r.phone,r.note
      FROM h5_adoption_requests r JOIN users u ON u.id=r.user_id WHERE r.item_id=?
      ORDER BY r.created_at DESC,r.user_id LIMIT ? OFFSET ?`, [id, pageSize+1,(page-1)*pageSize])
    return res.json({ ...details, isOwner, applied: false, chosen: false, selectedUserId,
      requests: requests.slice(0,pageSize), hasMore: requests.length > pageSize })
  }
  const [mine] = userId ? await db.execute<RowDataPacket[]>(
    'SELECT 1 FROM h5_adoption_requests WHERE item_id=? AND user_id=?',[id,userId]) : [[]]
  res.json({ ...details, isOwner, applied: Boolean(mine.length), chosen: Boolean(userId && selectedUserId === userId) })
})

adoptionsRouter.post('/apply', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const applicant = req.user.id
  const input = z.object({
    phone: z.string().trim().max(40).refine(servicePhone, '请填写有效联系电话'),
    note: z.string().trim().min(1,'请填写领养意向').max(500),
  }).strict().parse(req.body)
  const created = await transaction(async conn => {
    const item = await readCase(conn,id,true)
    if (item.owner === applicant) throw new HttpError(403,'不能申请自己发布的宠物')
    const [[existing]] = await conn.execute<RowDataPacket[]>(
      'SELECT 1 FROM h5_adoption_requests WHERE item_id=? AND user_id=?',[id,applicant])
    if (existing) return false
    if (item.status !== 'open') throw new HttpError(409,'当前已停止接受领养申请')
    await conn.execute('INSERT INTO h5_adoption_requests (item_id,user_id,phone,note) VALUES (?,?,?,?)',
      [id,applicant,input.phone,input.note])
    return true
  })
  res.status(created ? 201 : 200).json({ applied: true })
})

adoptionsRouter.put('/status', requireAuth, async (req,res) => {
  const id = uuid.parse(req.params.id)
  const input = z.object({status:z.enum(['open','matching','adopted']),revision:z.number().int().nonnegative(),
    applicantId:uuid.optional()}).strict().parse(req.body)
  await transaction(async conn => {
    const item = await readCase(conn,id,true)
    if (item.owner !== req.user.id) throw new HttpError(403,'仅发布机构可管理领养')
    if (input.revision !== item.revision) throw new HttpError(409,'领养状态已更新，请刷新查看')
    const valid = input.status === 'open' ? item.status !== 'open'
      : input.status === 'matching' ? item.status === 'open' : item.status === 'matching'
    if (!valid || (input.applicantId && input.status !== 'matching')) throw new HttpError(409,'领养状态变更无效')
    const selected = input.status === 'matching' ? input.applicantId ?? null : input.status === 'adopted' ? item.selectedUserId : null
    if (input.applicantId) {
      const [[request]] = await conn.execute<RowDataPacket[]>(
        'SELECT 1 FROM h5_adoption_requests WHERE item_id=? AND user_id=?',[id,input.applicantId])
      if (!request) throw new HttpError(400,'请选择本帖的申请人')
    }
    // Published adoption posts created before the case form acquire their row at their first update.
    await conn.execute(`INSERT INTO h5_adoption_cases (item_id,status,selected_user_id,revision) VALUES (?,?,?,1)
      ON DUPLICATE KEY UPDATE status=?,selected_user_id=?,revision=revision+1`, [id,input.status,selected,input.status,selected])
  })
  res.json({status:input.status,revision:input.revision+1})
})
