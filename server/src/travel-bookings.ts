import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { catalogStore, catalogVisible } from './catalog.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'

export const travelBookingRouter = Router()
travelBookingRouter.use(requireAuth)
const uuid = z.string().uuid()
const lookup = `SELECT i.id,i.category,i.publisher_user_id AS publisherId FROM h5_catalog_items i ${catalogStore}
  WHERE i.id=? AND i.module='travel' AND i.category IN ('hotels','places') AND ${catalogVisible}`
const date = z.string().date()
const booking = z
  .object({
    petId: uuid,
    travelDay: date,
    checkoutDay: date.optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d][\d ()-]{5,31}$/, '请填写联系电话'),
    details: z.string().trim().min(1, '请填写交接或入住要求').max(500),
  })
  .strict()
// An unavailable listing must not hide a reservation or prevent the owner from cancelling it.
export const travelHistorySelect = `SELECT b.id,b.item_id AS itemId,i.title,b.pet_id AS petId,b.pet_name AS petName,
  COALESCE(b.pet_identity_number,pi.identity_number) AS petIdentityNumber,b.status,
  IF(b.checkout_day IS NULL,'places','hotels') AS category,
  IF(i.module='travel' AND i.category=IF(b.checkout_day IS NULL,'places','hotels') AND ${catalogVisible},1,0) AS available,
  DATE_FORMAT(b.travel_day,'%Y-%m-%d') AS travelDay,DATE_FORMAT(b.checkout_day,'%Y-%m-%d') AS checkoutDay
  FROM h5_travel_bookings b JOIN h5_catalog_items i ON i.id=b.item_id ${catalogStore}
  LEFT JOIN pet_identities pi ON pi.pet_id=b.pet_id
  WHERE b.user_id=?`

travelBookingRouter.get('/mine', async (req, res) => {
  const category = z.enum(['places', 'hotels']).parse(req.query.category)
  const bookings = await rows(
    `${travelHistorySelect} AND b.checkout_day IS ${category === 'hotels' ? 'NOT NULL' : 'NULL'}
    ORDER BY b.created_at DESC,b.id`,
    [req.user.id],
  )
  res.json({ bookings })
})
travelBookingRouter.get('/:item', async (req, res) => {
  const itemId = uuid.parse(req.params.item)
  const [item] = await rows<{ publisherId: string | null }>(lookup, [itemId])
  if (!item) throw new HttpError(404, '项目已下架')
  const manages = req.isAdmin || item.publisherId === req.user.id
  const bookings = await rows(
    `SELECT b.id,b.pet_id AS petId,b.pet_name AS petName,
      COALESCE(b.pet_identity_number,pi.identity_number) AS petIdentityNumber,
      DATE_FORMAT(b.travel_day,'%Y-%m-%d') AS travelDay,
      DATE_FORMAT(b.checkout_day,'%Y-%m-%d') AS checkoutDay,b.phone,b.details,b.status,b.user_id=? AS mine
    FROM h5_travel_bookings b LEFT JOIN pet_identities pi ON pi.pet_id=b.pet_id
    WHERE b.item_id=? ${manages ? '' : 'AND b.user_id=?'} ORDER BY b.created_at DESC`,
    manages ? [req.user.id, itemId] : [req.user.id, itemId, req.user.id],
  )
  res.json({ bookings, manages })
})
travelBookingRouter.post('/:item', async (req, res) => {
  const itemId = uuid.parse(req.params.item),
    input = booking.parse(req.body)
  if (input.travelDay < new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10))
    throw new HttpError(400, '请选择今天或以后的日期')
  const id = await transaction(async (conn) => {
    const [[item]] = await conn.execute<RowDataPacket[]>(lookup + ' FOR UPDATE OF i', [itemId])
    if (!item) throw new HttpError(404, '项目已下架')
    if (item.category === 'hotels' && (!input.checkoutDay || input.checkoutDay <= input.travelDay))
      throw new HttpError(400, '退房日期应晚于入住日期')
    if (item.category === 'places' && input.checkoutDay) throw new HttpError(400, '托运申请无需退房日期')
    const [[pet]] = await conn.execute<RowDataPacket[]>(
      `SELECT p.name, pi.identity_number AS identityNumber
       FROM pets p LEFT JOIN pet_identities pi ON pi.pet_id=p.id
       WHERE p.id=? AND p.user_id=?`,
      [input.petId, req.user.id],
    )
    if (!pet) throw new HttpError(400, '请选择自己的宠物')
    const [[previous]] = await conn.execute<RowDataPacket[]>(
      `SELECT id,phone,details,DATE_FORMAT(checkout_day,'%Y-%m-%d') AS checkoutDay FROM h5_travel_bookings WHERE item_id=? AND user_id=? AND pet_id=? AND travel_day=? AND status NOT IN ('cancelled','completed') LIMIT 1`,
      [itemId, req.user.id, input.petId, input.travelDay],
    )
    if (previous) {
      if (
        previous.phone === input.phone &&
        previous.details === input.details &&
        previous.checkoutDay === (input.checkoutDay ?? null)
      )
        return previous.id
      throw new HttpError(409, '这只宠物当天已有预约，请先取消原预约再修改')
    }
    const id = randomUUID()
    await conn.execute(
      'INSERT INTO h5_travel_bookings (id,item_id,user_id,pet_id,pet_name,pet_identity_number,travel_day,checkout_day,phone,details) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [
        id,
        itemId,
        req.user.id,
        input.petId,
        pet.name,
        pet.identityNumber ?? null,
        input.travelDay,
        input.checkoutDay ?? null,
        input.phone,
        input.details,
      ],
    )
    return id
  })
  res.status(201).json({ id })
})
travelBookingRouter.post('/:item/:id/status', async (req, res) => {
  const itemId = uuid.parse(req.params.item),
    id = uuid.parse(req.params.id)
  const { status } = z
    .object({ status: z.enum(['accepted', 'started', 'completed', 'cancelled']) })
    .strict()
    .parse(req.body)
  await transaction(async (conn) => {
    const [[row]] = await conn.execute<RowDataPacket[]>(
      `SELECT b.status,b.user_id AS userId,i.publisher_user_id AS publisherId
      FROM h5_travel_bookings b JOIN h5_catalog_items i ON i.id=b.item_id WHERE b.id=? AND b.item_id=? FOR UPDATE`,
      [id, itemId],
    )
    if (!row) throw new HttpError(404, '预约记录不存在')
    const manages = req.isAdmin || row.publisherId === req.user.id
    if (!manages && (req.user.id !== row.userId || status !== 'cancelled'))
      throw new HttpError(403, '无权操作此记录')
    if (row.status === status) return
    const expected = {
      accepted: ['requested'],
      started: ['accepted'],
      completed: ['started'],
      cancelled: ['requested', 'accepted'],
    }
    if (!expected[status].includes(row.status)) throw new HttpError(409, '预约状态已变化，请刷新')
    await conn.execute('UPDATE h5_travel_bookings SET status=? WHERE id=?', [status, id])
  })
  res.json({ ok: true })
})
