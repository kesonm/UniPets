import { communityVisible, submitCommunityText } from './community-review.js'
import { reviewStatus, withdrawReview } from './review-core.js'
import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { optionalAuth, requireAuth } from './auth.js'
import { rows, transaction } from './db.js'
import { coordinatesInput, districtById, districtForPoint, knownDistrictInput } from './districts.js'
import { HttpError } from './errors.js'

export const meetups = Router()
const idInput = z.string().uuid()
meetups.get('/', optionalAuth, async (req, res) => {
  const q = z
    .object({
      district: knownDistrictInput.optional(),
      id: idInput.optional(),
      mine: z.literal('1').optional(),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().gt(-180).max(180).optional(),
    })
    .parse(req.query)
  const coords = q.lat !== undefined && q.lng !== undefined ? [q.lng, q.lat] : []
  const city = q.district && districtById(q.district)?.serviceCityCode
  if (q.mine && !req.user) throw new HttpError(401, '请先登录')
  const myFilter = q.mine
    ? 'AND (m.owner_id=? OR EXISTS(SELECT 1 FROM h5_pet_meetup_members mine WHERE mine.meetup_id=m.id AND mine.user_id=?))'
    : ''
  const list = await rows(
    `SELECT m.id,m.title,m.venue,m.starts_at AS startsAt,m.capacity,m.district_id AS districtId,
    u.display_name AS host,m.owner_id=? AS isOwner,1+(SELECT COUNT(*) FROM h5_pet_meetup_members j WHERE j.meetup_id=m.id) AS joined,
    EXISTS(SELECT 1 FROM h5_pet_meetup_members j WHERE j.meetup_id=m.id AND j.user_id=?) AS attending,
    ${coords.length ? 'ST_Distance_Sphere(POINT(?,?), POINT(m.longitude,m.latitude))' : 'NULL'} AS meters
    FROM h5_pet_meetups m JOIN users u ON u.id=m.owner_id
    WHERE ${communityVisible('meetup','m.id')} AND ${q.id ? 'm.id=?' : q.mine ? 'TRUE' : 'm.starts_at>UTC_TIMESTAMP(3)'} ${myFilter} ${city && !q.id ? 'AND m.city_code=?' : ''}
    ORDER BY ${coords.length ? 'meters,' : ''}m.starts_at,m.id LIMIT 100`,
    [
      req.user?.id ?? null,
      req.user?.id ?? null,
      ...coords,
      ...(q.id ? [q.id] : []),
      ...(q.mine ? [req.user.id, req.user.id] : []),
      ...(city && !q.id ? [city] : []),
    ],
  )
  const participants =
    q.id && list[0]?.isOwner
      ? await rows<{ name: string }>(
          `SELECT u.display_name AS name FROM h5_pet_meetup_members j
    JOIN users u ON u.id=j.user_id WHERE j.meetup_id=? ORDER BY u.display_name,user_id`,
          [q.id],
        )
      : []
  res.json({
    participants,
    items: list.map((item) => ({ ...item, district: districtById(item.districtId)?.name })),
  })
})
meetups.post('/', requireAuth, async (req, res) => {
  const data = z
    .object({
      requestId: idInput.optional(),
      title: z.string().trim().min(1).max(80),
      venue: z.string().trim().min(1).max(120),
      startsAt: z.string().datetime(),
      capacity: z.number().int().min(2).max(100),
      coordinates: coordinatesInput,
    })
    .parse(req.body)
  const starts = new Date(data.startsAt)
  if (starts.getTime() <= Date.now()) throw new HttpError(400, '请选择未来的集合时间')
  const district = districtForPoint(data.coordinates.latitude, data.coordinates.longitude)
  if (!district?.serviceCityCode) throw new HttpError(400, '请选择能够识别城市的集合点')
  const cityCode = district.serviceCityCode
  const id = data.requestId ?? randomUUID()
  try {
    const status = await transaction(async conn => {
      await conn.execute(
        `INSERT INTO h5_pet_meetups (id,owner_id,title,venue,starts_at,capacity,district_id,city_code,latitude,longitude)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, req.user.id, data.title, data.venue, starts, data.capacity, district.id, cityCode,
          data.coordinates.latitude, data.coordinates.longitude],
      )
      return submitCommunityText(conn,'meetup',id,req.user.id,data.venue,data.title)
    })
    res.status(201).json({id,reviewStatus:status})
  } catch (cause) {
    if ((cause as { code?: string }).code !== 'ER_DUP_ENTRY') throw cause
    const [same] = await rows(
      `SELECT id FROM h5_pet_meetups WHERE id=? AND owner_id=? AND title=? AND venue=?
      AND starts_at=? AND capacity=? AND latitude=? AND longitude=?`,
      [
        id,
        req.user.id,
        data.title,
        data.venue,
        starts,
        data.capacity,
        data.coordinates.latitude,
        data.coordinates.longitude,
      ],
    )
    if (!same) throw new HttpError(409, '邀约提交记录已变化，请重新发起')
    res.json({ id, reviewStatus:await reviewStatus('meetup',id) })
  }
})
meetups.put('/:id/attendance', requireAuth, async (req, res) => {
  const id = idInput.parse(req.params.id),
    { active } = z.object({ active: z.boolean() }).parse(req.body)
  await transaction(async (conn) => {
    const [[item]] = await conn.query<RowDataPacket[]>(
      `SELECT owner_id,capacity,starts_at>UTC_TIMESTAMP(3) AS upcoming FROM h5_pet_meetups m
        WHERE m.id=? ${active ? 'AND '+communityVisible('meetup','m.id') : ''} FOR UPDATE`,
      [id],
    )
    if (!item) throw new HttpError(404, '邀约不存在')
    if (!item.upcoming || item.owner_id === req.user.id) throw new HttpError(400, '当前无法更改参与状态')
    if (!active) {
      await conn.execute('DELETE FROM h5_pet_meetup_members WHERE meetup_id=? AND user_id=?', [id, req.user.id])
      return
    }
    const [members] = await conn.query<RowDataPacket[]>(
      'SELECT user_id FROM h5_pet_meetup_members WHERE meetup_id=?',
      [id],
    )
    if (members.some((member) => member.user_id === req.user.id)) return
    if (members.length + 1 >= item.capacity) throw new HttpError(409, '拼玩人数已满')
    await conn.execute('INSERT INTO h5_pet_meetup_members VALUES (?,?)', [id, req.user.id])
  })
  res.json({ ok: true })
})
meetups.delete('/:id', requireAuth, async (req, res) => {
  const id = idInput.parse(req.params.id)
  await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>('DELETE FROM h5_pet_meetups WHERE id=? AND owner_id=?', [id,req.user.id])
    if (!result.affectedRows) throw new HttpError(404, '邀约不存在或无权取消')
    await withdrawReview(conn,'meetup',id)
  })
  res.json({ ok: true })
})
