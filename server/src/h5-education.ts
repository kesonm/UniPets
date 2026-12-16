import { submitReview, reviewStatus, withdrawReview } from './review-core.js'
import { requirePayment, type PaymentPhase } from './checkout.js'
import { storePublicId } from './store-identity.js'
import { canPayOnline } from './wechat-pay-config.js'
import { randomBytes, randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { ownedPet } from './assets.js'
import { optionalAuth, requireAuth } from './auth.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { taskAuthorized } from './institution-access.js'
import { readPostImage } from './post-images.js'
import { publicName } from './qualification-profile.js'
import { lockPublicationStore, resolvePublication } from './store-permissions.js'

export const h5EducationRouter = Router()

const uuid = z.string().uuid()
const trackInput = z.enum(['pet', 'owner'])
const stageInput = z.enum(['kindergarten', 'primary', 'advanced', 'novice', 'homecare', 'career'])

export interface EducationTaskStep {
  title: string
  tip: string
}

interface TaskRow {
  id: string
  storeId: string
  qualificationId: string
  userId: string
  provider: string
  institutionPhone: string | null
  track: 'pet' | 'owner'
  stage: 'kindergarten' | 'primary' | 'advanced' | 'novice' | 'homecare' | 'career'
  title: string
  summary: string
  badgeName: string
  priceCents: number
  durationLabel: string
  certificateTitle: string
  steps: string | EducationTaskStep[]
  hasCover: number
  learnerCount: number
  createdAt: Date
  updatedAt: Date
}

interface EnrollmentRow {
  taskId: string
  subjectKey: string
  paidCents: number
  paymentStatus: 'paid' | 'free'
  certificateNo: string
  enrolledAt: Date
}

function parseSteps(raw: string | EducationTaskStep[]): EducationTaskStep[] {
  const list = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!Array.isArray(list)) return []
  return list
    .filter((item): item is { title?: unknown; tip?: unknown } => Boolean(item && typeof item === 'object'))
    .map(item => ({
      title: String(item.title ?? '').trim(),
      tip: String(item.tip ?? '').trim(),
    }))
    .filter(item => item.title.length > 0)
}

function makeCertificateNo() {
  const year = new Date().getUTCFullYear()
  return `PC-EDU-${year}-${randomBytes(3).toString('hex').toUpperCase()}`
}

export const taskFrom = `FROM h5_education_tasks t
  JOIN h5_store_qualifications a ON a.id = t.qualification_id
  JOIN h5_store_subject_links org ON org.id = a.institution_id
  LEFT JOIN h5_stores site ON site.id = a.store_id`

const taskFields = `t.id, site.id AS storeId, t.qualification_id AS qualificationId, t.user_id AS userId,
  ${publicName} AS provider, site.phone AS institutionPhone,
  t.track, t.stage, t.title, t.summary, t.badge_name AS badgeName,
  t.price_cents AS priceCents, t.duration_label AS durationLabel, t.certificate_title AS certificateTitle,
  t.steps, (t.cover_image IS NOT NULL) AS hasCover,
  (SELECT COUNT(*) FROM h5_education_enrollments e WHERE e.task_id = t.id) AS learnerCount,
  t.created_at AS createdAt, t.updated_at AS updatedAt`

h5EducationRouter.get('/education/tasks', optionalAuth, async (req, res) => {
  const query = z
    .object({
      track: trackInput.optional(),
      stage: stageInput.optional(),
      storeId: uuid.optional(),
      qualificationId: uuid.optional(),
      page: z.coerce.number().int().min(1).max(100000).optional(),
      petId: uuid.optional(),
      q: z.string().trim().max(60).default(''),
    })
    .parse(req.query)

  const conditions = ['t.published = 1', taskAuthorized]
  const params: Array<string | number> = []

  if (query.track) {
    conditions.push('t.track = ?')
    params.push(query.track)
  }
  if (query.stage) {
    conditions.push('t.stage = ?')
    params.push(query.stage)
  }
  if (query.storeId) {
    conditions.push('site.id = ?')
    params.push(query.storeId)
  }
  if (query.qualificationId) {
    conditions.push('t.qualification_id = ?')
    params.push(query.qualificationId)
  }
  if (query.q) {
    conditions.push(
      `LOCATE(?, CONCAT_WS(' ', t.title, t.summary, t.badge_name, t.certificate_title, t.duration_label, ${publicName})) > 0`,
    )
    params.push(query.q)
  }

  const size = query.page ? 18 : 100
  const selected = await rows<TaskRow>(
    `SELECT ${taskFields} ${taskFrom} WHERE ${conditions.join(' AND ')} ORDER BY t.updated_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    [...params, size + 1, ((query.page ?? 1) - 1) * size],
  )
  const list = selected.slice(0, size)

  const viewerId = req.user?.id
  const checkinsByTask = new Map<string, number[]>()
  const enrollmentByTask = new Map<string, EnrollmentRow>()

  if (viewerId && list.length) {
    const taskIds = list.map(t => t.id)
    const keys = query.petId ? ['owner', query.petId] : ['owner']
    const placeholders = taskIds.map(() => '?').join(',')
    const keyPlaceholders = keys.map(() => '?').join(',')
    const trackMap = new Map(list.map(t => [t.id, t.track]))

    const [checkins, enrollments] = await Promise.all([
      rows<{ taskId: string; subjectKey: string; stepIndex: number }>(
        `SELECT task_id AS taskId, subject_key AS subjectKey, step_index AS stepIndex
         FROM h5_education_task_checkins
         WHERE user_id = ? AND task_id IN (${placeholders}) AND subject_key IN (${keyPlaceholders})`,
        [viewerId, ...taskIds, ...keys],
      ),
      rows<EnrollmentRow>(
        `SELECT task_id AS taskId, subject_key AS subjectKey, paid_cents AS paidCents,
                payment_status AS paymentStatus, certificate_no AS certificateNo, enrolled_at AS enrolledAt
         FROM h5_education_enrollments
         WHERE user_id = ? AND task_id IN (${placeholders}) AND subject_key IN (${keyPlaceholders})`,
        [viewerId, ...taskIds, ...keys],
      ),
    ])

    for (const e of enrollments) {
      const expectedKey = trackMap.get(e.taskId) === 'pet' ? query.petId : 'owner'
      if (!expectedKey || e.subjectKey !== expectedKey) continue
      enrollmentByTask.set(e.taskId, e)
    }

    for (const c of checkins) {
      const expectedKey = trackMap.get(c.taskId) === 'pet' ? query.petId : 'owner'
      if (!expectedKey || c.subjectKey !== expectedKey) continue
      const arr = checkinsByTask.get(c.taskId) ?? []
      arr.push(Number(c.stepIndex))
      checkinsByTask.set(c.taskId, arr)
    }
  }

  const tasks = list.map(row => {
    const steps = parseSteps(row.steps)
    const enrollment = enrollmentByTask.get(row.id) ?? null
    const enrolled = Boolean(enrollment)
    const completedSteps = enrolled
      ? (checkinsByTask.get(row.id) ?? []).filter(i => i >= 0 && i < steps.length).sort((a, b) => a - b)
      : []
    const certificateTitle = row.certificateTitle || (row.badgeName ? `《${row.badgeName}》结业证书` : '课程结业证书')
    return {
      id: row.id,
      storeId: row.storeId,
      qualificationId: row.qualificationId,
      provider: row.provider,
      track: row.track,
      stage: row.stage,
      title: row.title,
      summary: row.summary,
      badgeName: row.badgeName,
      priceCents: Number(row.priceCents || 0),
      durationLabel: row.durationLabel || `${Math.max(7, steps.length * 3)}天 · ${steps.length}项任务`,
      certificateTitle,
      steps,
      stepCount: steps.length,
      hasCover: Boolean(row.hasCover),
      learnerCount: Number(row.learnerCount || 0),
      enrolled,
      enrolledAt: enrollment?.enrolledAt ?? null,
      certificateNo: enrollment?.certificateNo ?? null,
      completedSteps,
      completedCount: completedSteps.length,
      graduated: enrolled && steps.length > 0 && completedSteps.length >= steps.length,
      updatedAt: row.updatedAt,
    }
  })

  const earnedBadges = tasks
    .filter(t => t.graduated && t.badgeName)
    .map(t => ({ taskId: t.id, track: t.track, stage: t.stage, badgeName: t.badgeName, provider: t.provider }))

  res.json({ tasks, earnedBadges, hasMore: selected.length > size })
})

h5EducationRouter.get('/education/tasks/:id/cover', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [row] = await rows<{ image: Buffer | null }>(
    `SELECT t.cover_image AS image ${taskFrom} WHERE t.id = ? AND t.published = 1 AND ${taskAuthorized}`,
    [id],
  )
  if (!row?.image) throw new HttpError(404, '任务封面不存在')
  res.setHeader('Cache-Control', 'no-cache')
  res.type('webp').send(row.image)
})

h5EducationRouter.get('/education/tasks/:id', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { petId } = z.object({ petId: uuid.optional() }).parse(req.query)
  const [row] = await rows<TaskRow & { storeNumber: string }>(
    `SELECT ${taskFields}, ${storePublicId('site.public_number')} AS storeNumber ${taskFrom}
      WHERE t.id = ? AND t.published = 1 AND ${taskAuthorized}`,
    [id],
  )
  if (!row) throw new HttpError(404, '学习课程不存在或已下架')

  const steps = parseSteps(row.steps)
  const checkins: Record<number, { note: string; completedAt: Date }> = {}
  let enrollment: EnrollmentRow | null = null
  const viewerId = req.user?.id

  if (viewerId) {
    const subjectKey = row.track === 'pet' ? petId : 'owner'
    if (subjectKey) {
      const [foundEnroll, done] = await Promise.all([
        rows<EnrollmentRow>(
          `SELECT task_id AS taskId, subject_key AS subjectKey, paid_cents AS paidCents,
                  payment_status AS paymentStatus, certificate_no AS certificateNo, enrolled_at AS enrolledAt
           FROM h5_education_enrollments
           WHERE task_id = ? AND user_id = ? AND subject_key = ? LIMIT 1`,
          [id, viewerId, subjectKey],
        ),
        rows<{ stepIndex: number; note: string; completedAt: Date }>(
          `SELECT step_index AS stepIndex, note, completed_at AS completedAt
           FROM h5_education_task_checkins
           WHERE task_id = ? AND user_id = ? AND subject_key = ?`,
          [id, viewerId, subjectKey],
        ),
      ])
      enrollment = foundEnroll[0] ?? null
      if (enrollment) {
        for (const c of done) {
          if (c.stepIndex >= 0 && c.stepIndex < steps.length) {
            checkins[Number(c.stepIndex)] = { note: c.note, completedAt: c.completedAt }
          }
        }
      }
    }
  }

  const enrolled = Boolean(enrollment)
  const completedSteps = Object.keys(checkins).map(Number).sort((a, b) => a - b)
  const certificateTitle = row.certificateTitle || (row.badgeName ? `《${row.badgeName}》结业证书` : '课程结业证书')

  res.json({
    task: {
      id: row.id,
      canPayOnline: canPayOnline(row.storeNumber),
      storeId: row.storeId,
      qualificationId: row.qualificationId,
      isOwner: Boolean(viewerId && viewerId === row.userId),
      provider: row.provider,
      institutionPhone: row.institutionPhone,
      track: row.track,
      stage: row.stage,
      title: row.title,
      summary: row.summary,
      badgeName: row.badgeName,
      priceCents: Number(row.priceCents || 0),
      durationLabel: row.durationLabel || `${Math.max(7, steps.length * 3)}天 · ${steps.length}项任务`,
      certificateTitle,
      steps,
      stepCount: steps.length,
      hasCover: Boolean(row.hasCover),
      learnerCount: Number(row.learnerCount || 0),
      enrolled,
      paidCents: enrollment ? Number(enrollment.paidCents || 0) : null,
      enrolledAt: enrollment?.enrolledAt ?? null,
      certificateNo: enrollment?.certificateNo ?? null,
      completedSteps,
      completedCount: completedSteps.length,
      graduated: enrolled && steps.length > 0 && completedSteps.length >= steps.length,
      checkins,
      updatedAt: row.updatedAt,
    },
  })
})

const createTaskInput = z
  .object({
    storeId: uuid.optional(),
    qualificationId: uuid.optional(),
    requestKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/).optional(),
    track: trackInput,
    stage: stageInput,
    title: z.string().trim().min(2, '请填写课程标题').max(120),
    summary: z.string().trim().max(500).default(''),
    badgeName: z.string().trim().min(2, '请填写结业徽章名称').max(60),
    priceCents: z.number().int().min(0, '课程价格不能为负数').max(10000000).default(0),
    durationLabel: z.string().trim().max(40).default(''),
    certificateTitle: z.string().trim().max(80).default(''),
    steps: z
      .array(
        z
          .object({
            title: z.string().trim().min(2, '请填写教学任务标题').max(80),
            tip: z.string().trim().max(260).default(''),
          })
          .strict(),
      )
      .min(2, '请至少设置 2 项教学任务')
      .max(10, '最多设置 10 项教学任务'),
    coverImage: z.string().max(3 * 1024 * 1024).nullable().optional(),
  })
  .strict()
  .refine(input => (input.track === 'pet') === ['kindergarten', 'primary', 'advanced'].includes(input.stage), {
    path: ['stage'], message: '课程阶段与学习对象不匹配',
  })

h5EducationRouter.post('/education/tasks', requireAuth, async (req, res) => {
  const input = createTaskInput.parse(req.body)
  const coverBuf = input.coverImage ? await readPostImage(input.coverImage) : null
  const durationLabel = input.durationLabel || `${Math.max(7, input.steps.length * 3)}天 · ${input.steps.length}项任务`
  const certificateTitle = input.certificateTitle || `《${input.badgeName}》结业证书`

  const id = await transaction(async conn => {
    if (input.requestKey) {
      const storeId = await lockPublicationStore(conn, req.user.id, input)
      const [[previous]] = await conn.execute<RowDataPacket[]>(
        'SELECT id, track FROM h5_education_tasks WHERE store_id=? AND request_key=? FOR SHARE',
        [storeId, input.requestKey],
      )
      if (previous) {
        if (previous.track !== input.track) throw new HttpError(409, '此次提交已用于另一类课程')
        return previous.id as string
      }
    }
    const action = input.track === 'pet' ? 'petTask' : 'ownerTask'
    const { storeId, qualificationId } = await resolvePublication(conn, req.user.id, action, input)
    const id = randomUUID()
    await conn.execute(
      `INSERT INTO h5_education_tasks
         (id, store_id, qualification_id, original_qualification_id, request_key, user_id,
          track, stage, title, summary, badge_name, price_cents, duration_label, certificate_title, steps, cover_image, published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        storeId,
        qualificationId,
        qualificationId,
        input.requestKey ?? null,
        req.user.id,
        input.track,
        input.stage,
        input.title,
        input.summary,
        input.badgeName,
        input.priceCents,
        durationLabel,
        certificateTitle,
        JSON.stringify(input.steps),
        coverBuf,
      ],
    )
    const status=await submitReview(conn,{kind:'task',sourceId:id,userId:req.user.id,storeId,title:input.title,action,body:input.summary+JSON.stringify(input.steps)+certificateTitle,media:Boolean(coverBuf)})
    if(status!=='approved') await conn.execute('UPDATE h5_education_tasks SET published=0 WHERE id=?',[id])
    return id
  })

  res.status(201).json({ id,reviewStatus:await reviewStatus('task',id) })
})

h5EducationRouter.delete('/education/tasks/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const [[item]] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_education_tasks WHERE id=? AND user_id=? FOR UPDATE',[id,req.user.id])
    if (!item) throw new HttpError(404, '课程不存在或无权删除')
    const [[paid]] = await conn.execute<RowDataPacket[]>(
      "SELECT id FROM h5_education_enrollments WHERE task_id=? AND paid_cents>0 LIMIT 1 FOR UPDATE",[id])
    if (paid) throw new HttpError(409,'课程存在已付费报名，无法直接删除')
    await withdrawReview(conn,'task',id)
    await conn.execute('DELETE FROM h5_education_tasks WHERE id=?',[id])
  })
  res.json({ ok: true })
})

h5EducationRouter.post('/education/tasks/:id/enroll', requireAuth, async (req, res) => {
  const record = await transaction(conn => checkoutCourse(conn, req.user.id, uuid.parse(req.params.id), req.body))
  if ('priceCents' in record) throw new HttpError(402, '请使用微信支付')
  res.status(record.alreadyEnrolled ? 200 : 201).json(record)
})

export async function checkoutCourse(conn: PoolConnection, userId: string, taskId: string, input: unknown, phase?: PaymentPhase) {
  const body = z
    .object({
      petId: uuid.nullable().optional(),
      note: z.string().trim().max(300).default(''),
    })
    .strict()
    .parse(input ?? {})

  const [[task]] = await conn.execute<RowDataPacket[]>(
    `SELECT t.id, t.title, t.track, ${storePublicId('site.public_number')} AS storeNumber, t.price_cents AS priceCents ${taskFrom}
     WHERE t.id = ? AND t.published = 1 AND ${taskAuthorized} FOR UPDATE OF t`,
    [taskId],
  )
  if (!task) throw new HttpError(404, '学习课程不存在或已下架')

  let petId: string | null = null
  let subjectKey = 'owner'
  if (task.track === 'pet') {
    if (!body.petId) throw new HttpError(400, '请先选择参训的宠物档案')
    const [[pet]] = await conn.execute<RowDataPacket[]>('SELECT id FROM pets WHERE id=? AND user_id=? FOR SHARE',[body.petId,userId])
    if (!pet) throw new HttpError(404, '所选宠物档案不存在')
    petId = body.petId
    subjectKey = body.petId
  }

  const paidCents = Number(task.priceCents || 0)
  const paymentStatus = paidCents > 0 ? 'paid' : 'free'

  const [[existing]] = await conn.execute<RowDataPacket[]>(
    `SELECT id, paid_cents AS paidCents, payment_status AS paymentStatus, certificate_no AS certificateNo, enrolled_at AS enrolledAt
     FROM h5_education_enrollments
     WHERE task_id = ? AND user_id = ? AND subject_key = ? FOR UPDATE`,
    [taskId, userId, subjectKey],
  )
  if (existing) {
    if (phase && phase.verifiedCents !== 'quote') throw new HttpError(409,'课程已经报名')
    return {
      id:String(existing.id),
      enrolled:true,
      paidCents: Number(existing.paidCents || 0),
      paymentStatus: existing.paymentStatus as 'paid' | 'free',
      certificateNo: String(existing.certificateNo || ''),
      enrolledAt: existing.enrolledAt as Date,
      alreadyEnrolled: true,
    }
  }
  phase?.checkStore(task.storeNumber)
  if (phase?.verifiedCents === 'quote') return { priceCents:paidCents, description:String(task.title), subjectKey }
  requirePayment(paidCents,phase)
  const id = randomUUID()
  const certificateNo = makeCertificateNo()
  await conn.execute(
    `INSERT INTO h5_education_enrollments
       (id, task_id, user_id, pet_id, subject_key, paid_cents, payment_status, certificate_no, note, enrolled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
    [id, taskId, userId, petId, subjectKey, paidCents, paymentStatus, certificateNo, body.note],
  )
  return {
    id, enrolled:true, paidCents,
    paymentStatus,
    certificateNo,
    enrolledAt: new Date(),
    alreadyEnrolled: false,
  }
}

h5EducationRouter.put('/education/tasks/:id/checkins/:stepIndex', requireAuth, async (req, res) => {
  const taskId = uuid.parse(req.params.id)
  const stepIndex = z.coerce.number().int().min(0).max(9).parse(req.params.stepIndex)
  const body = z
    .object({
      completed: z.boolean(),
      petId: uuid.nullable().optional(),
      note: z.string().trim().max(300).default(''),
    })
    .strict()
    .parse(req.body)

  const [task] = await rows<{
    id: string
    track: 'pet' | 'owner'
    badgeName: string
    priceCents: number
    steps: string | EducationTaskStep[]
  }>(
    `SELECT t.id, t.track, t.badge_name AS badgeName, t.price_cents AS priceCents, t.steps ${taskFrom}
     WHERE t.id = ? AND t.published = 1 AND ${taskAuthorized}`,
    [taskId],
  )
  if (!task) throw new HttpError(404, '学习课程不存在或已下架')

  const steps = parseSteps(task.steps)
  if (stepIndex >= steps.length) throw new HttpError(400, '教学任务步骤不存在')

  let petId: string | null = null
  let subjectKey = 'owner'
  if (task.track === 'pet') {
    if (!body.petId) throw new HttpError(400, '请选择参与训练的宠物档案')
    await ownedPet(req.user.id, body.petId)
    petId = body.petId
    subjectKey = body.petId
  }

  const [enrolled] = await rows<{ id: string }>(
    `SELECT id FROM h5_education_enrollments WHERE task_id = ? AND user_id = ? AND subject_key = ? LIMIT 1`,
    [taskId, req.user.id, subjectKey],
  )
  if (!enrolled) {
    throw new HttpError(
      403,
      Number(task.priceCents || 0) > 0 ? '请先交费报名后再解锁学习打卡' : '请先报名课程后再开始学习打卡',
    )
  }

  if (body.completed) {
    await db.execute(
      `INSERT INTO h5_education_task_checkins (id, task_id, user_id, pet_id, subject_key, step_index, note, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE note = VALUES(note), completed_at = UTC_TIMESTAMP(3)`,
      [randomUUID(), taskId, req.user.id, petId, subjectKey, stepIndex, body.note],
    )
  } else {
    await db.execute(
      `DELETE FROM h5_education_task_checkins
       WHERE task_id = ? AND user_id = ? AND subject_key = ? AND step_index = ?`,
      [taskId, req.user.id, subjectKey, stepIndex],
    )
  }

  const done = await rows<{ stepIndex: number }>(
    `SELECT step_index AS stepIndex FROM h5_education_task_checkins
     WHERE task_id = ? AND user_id = ? AND subject_key = ?`,
    [taskId, req.user.id, subjectKey],
  )
  const completedSteps = done
    .map(r => Number(r.stepIndex))
    .filter(i => i >= 0 && i < steps.length)
    .sort((a, b) => a - b)

  res.json({
    completedSteps,
    completedCount: completedSteps.length,
    stepCount: steps.length,
    graduated: steps.length > 0 && completedSteps.length >= steps.length,
    badgeName: task.badgeName,
  })
})
