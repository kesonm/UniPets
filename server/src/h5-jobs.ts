import { submitReview, reviewStatus, withdrawReview } from './review-core.js'
import { randomUUID } from 'node:crypto'
import { Router, type Request } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { employmentTypes, jobCategories, jobCategoryMaxLength, type EmploymentType, type JobCategory, type JobStatus, type StoreJob } from '../../shared/h5-jobs.mjs'
import { requireAuth } from './auth.js'
import { db, rows, transaction } from './db.js'
import { districtById, districtInput, serviceCityInput } from './districts.js'
import { applicationFrom, approvedApplication, jobAuthorized } from './institution-access.js'
import { allowedActions, resolvePublication } from './store-permissions.js'
import { HttpError } from './errors.js'
import { postImagePosition, postImagesInput, readPostImage } from './post-images.js'

export const h5JobsRouter = Router()
const route = '/jobs'
const uuid = z.string().uuid()
const categoryInput = z.custom<JobCategory>(value => typeof value === 'string' && Object.hasOwn(jobCategories,value), '请选择岗位类别')
const typeInput = z.custom<EmploymentType>(value => typeof value === 'string' && Object.hasOwn(employmentTypes,value), '请选择用工类型')
const page = z.coerce.number().int().min(1).max(100000).default(1)
const pageSize = 18
const listInput = z.object({
  page,
  storeId: uuid.optional(),
  qualificationId: uuid.optional(),
  city: serviceCityInput.optional(),
  category: categoryInput.optional(),
  type: typeInput.optional(),
  district: districtInput.optional(),
  q: z.string().trim().max(60).default(''),
}).strict()
const jobInput = z.object({
  requestKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/).optional(),
  title: z.string().trim().min(1,'请填写岗位名称').max(80),
  category: categoryInput,
  customCategory: z.string().trim().min(1,'请填写岗位类别').max(jobCategoryMaxLength)
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u,'岗位类别需填写为单行文字').optional(),
  employmentType: typeInput,
  salary: z.string().trim().min(1,'请填写薪资').max(40),
  description: z.string().trim().min(1,'请填写岗位职责和要求').max(2000),
  images: postImagesInput,
  internalDemo: z.boolean().default(false),
}).strict().refine(job => job.customCategory === undefined || job.category === 'other', {
  path:['customCategory'], message:'请选择其他岗位后再填写自定义类别',
})

export const storeJobsFrom = `h5_store_jobs j LEFT JOIN h5_stores s ON s.id=j.store_id
  LEFT JOIN h5_store_qualifications a ON a.id=j.qualification_id
  LEFT JOIN h5_store_subject_links org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id`
export const jobEmployerName = 's.name'
export const jobEmployerAddress = "COALESCE(s.address,'')"
export const jobEmployerCity = 's.city_code'
const employerAvailable = jobAuthorized
export const storeJobFields = `j.id,j.store_id AS storeId,j.qualification_id AS qualificationId,a.type AS qualificationType,
  j.title,j.category,j.custom_category AS customCategory,j.employment_type AS employmentType,
  j.salary,j.description,j.status,j.created_at AS createdAt,j.published_at AS publishedAt,
  j.internal_demo AS internalDemo,(SELECT COUNT(*) FROM h5_store_job_images ji WHERE ji.job_id=j.id) AS imageCount,
  ${jobEmployerName} AS storeName,${jobEmployerCity} AS cityCode,${jobEmployerAddress} AS address,COALESCE(s.phone,'') AS phone`
export const publicStoreJobScope = `j.status='published' AND j.internal_demo=FALSE AND ${employerAvailable}`
const imagesFrom = `${storeJobsFrom} JOIN h5_store_job_images ji ON ji.job_id=j.id`

h5JobsRouter.get(route+'/:id/images/:position', async (req,res) => {
  const [photo] = await rows<{image:Buffer}>(`SELECT ji.image FROM ${imagesFrom}
    WHERE j.id=? AND ji.position=? AND ${publicStoreJobScope}`, [uuid.parse(req.params.id),postImagePosition.parse(req.params.position)])
  if (!photo) throw new HttpError(404,'招聘图片不存在')
  res.type('webp').send(photo.image)
})

h5JobsRouter.get(route, async (req,res) => {
  const filter = listInput.parse(req.query)
  const conditions = [publicStoreJobScope]
  const values: string[] = []
  for (const [column,value] of [['j.store_id',filter.storeId],[jobEmployerCity,filter.city],['j.category',filter.category],['j.employment_type',filter.type]]) {
    if (value) {
      conditions.push(column+'=?')
      values.push(value)
    }
  }
  if (filter.qualificationId) {
    // Pre-qualification openings follow the same priority rule as new openings.
    conditions.push(`COALESCE(j.qualification_id, (SELECT a.id ${applicationFrom}
      JOIN h5_qualification_permissions p ON p.qualification_type=a.type AND p.action='job' AND p.enabled=1
      WHERE a.store_id=j.store_id AND ${approvedApplication} ORDER BY p.priority,p.qualification_type,a.id LIMIT 1))=?`)
    values.push(filter.qualificationId)
  }
  if (filter.q) {
    conditions.push(`LOCATE(?,CONCAT_WS(' ',j.title,${jobEmployerName},j.description,j.custom_category))>0`)
    values.push(filter.q)
  }
  const nearbyCity = filter.city ? undefined : districtById(filter.district)?.serviceCityCode
  const cityOrder = nearbyCity ? `(${jobEmployerCity}=?) DESC,` : ''
  if (nearbyCity) values.push(nearbyCity)
  const items = await rows<StoreJob>(`SELECT ${storeJobFields} FROM ${storeJobsFrom}
    WHERE ${conditions.join(' AND ')} ORDER BY ${cityOrder}j.published_at DESC,j.id DESC LIMIT ? OFFSET ?`,
  [...values,pageSize+1,(filter.page-1)*pageSize])
  res.json({items:items.slice(0,pageSize),hasMore:items.length>pageSize})
})

h5JobsRouter.get(route+'/:id', async (req,res) => {
  const [job] = await rows<StoreJob>(`SELECT ${storeJobFields} FROM ${storeJobsFrom} WHERE j.id=? AND ${publicStoreJobScope}`, [uuid.parse(req.params.id)])
  if (!job) throw new HttpError(404,'岗位不存在或已下架')
  res.json({job})
})

const managementRoutes = (suffix = '') => [route + '/mine/:storeId' + suffix, route + '/employers/:qualificationId' + suffix]

interface Employer extends RowDataPacket {
  storeId: string
  name: string
  phone: string
  address: string
  cityCode: string | null
  enabled: number
}

async function ownedEmployer(req: Request, conn?: PoolConnection): Promise<Employer> {
  const byQualification = !!req.params.qualificationId
  const id = uuid.parse(byQualification ? req.params.qualificationId : req.params.storeId)
  // An old employer link identifies the store, even after that qualification expires.
  const source = byQualification
    ? `${applicationFrom} WHERE a.id=? AND org.owner_user_id=site.owner_user_id`
    : 'FROM h5_stores site WHERE site.id=?'
  const [[employer]] = await (conn ?? db).execute<Employer[]>(
    `SELECT site.id AS storeId,site.name,COALESCE(site.address,'') AS address,site.phone,site.city_code AS cityCode,site.enabled
     ${source} AND site.owner_user_id=?${conn ? ' FOR UPDATE OF site' : ''}`, [id, req.user.id])
  if (!employer) throw new HttpError(404, '门店不存在')
  return employer
}

function employerJobs(employer: Employer, owner: string) {
  return { sql: 'j.store_id=? AND s.owner_user_id=?', values: [employer.storeId, owner] }
}

h5JobsRouter.get(managementRoutes('/:id/images/:position'), requireAuth, async (req,res) => {
  const scope = employerJobs(await ownedEmployer(req), req.user.id)
  const [photo] = await rows<{image:Buffer}>(`SELECT ji.image FROM ${imagesFrom}
    WHERE j.id=? AND ji.position=? AND ${scope.sql}`,
  [uuid.parse(req.params.id),postImagePosition.parse(req.params.position),...scope.values])
  if (!photo) throw new HttpError(404,'招聘图片不存在')
  res.type('webp').send(photo.image)
})

export async function getStoreJobImage(jobId: unknown, position: unknown) {
  const [photo] = await rows<{image:Buffer}>('SELECT image FROM h5_store_job_images WHERE job_id=? AND position=?',
    [uuid.parse(jobId),postImagePosition.parse(position)])
  if (!photo) throw new HttpError(404,'招聘图片不存在')
  return photo.image
}

h5JobsRouter.get(managementRoutes(), requireAuth, async (req,res) => {
  const currentPage = z.object({page}).strict().parse(req.query).page
  const store = await ownedEmployer(req)
  const scope = employerJobs(store, req.user.id)
  const items = await rows<StoreJob>(`SELECT ${storeJobFields} FROM ${storeJobsFrom}
    WHERE ${scope.sql} ORDER BY j.created_at DESC,j.id DESC LIMIT ? OFFSET ?`,
  [...scope.values,pageSize+1,(currentPage-1)*pageSize])
  const enabled = Boolean(store.enabled) && (await allowedActions(store.storeId)).includes('job')
  res.json({store:{...store,enabled},items:items.slice(0,pageSize),hasMore:items.length>pageSize})
})

h5JobsRouter.post(managementRoutes(), requireAuth, async (req,res) => {
  const job = jobInput.parse(req.body)
  const images = await Promise.all(job.images.map(readPostImage))
  const id = await transaction(async conn => {
    const employer = await ownedEmployer(req, conn)
    if (job.requestKey) {
      const [[previous]] = await conn.execute<RowDataPacket[]>(
        'SELECT id FROM h5_store_jobs WHERE store_id=? AND request_key=? FOR SHARE', [employer.storeId,job.requestKey])
      if (previous) return previous.id as string
    }
    if (!employer.enabled) throw new HttpError(409,'该门店暂不可用于招聘')
    const { storeId, qualificationId } = await resolvePublication(conn, req.user.id, 'job', {storeId:employer.storeId})
    if (!servicePhone(employer.phone)) throw new HttpError(409,'请先完善门店联系电话')
    if (!employer.address.trim() || !serviceCityInput.safeParse(employer.cityCode).success) {
      throw new HttpError(409,'请先完善门店所在城市和详细地址')
    }
    const id = randomUUID()
    await conn.execute(`INSERT INTO h5_store_jobs
      (id,store_id,qualification_id,original_qualification_id,request_key,title,category,custom_category,employment_type,salary,description,internal_demo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id,storeId,qualificationId,qualificationId,job.requestKey ?? null,job.title,job.category,job.customCategory ?? null,job.employmentType,job.salary,job.description,job.internalDemo])
    for (const [index,image] of images.entries()) {
      await conn.execute('INSERT INTO h5_store_job_images (job_id,position,image) VALUES (?,?,?)',[id,index+1,image])
    }
    const status=await submitReview(conn,{kind:'job',action:'job',sourceId:id,storeId,userId:req.user.id,title:job.title,
      body:job.salary+job.description+(job.customCategory??''),media:images.length>0||job.internalDemo})
    if(status==='approved'&&!job.internalDemo)
      await conn.execute("UPDATE h5_store_jobs SET status='published',published_at=UTC_TIMESTAMP(3) WHERE id=?",[id])
    return id
  })
  res.status(201).json({id,reviewStatus:await reviewStatus('job',id)})
})

h5JobsRouter.put(managementRoutes('/:id/close'), requireAuth, async (req,res) => {
  const id = uuid.parse(req.params.id)
  const scope = employerJobs(await ownedEmployer(req), req.user.id)
  await transaction(async conn=>{
  const [updated] = await conn.execute<ResultSetHeader>(`UPDATE ${storeJobsFrom} SET j.status='closed'
    WHERE j.id=? AND ${scope.sql} AND j.status IN ('pending','published')`,
  [id,...scope.values])
  if (!updated.affectedRows) throw new HttpError(409,'岗位状态已变更，请刷新后重试')
  await withdrawReview(conn,'job',id)
  })
  res.json({ok:true})
})

export async function reviewStoreJob(id: string, status: Exclude<JobStatus,'pending'>) {
  const previous = status === 'closed' ? 'published' : 'pending'
  const [updated] = await db.execute<ResultSetHeader>(`UPDATE ${storeJobsFrom}
    SET j.status=?,j.published_at=IF(?='published',UTC_TIMESTAMP(3),j.published_at)
    WHERE j.id=? AND j.status=? AND (?<>'published' OR (j.internal_demo=FALSE AND ${employerAvailable}))`,
  [status,status,id,previous,status])
  if (!updated.affectedRows) throw new HttpError(409,'岗位或机构状态已变更，请刷新后重试')
}
