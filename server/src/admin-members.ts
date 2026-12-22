import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { storePublicId } from './store-identity.js'
import { deskPetGrants, grantDeskPetMembership, revokeDeskPetGrant } from './desk-pet-membership.js'
import { deskPetCapabilities } from './desk-pet-generation.js'

export const membersRouter = Router()
const uuid = z.string().uuid()
// Match auth.publicUserId for both display and search. Only pass trusted SQL column names.
export const publicUserIdSql = (column: string) =>
  `CONCAT(CHAR(65+FLOOR(${column}/676000),65+MOD(FLOOR(${column}/26000),26),65+MOD(FLOOR(${column}/1000),26) USING utf8mb4),LPAD(MOD(${column},1000),3,'0'))`
const publicId = publicUserIdSql('u.public_number')
const storeId = storePublicId('s.public_number')
const notFound = () => new HttpError(404, '记录不存在或已删除')

export async function purchaseSummary(userId: string) {
  const [summary] = await rows(
    `SELECT COUNT(*) AS orderCount,COALESCE(SUM(o.total_cents),0) AS spend,
    COALESCE(SUM(IF(o.discount_percent<100 AND o.points_spent=0,
      (SELECT SUM(line.unit_cents*line.quantity) FROM h5_order_items line WHERE line.order_id=o.id)-o.total_cents,0)),0) AS savings
    FROM h5_orders o WHERE o.user_id=? AND o.status<>'cancelled' AND NOT EXISTS
    (SELECT 1 FROM h5_wechat_receipts w WHERE w.kind='cart' AND w.business_id=o.id AND w.refund_state='refunded')`,
    [userId],
  )
  return summary
}

export function recentOrders(userId: string) {
  return rows(
    `SELECT o.id,o.status,o.total_cents AS totalCents,o.created_at AS createdAt,o.points_spent AS pointsSpent,
    o.discount_percent AS discountPercent,
    (SELECT GROUP_CONCAT(title ORDER BY title SEPARATOR '、') FROM h5_order_items WHERE order_id=o.id) AS title
    FROM h5_orders o WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 10`,
    [userId],
  )
}

membersRouter.get('/users/:id', async (req, res) => {
  const userId = uuid.parse(req.params.id)
  const [record] = await rows(
    `SELECT u.display_name AS name,${publicId} AS publicId,u.username,u.created_at AS createdAt,
    u.disabled_at AS disabledAt,s.name AS storeName,${storeId} AS storeNumber,
    (SELECT COUNT(*) FROM h5_posts p WHERE p.user_id=u.id) AS posts,
    (SELECT COUNT(*) FROM h5_stories p WHERE p.user_id=u.id AND p.published_at IS NOT NULL) AS works,
    (SELECT COALESCE(SUM(quantity),0) FROM h5_wallet_entries WHERE user_id=u.id AND currency='points') AS points
    FROM users u LEFT JOIN h5_stores s ON s.owner_user_id=u.id WHERE u.id=?`,
    [userId],
  )
  if (!record) throw notFound()
  const canManageDeskPet = res.locals.level === 'admin'
  const [summary, pets, partners, orders, ledger, deskPets, grants] = await Promise.all([
    purchaseSummary(userId),
    rows(
      `SELECT p.name,p.species,i.identity_number AS identityNumber FROM pets p
      LEFT JOIN pet_identities i ON i.pet_id=p.id WHERE p.user_id=? ORDER BY p.created_at DESC`,
      [userId],
    ),
    rows('SELECT kind,status,tier,discount_percent AS percent FROM h5_partner_applications WHERE user_id=?', [userId]),
    recentOrders(userId),
    rows(
      `SELECT label,quantity,created_at AS createdAt FROM h5_wallet_entries
      WHERE user_id=? AND currency='points' ORDER BY created_at DESC,id DESC LIMIT 10`,
      [userId],
    ),
    deskPetCapabilities(userId),
    canManageDeskPet ? deskPetGrants(userId) : [],
  ])
  const deskPetMembership = { ...deskPets.membership, generated: deskPets.generated, generationLimit: deskPets.generationLimit }
  res.json({ record, summary, pets, partners, orders, ledger, deskPetMembership, canManageDeskPet, deskPetGrants: grants })
})

membersRouter.post('/users/:id/desk-pet/grants', async (req, res) => {
  if (res.locals.level !== 'admin') throw new HttpError(403, '仅管理员可开通桌宠会员')
  res.json(await grantDeskPetMembership(uuid.parse(req.params.id), req.user.id, req.body))
})

membersRouter.post('/users/:id/desk-pet/grants/:grantId/revoke', async (req, res) => {
  if (res.locals.level !== 'admin') throw new HttpError(403, '仅管理员可撤销桌宠会员')
  res.json(await revokeDeskPetGrant(uuid.parse(req.params.id), uuid.parse(req.params.grantId), req.user.id, req.body))
})

membersRouter.post('/users/:id/points', async (req, res) => {
  const userId = uuid.parse(req.params.id)
  const { delta, reason } = z
    .object({
      delta: z.number().int().min(-100000).max(100000).refine((n) => n !== 0, '积分变动不能为 0'),
      reason: z.string().trim().min(2, '请填写至少 2 个字的调账原因').max(80, '原因最多 80 个字'),
    })
    .strict()
    .parse(req.body)

  const balance = await transaction(async (conn) => {
    const [[u]] = await conn.execute<RowDataPacket[]>('SELECT id FROM users WHERE id=? FOR UPDATE', [userId])
    if (!u) throw notFound()
    const [[bal]] = await conn.execute<RowDataPacket[]>(
      "SELECT COALESCE(SUM(quantity),0) AS points FROM h5_wallet_entries WHERE user_id=? AND currency='points'",
      [userId],
    )
    const current = Number(bal?.points || 0)
    if (current + delta < 0) throw new HttpError(400, `用户当前余额仅 ${current} 积分，无法扣减 ${Math.abs(delta)} 积分`)
    await conn.execute(
      "INSERT INTO h5_wallet_entries(user_id,currency,label,quantity) VALUES(?,'points',?,?)",
      [userId, '后台调账：' + reason, delta],
    )
    return current + delta
  })
  res.json({ ok: true, points: balance })
})

membersRouter.get('/stores/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [record] = await rows(
    `SELECT s.name,${storeId} AS publicId,s.enabled,s.address,s.phone,s.bio,s.created_at AS createdAt,
    u.display_name AS owner,${publicId} AS ownerId,
    (SELECT COUNT(*) FROM h5_catalog_items i WHERE i.store_id=s.id AND i.kind='product') AS products,
    (SELECT COUNT(*) FROM h5_catalog_items i WHERE i.store_id=s.id AND i.kind NOT IN ('product','group')) AS projects,
    (SELECT COUNT(*) FROM h5_offline_activities a WHERE a.store_id=s.id) AS activities,
    (SELECT COUNT(*) FROM h5_store_jobs j WHERE j.store_id=s.id) AS jobs,
    (SELECT COUNT(*) FROM h5_education_tasks t WHERE t.store_id=s.id) AS tasks,
    (SELECT COUNT(*) FROM h5_posts p WHERE p.store_id=s.id) AS posts
    FROM h5_stores s LEFT JOIN users u ON u.id=s.owner_user_id WHERE s.id=?`,
    [id],
  )
  if (!record) throw notFound()
  const qualifications = await rows(
    `SELECT type,status,reason,submitted_at AS submittedAt,expires_at AS expiresAt
    FROM h5_store_qualifications WHERE store_id=? ORDER BY submitted_at DESC,id DESC`,
    [id],
  )
  res.json({ record, qualifications })
})

membersRouter.get('/pets/:id', async (req, res) => {
  // Never return biometric data, feature vectors or image digests to the management UI.
  const [record] = await rows(
    `SELECT p.name,p.species,p.breed,p.gender,p.created_at AS createdAt,
    DATE_FORMAT(p.birthday,'%Y-%m-%d') AS birthday,u.display_name AS owner,${publicId} AS ownerId,
    i.identity_number AS publicId,i.issued_at AS issuedAt,
    CASE WHEN COALESCE(c.feature_version,d.feature_version)='opencv-orb-v1' THEN '单张鼻纹（待补录）'
      WHEN c.pet_id IS NOT NULL THEN '猫脸与鼻纹' WHEN d.pet_id IS NOT NULL THEN '犬鼻纹'
      WHEN i.feature_version IS NOT NULL THEN '历史登记' ELSE '未登记' END AS registration,
    COALESCE(c.feature_version,d.feature_version,i.feature_version) AS version
    FROM pets p JOIN users u ON u.id=p.user_id LEFT JOIN pet_identities i ON i.pet_id=p.id
    LEFT JOIN pet_cat_noseprints c ON c.pet_id=p.id LEFT JOIN pet_dog_noseprints d ON d.pet_id=p.id WHERE p.id=?`,
    [uuid.parse(req.params.id)],
  )
  if (!record) throw notFound()
  res.json({ record })
})
