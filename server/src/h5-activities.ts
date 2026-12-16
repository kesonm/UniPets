import { submitReview, reviewStatus, withdrawReview } from './review-core.js'
import { requirePayment, queueRefund, type PaymentPhase } from './checkout.js'
import { storePublicId } from './store-identity.js'
import { canPayOnline } from './wechat-pay-config.js'
import { randomBytes, randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { optionalAuth, requireAuth } from './auth.js'
import { rows, transaction } from './db.js'
import { coordinatesInput, districtById, districtForPoint, knownDistrictInput } from './districts.js'
import { HttpError } from './errors.js'
import { activityAuthorized } from './institution-access.js'
import { mapPointToWgs84 } from './map-coordinates.js'
import { postImagePosition, readPostImage } from './post-images.js'
import { publicName } from './qualification-profile.js'
import { lockPublicationStore, resolvePublication } from './store-permissions.js'

export const h5ActivitiesRouter = Router()

const uuid = z.string().uuid()

const petPolicyInput = z.enum(['required', 'optional', 'none'])
const allowedSpeciesInput = z.enum(['all', 'dog', 'cat'])
const phoneInput = z.string().trim().min(6, '请填写有效的联系电话').max(32)

const performanceType = z.enum(['runway', 'contest', 'show', 'exhibition'])
interface ActivityRow {
  performanceType: string|null
  distanceMeters?:number|null
  id: string
  storeId: string
  qualificationId: string
  qualificationType: string
  userId: string
  provider: string
  institutionPhone: string | null
  title: string
  description: string
  startsAt: Date
  endsAt: Date
  signupDeadline: Date
  districtCode: string
  cityCode: string
  cityName: string
  venue: string
  latitude: number | null
  longitude: number | null
  capacity: number
  priceCents: number
  petPolicy: 'required' | 'optional' | 'none'
  allowedSpecies: 'all' | 'dog' | 'cat'
  safetyTags: string | string[]
  contactPhone: string
  imageCount: number
  signupCount: number
  createdAt: Date
  updatedAt: Date
}

interface SignupRow {
  participantRole: string|null
  id: string
  activityId: string
  petId: string | null
  petName: string
  petSpecies: string
  petBreed: string
  contactPhone: string
  attendeeCount: number
  note: string
  checkinCode: string
  paidCents: number
  status: 'confirmed' | 'cancelled'
  createdAt: Date
}

function parseSafetyTags(raw: string | string[]): string[] {
  const list = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!Array.isArray(list)) return []
  return list.map(v => String(v ?? '').trim()).filter(Boolean).slice(0, 10)
}

function makeCheckinCode() {
  return `PC-ACT-${randomBytes(3).toString('hex').toUpperCase()}`
}

export function activityStatus(row: {
  startsAt: Date
  endsAt: Date
  signupDeadline: Date
  capacity: number
  signupCount: number
}): 'open' | 'full' | 'closed' | 'ended' {
  const now = Date.now()
  if (now >= new Date(row.endsAt).getTime()) return 'ended'
  if (now >= new Date(row.signupDeadline).getTime()) return 'closed'
  if (Number(row.signupCount) >= Number(row.capacity)) return 'full'
  return 'open'
}

export const activityFrom = `FROM h5_offline_activities act
  JOIN h5_store_qualifications a ON a.id = act.qualification_id
  JOIN h5_store_subject_links org ON org.id = a.institution_id
  LEFT JOIN h5_stores site ON site.id = a.store_id`

const activityFields = `act.id, site.id AS storeId, act.qualification_id AS qualificationId, a.type AS qualificationType,
  act.user_id AS userId, ${publicName} AS provider, site.phone AS institutionPhone,
  act.title, act.description, act.performance_type AS performanceType, act.starts_at AS startsAt, act.ends_at AS endsAt,
  act.signup_deadline AS signupDeadline, act.district_code AS districtCode,
  act.city_code AS cityCode, act.city_name AS cityName, act.venue,
  CAST(act.latitude AS DOUBLE) AS latitude, CAST(act.longitude AS DOUBLE) AS longitude,
  act.capacity, act.price_cents AS priceCents, act.pet_policy AS petPolicy,
  act.allowed_species AS allowedSpecies, act.safety_tags AS safetyTags,
  act.contact_phone AS contactPhone,
  (SELECT COUNT(*) FROM h5_offline_activity_images img WHERE img.activity_id = act.id) AS imageCount,
  (SELECT COUNT(*) FROM h5_offline_activity_signups s WHERE s.activity_id = act.id AND s.status = 'confirmed') AS signupCount,
  act.created_at AS createdAt, act.updated_at AS updatedAt`

function serializeActivity(row: ActivityRow, viewerId?: string, mySignup?: SignupRow | null) {
  const capacity = Number(row.capacity || 0)
  const signupCount = Number(row.signupCount || 0)
  const district = districtById(row.districtCode) ?? null
  return {
    id: row.id,
    storeId: row.storeId,
    qualificationId: row.qualificationId,
    qualificationType: row.qualificationType,
    provider: row.provider,
    isPublisher: Boolean(viewerId && viewerId === row.userId),
    title: row.title,
    performanceType: row.performanceType,
    description: row.description,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    signupDeadline: row.signupDeadline,
    district,
    cityCode: row.cityCode || district?.serviceCityCode || '',
    cityName: row.cityName || district?.city || district?.name || '',
    venue: row.venue,
    coordinates:
      row.latitude !== null && row.longitude !== null
        ? { latitude: Number(row.latitude), longitude: Number(row.longitude) }
        : null,
    capacity,
    signupCount,
    remainingSeats: Math.max(0, capacity - signupCount),
    priceCents: Number(row.priceCents || 0),
    petPolicy: row.petPolicy,
    allowedSpecies: row.allowedSpecies,
    safetyTags: parseSafetyTags(row.safetyTags),
    contactPhone: row.contactPhone || row.institutionPhone || '',
    imageCount: Number(row.imageCount || 0),
    status: activityStatus({
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      signupDeadline: row.signupDeadline,
      capacity,
      signupCount,
    }),
    mySignup:
      mySignup && mySignup.status === 'confirmed'
        ? {
            id: mySignup.id,
            petId: mySignup.petId,
            petName: mySignup.petName,
            petSpecies: mySignup.petSpecies,
            petBreed: mySignup.petBreed,
            contactPhone: mySignup.contactPhone,
            attendeeCount: Number(mySignup.attendeeCount || 1),
            note: mySignup.note,
            participantRole: mySignup.participantRole,
            checkinCode: mySignup.checkinCode,
            paidCents: Number(mySignup.paidCents || 0),
            createdAt: mySignup.createdAt,
          }
        : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

h5ActivitiesRouter.get('/activities', optionalAuth, async (req, res) => {
  const query = z
    .object({
      originLat:z.coerce.number().min(-90).max(90).optional(),
      originLng:z.coerce.number().gt(-180).max(180).optional(),
      district: knownDistrictInput.optional(),
      cityCode: z.string().trim().max(32).optional(),
      storeId: uuid.optional(),
      qualificationId: uuid.optional(),
      performance: z.union([performanceType,z.literal('all')]).optional(),
      page: z.coerce.number().int().min(1).max(100000).optional(),
      mine: z.literal('1').optional(),
      q: z.string().trim().max(60).default(''),
    })
    .parse(req.query)

  const conditions = ['act.published = 1', activityAuthorized]
  const params: Array<string | number> = []

  if (query.performance === 'all') conditions.push('act.performance_type IS NOT NULL')
  else if (query.performance) {
    conditions.push('act.performance_type = ?')
    params.push(query.performance)
  }
  if (query.mine === '1') {
    if (!req.user) throw new HttpError(401, '请先登录')
    conditions.push(
      `EXISTS (SELECT 1 FROM h5_offline_activity_signups ms WHERE ms.activity_id = act.id AND ms.user_id = ? AND ms.status = 'confirmed')`,
    )
    params.push(req.user.id)
  }

  if (query.storeId) {
    conditions.push('site.id = ?')
    params.push(query.storeId)
  }
  if (query.qualificationId) {
    conditions.push('act.qualification_id = ?')
    params.push(query.qualificationId)
  }

  // Same-city filtering: match either city_code or city_name derived from district
  let filterCityCode = query.cityCode || ''
  let filterCityName = ''
  if (query.district) {
    const info = districtById(query.district)
    if (info?.serviceCityCode) filterCityCode = info.serviceCityCode
    if (info?.city || info?.name) filterCityName = info.city || info.name
  }
  if (filterCityCode || filterCityName) {
    if (filterCityCode && filterCityName) {
      conditions.push('(act.city_code = ? OR act.city_name = ?)')
      params.push(filterCityCode, filterCityName)
    } else if (filterCityCode) {
      conditions.push('act.city_code = ?')
      params.push(filterCityCode)
    } else {
      conditions.push('act.city_name = ?')
      params.push(filterCityName)
    }
  }

  if (query.q) {
    conditions.push(
      `LOCATE(?, CONCAT_WS(' ', act.title, act.description, act.venue, act.city_name, ${publicName})) > 0`,
    )
    params.push(query.q)
  }

  const origin = query.originLat !== undefined && query.originLng !== undefined ? [query.originLng,query.originLat] : []
  const distanceField = origin.length ? ', ST_Distance_Sphere(POINT(?,?), POINT(act.longitude,act.latitude)) AS distanceMeters' : ''
  const distanceOrder = origin.length ? 'distanceMeters IS NULL, distanceMeters ASC,' : ''
  const size = query.page ? 18 : 100
  const selected = await rows<ActivityRow>(
    `SELECT ${activityFields}${distanceField} ${activityFrom}
     WHERE ${conditions.join(' AND ')}
     ORDER BY ${distanceOrder} (act.ends_at < UTC_TIMESTAMP(3)) ASC, act.starts_at ASC, act.created_at DESC, act.id DESC
     LIMIT ? OFFSET ?`,
    [...origin, ...params, size + 1, ((query.page ?? 1) - 1) * size],
  )
  const list = selected.slice(0, size)

  const viewerId = req.user?.id
  const signupMap = new Map<string, SignupRow>()
  if (viewerId && list.length) {
    const ids = list.map(item => item.id)
    const signups = await rows<SignupRow>(
      `SELECT id, activity_id AS activityId, pet_id AS petId, pet_name AS petName,
              pet_species AS petSpecies, pet_breed AS petBreed, contact_phone AS contactPhone,
              attendee_count AS attendeeCount, participant_role AS participantRole, note, checkin_code AS checkinCode,
              paid_cents AS paidCents, status, created_at AS createdAt
       FROM h5_offline_activity_signups
       WHERE user_id = ? AND status = 'confirmed' AND activity_id IN (${ids.map(() => '?').join(',')})`,
      [viewerId, ...ids],
    )
    for (const s of signups) signupMap.set(s.activityId, s)
  }

  res.json({
    activities: list.map(row => ({...serializeActivity(row, viewerId, signupMap.get(row.id) ?? null), distanceMeters:row.distanceMeters ?? null})),
    hasMore: selected.length > size,
  })
})

h5ActivitiesRouter.get('/activities/:id/images/:position', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const pos = postImagePosition.parse(req.params.position)
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT img.image ${activityFrom}
     JOIN h5_offline_activity_images img ON img.activity_id = act.id
     WHERE act.id = ? AND img.position = ? AND act.published = 1 AND ${activityAuthorized}`,
    [id, pos],
  )
  if (!photo) throw new HttpError(404, '活动图片不存在')
  res.type('webp').send(photo.image)
})

h5ActivitiesRouter.get('/activities/:id', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [row] = await rows<ActivityRow & { storeNumber: string }>(
    `SELECT ${activityFields}, ${storePublicId('site.public_number')} AS storeNumber ${activityFrom}
      WHERE act.id = ? AND act.published = 1 AND ${activityAuthorized}`,
    [id],
  )
  if (!row) throw new HttpError(404, '线下活动不存在或已取消')

  let mySignup: SignupRow | null = null
  if (req.user?.id) {
    const [found] = await rows<SignupRow>(
      `SELECT id, activity_id AS activityId, pet_id AS petId, pet_name AS petName,
              pet_species AS petSpecies, pet_breed AS petBreed, contact_phone AS contactPhone,
              attendee_count AS attendeeCount, participant_role AS participantRole, note, checkin_code AS checkinCode,
              paid_cents AS paidCents, status, created_at AS createdAt
       FROM h5_offline_activity_signups
       WHERE activity_id = ? AND user_id = ? AND status = 'confirmed' LIMIT 1`,
      [id, req.user.id],
    )
    mySignup = found ?? null
  }

  res.json({ activity: { ...serializeActivity(row, req.user?.id, mySignup), canPayOnline: canPayOnline(row.storeNumber) } })
})

const isoDate = z
  .string()
  .trim()
  .refine(v => Number.isFinite(Date.parse(v)), '请选择有效的时间')

const createActivityInput = z
  .object({
    storeId: uuid.optional(),
    qualificationId: uuid.optional(),
    requestKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/).optional(),
    performanceType: performanceType.optional(),
    title: z.string().trim().min(2, '请填写活动标题').max(120),
    description: z.string().trim().min(10, '请详细介绍活动内容与流程（至少 10 个字）').max(3000),
    startsAt: isoDate,
    endsAt: isoDate,
    signupDeadline: isoDate.optional(),
    districtCode: knownDistrictInput.optional(),
    venue: z.string().trim().min(2, '请填写详细活动场地').max(160),
    location: coordinatesInput.nullable().optional(),
    capacity: z.number().int().min(1, '名额至少为 1').max(2000, '名额不能超过 2000'),
    priceCents: z.number().int().min(0, '费用不能为负数').max(10000000).default(0),
    petPolicy: petPolicyInput.default('optional'),
    allowedSpecies: allowedSpeciesInput.default('all'),
    safetyTags: z.array(z.string().trim().min(1).max(24)).max(8).default([]),
    contactPhone: z.string().trim().max(32).default(''),
    images: z.array(z.string().max(3 * 1024 * 1024)).min(1, '请至少上传 1 张活动封面图').max(3, '最多上传 3 张配图'),
  })
  .strict()

h5ActivitiesRouter.post('/activities', requireAuth, async (req, res) => {
  const input = createActivityInput.parse(req.body)
  const startMs = Date.parse(input.startsAt)
  const endMs = Date.parse(input.endsAt)
  if (endMs <= startMs) throw new HttpError(400, '活动结束时间必须晚于开始时间')
  const deadlineMs = input.signupDeadline ? Date.parse(input.signupDeadline) : startMs
  if (deadlineMs > endMs) throw new HttpError(400, '报名截止时间不能晚于活动结束时间')

  const images = await Promise.all(input.images.map(readPostImage))

  let resolvedDistrict = input.districtCode ? districtById(input.districtCode) : undefined
  if (!resolvedDistrict && input.location) {
    const point = mapPointToWgs84(input.location)
    resolvedDistrict = districtForPoint(point.latitude, point.longitude)
  }

  const id = await transaction(async conn => {
    if (input.requestKey) {
      const storeId = await lockPublicationStore(conn, req.user.id, input)
      const [[previous]] = await conn.execute<RowDataPacket[]>(
        'SELECT id, performance_type AS performanceType FROM h5_offline_activities WHERE store_id=? AND request_key=? FOR SHARE',
        [storeId, input.requestKey],
      )
      if (previous) {
        if (previous.performanceType !== (input.performanceType ?? null)) throw new HttpError(409, '此次提交已用于另一类活动')
        return previous.id as string
      }
    }
    const { storeId, qualificationId } = await resolvePublication(conn, req.user.id, 'offlineActivity', input)
    const [[site]] = await conn.execute<RowDataPacket[]>(
      'SELECT phone, city_code AS cityCode, district_code AS storeDistrict FROM h5_stores WHERE id=? FOR SHARE',
      [storeId],
    )
    if (!resolvedDistrict && site.storeDistrict) {
      resolvedDistrict = districtById(String(site.storeDistrict))
    }

    const id = randomUUID()
    const districtCode = resolvedDistrict?.id || ''
    const cityCode = resolvedDistrict?.serviceCityCode || String(site.cityCode || '')
    const cityName = resolvedDistrict?.city || resolvedDistrict?.name || ''
    const phone = input.contactPhone || String(site.phone || '')
    const allowedSpecies = input.petPolicy === 'none' ? 'all' : input.allowedSpecies

    await conn.execute(
      `INSERT INTO h5_offline_activities
         (id, store_id, qualification_id, original_qualification_id, request_key, user_id,
          title, description, performance_type, starts_at, ends_at, signup_deadline,
          district_code, city_code, city_name, venue, latitude, longitude, capacity, price_cents,
          pet_policy, allowed_species, safety_tags, contact_phone, published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        storeId,
        qualificationId,
        qualificationId,
        input.requestKey ?? null,
        req.user.id,
        input.title,
        input.description,
        input.performanceType ?? null,
        new Date(startMs),
        new Date(endMs),
        new Date(deadlineMs),
        districtCode,
        cityCode,
        cityName,
        input.venue,
        input.location?.latitude ?? null,
        input.location?.longitude ?? null,
        input.capacity,
        input.priceCents,
        input.petPolicy,
        allowedSpecies,
        JSON.stringify(input.safetyTags),
        phone,
      ],
    )

    for (const [idx, buf] of images.entries()) {
      await conn.execute(
        'INSERT INTO h5_offline_activity_images (activity_id, position, image) VALUES (?, ?, ?)',
        [id, idx + 1, buf],
      )
    }
    const status=await submitReview(conn,{kind:'activity',sourceId:id,userId:req.user.id,storeId,title:input.title,action:input.performanceType??'offlineActivity',body:input.description+input.venue,media:images.length>0})
    if(status!=='approved') await conn.execute('UPDATE h5_offline_activities SET published=0 WHERE id=?',[id])
    return id
  })

  res.status(201).json({ id,reviewStatus:await reviewStatus('activity',id) })
})

h5ActivitiesRouter.delete('/activities/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const [[item]] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_offline_activities WHERE id=? AND user_id=? FOR UPDATE',[id,req.user.id])
    if (!item) throw new HttpError(404, '活动不存在或无权删除')
    const [[paid]] = await conn.execute<RowDataPacket[]>(
      "SELECT id FROM h5_offline_activity_signups WHERE activity_id=? AND status='confirmed' AND paid_cents>0 LIMIT 1 FOR UPDATE",[id])
    if (paid) throw new HttpError(409,'活动存在已付费报名，无法直接删除')
    await withdrawReview(conn,'activity',id)
    await conn.execute('DELETE FROM h5_offline_activities WHERE id=?',[id])
  })
  res.json({ ok: true })
})

h5ActivitiesRouter.post('/activities/:id/signup', requireAuth, async (req, res) => {
  const signup = await transaction(conn => checkoutActivity(conn, req.user.id, uuid.parse(req.params.id), req.body))
  if ('priceCents' in signup) throw new HttpError(402, '请使用微信支付')
  res.status(signup.alreadyConfirmed ? 200 : 201).json(signup)
})

export async function checkoutActivity(conn: PoolConnection, userId: string, activityId: string, input: unknown, phase?: PaymentPhase) {
  const body = z
    .object({
      petId: uuid.nullable().optional(),
      contactPhone: phoneInput,
      attendeeCount: z.number().int().min(1, '到场人数至少为 1').max(10, '单次最多报名 10 人').default(1),
      participantRole: z.enum(['contestant','spectator']).optional(),
      note: z.string().trim().max(300).default(''),
    })
    .strict()
    .parse(input ?? {})

  const [[act]] = await conn.execute<RowDataPacket[]>(
    `SELECT act.id, act.title, ${storePublicId('site.public_number')} AS storeNumber,
            act.starts_at AS startsAt, act.ends_at AS endsAt, act.signup_deadline AS signupDeadline,
            act.capacity, act.price_cents AS priceCents, act.pet_policy AS petPolicy,
            act.allowed_species AS allowedSpecies, act.performance_type AS performanceType
     ${activityFrom}
     WHERE act.id = ? AND act.published = 1 AND ${activityAuthorized}
     FOR UPDATE OF act`,
    [activityId],
  )
  if (!act) throw new HttpError(404, '线下活动不存在或已下架')

  const now = Date.now()
  if (act.priceCents > 0 && now >= new Date(act.startsAt).getTime()) throw new HttpError(409, '收费活动已经开始')
  if (now >= new Date(act.endsAt).getTime()) throw new HttpError(409, '该活动已结束')
  if (now >= new Date(act.signupDeadline).getTime()) throw new HttpError(409, '报名已截止')

  const [[existing]] = await conn.execute<RowDataPacket[]>(
    `SELECT id, status, checkin_code AS checkinCode, paid_cents AS paidCents
     FROM h5_offline_activity_signups
     WHERE activity_id = ? AND user_id = ? FOR UPDATE`,
    [activityId, userId],
  )

  const [[countRow]] = await conn.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM h5_offline_activity_signups
     WHERE activity_id = ? AND status = 'confirmed'`,
    [activityId],
  )
  const confirmedCount = Number(countRow?.total || 0)
  const alreadyConfirmed = existing?.status === 'confirmed'
  if (!alreadyConfirmed && confirmedCount >= Number(act.capacity || 0)) {
    throw new HttpError(409, '活动名额已满')
  }

  let petId: string | null = null
  let petName = ''
  let petSpecies = ''
  let petBreed = ''

  if (Boolean(act.performanceType) !== Boolean(body.participantRole)) throw new HttpError(400, '请为演出比赛选择报名身份')
  const contestant = body.participantRole === 'contestant'
  if (contestant || (act.petPolicy !== 'none' && body.participantRole !== 'spectator')) {
    if (body.petId) {
      const [[pet]] = await conn.execute<RowDataPacket[]>(
        'SELECT id, name, species, breed FROM pets WHERE id = ? AND user_id = ? FOR SHARE',
        [body.petId, userId],
      )
      if (!pet) throw new HttpError(404, '所选宠物档案不存在')
      const sp = String(pet.species || '')
      if (act.allowedSpecies === 'dog' && sp !== 'dog') {
        throw new HttpError(400, '本场活动仅限犬类参加，请选择狗狗档案')
      }
      if (act.allowedSpecies === 'cat' && sp !== 'cat') {
        throw new HttpError(400, '本场活动仅限猫咪参加，请选择猫咪档案')
      }
      petId = String(pet.id)
      petName = String(pet.name || '')
      petSpecies = sp
      petBreed = String(pet.breed || '')
    } else if (contestant || act.petPolicy === 'required') {
      throw new HttpError(400, '本场活动需携宠参加，请先选择宠物档案')
    }
  }

  const paidCents = Number(act.priceCents || 0)
  if (alreadyConfirmed) {
    if (phase && phase.verifiedCents !== 'quote') throw new HttpError(409, '该场活动已报名')
    return {id:String(existing.id), checkinCode:String(existing.checkinCode), paidCents:Number(existing.paidCents), alreadyConfirmed}
  }
  phase?.checkStore(act.storeNumber)
  if (phase?.verifiedCents === 'quote') return { priceCents:paidCents, description:String(act.title) }
  requirePayment(paidCents, phase)
  const checkinCode = makeCheckinCode()

  if (existing) {
    await conn.execute(
      `UPDATE h5_offline_activity_signups
       SET pet_id = ?, pet_name = ?, pet_species = ?, pet_breed = ?,
           participant_role = ?, contact_phone = ?, attendee_count = ?, note = ?, paid_cents = ?, checkin_code = ?,
           status = 'confirmed', updated_at = UTC_TIMESTAMP(3)
       WHERE id = ?`,
      [
        petId,
        petName,
        petSpecies,
        petBreed,
        body.participantRole ?? null,
        body.contactPhone,
        body.attendeeCount,
        body.note,
        paidCents,
        checkinCode,
        existing.id,
      ],
    )
    return { id: String(existing.id), checkinCode, paidCents, alreadyConfirmed }
  }

  const signupId = randomUUID()
  await conn.execute(
    `INSERT INTO h5_offline_activity_signups
       (id, activity_id, user_id, pet_id, pet_name, pet_species, pet_breed,
        participant_role, contact_phone, attendee_count, note, checkin_code, paid_cents, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
    [
      signupId,
      activityId,
      userId,
      petId,
      petName,
      petSpecies,
      petBreed,
      body.participantRole ?? null,
      body.contactPhone,
      body.attendeeCount,
      body.note,
      checkinCode,
      paidCents,
    ],
  )
  return { id: signupId, checkinCode, paidCents, alreadyConfirmed: false }
}

h5ActivitiesRouter.delete('/activities/:id/signup', requireAuth, async (req, res) => {
  const activityId = uuid.parse(req.params.id)
  const refund = await transaction(async conn => {
    const [[activity]] = await conn.execute<RowDataPacket[]>(
      'SELECT starts_at<=UTC_TIMESTAMP(3) AS started FROM h5_offline_activities WHERE id=? FOR UPDATE',[activityId])
    if (!activity) throw new HttpError(404,'活动不存在')
    if (activity.started) throw new HttpError(409,'活动已开始，请联系主办方')
    const [[signup]] = await conn.execute<RowDataPacket[]>(
      "SELECT id FROM h5_offline_activity_signups WHERE activity_id=? AND user_id=? AND status='confirmed' FOR UPDATE",
      [activityId,req.user.id])
    if (!signup) throw new HttpError(404, '未找到有效报名记录')
    await conn.execute("UPDATE h5_offline_activity_signups SET status='cancelled', updated_at=UTC_TIMESTAMP(3) WHERE id=?", [signup.id])
    return queueRefund(conn, 'activity', signup.id, req.user.id)
  })
  res.json({ ok: true, refund })
})

h5ActivitiesRouter.get('/activities/:id/signups', requireAuth, async (req, res) => {
  const activityId = uuid.parse(req.params.id)
  const [act] = await rows<{ id: string }>(
    'SELECT id FROM h5_offline_activities WHERE id = ? AND user_id = ?',
    [activityId, req.user.id],
  )
  if (!act) throw new HttpError(403, '仅活动发布机构可查看报名名单')

  const signups = await rows<{
    id: string
    userName: string
    petId: string | null
    petName: string
    petSpecies: string
    petBreed: string
    contactPhone: string
    attendeeCount: number
    note: string
    checkinCode: string
    paidCents: number
    createdAt: Date
  }>(
    `SELECT s.id, COALESCE(NULLIF(u.display_name, ''), u.username) AS userName,
            s.pet_id AS petId, s.pet_name AS petName, s.pet_species AS petSpecies, s.pet_breed AS petBreed,
            s.participant_role AS participantRole, s.contact_phone AS contactPhone, s.attendee_count AS attendeeCount,
            s.note, s.checkin_code AS checkinCode, s.paid_cents AS paidCents, s.created_at AS createdAt
     FROM h5_offline_activity_signups s
     JOIN users u ON u.id = s.user_id
     WHERE s.activity_id = ? AND s.status = 'confirmed'
     ORDER BY s.created_at DESC`,
    [activityId],
  )

  res.json({
    signups: signups.map(s => ({
      ...s,
      attendeeCount: Number(s.attendeeCount || 1),
      paidCents: Number(s.paidCents || 0),
    })),
  })
})
