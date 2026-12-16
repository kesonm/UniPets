import {publicSettingsRouter} from './admin-home.js'
import { reviewMine } from './admin-reviews.js'
import express, { type ErrorRequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { ZodError } from 'zod'
import { authRouter, requireAuth } from './auth.js'
import { adminRouter } from './admin.js'
import { apiRouter } from './routes.js'
import { h5Router } from './h5.js'
import { companionRouter } from './companion.js'
import { config } from './config.js'
import { db } from './db.js'
import { notifyWechatPay, paymentsRouter } from './payments.js'
import { HttpError } from './errors.js'
const publicImageRoute =
  /^\/api\/h5\/(catalog\/institutions\/(items\/[0-9a-fA-F-]{36}\/images\/[1-3]|subjects\/(store|org)\/[0-9a-fA-F-]{36}\/avatar|qualifications\/[0-9a-fA-F-]{36}\/logo)|(jobs|catalog\/service-posts|activities)\/[0-9a-fA-F-]{36}\/images\/[1-3]|catalog\/[0-9a-fA-F-]{36}\/(cover|images\/(main\/[1-5]|detail\/([1-9]|10))|skus\/[0-9a-fA-F-]{36}\/image)|catalog\/stores\/[0-9a-fA-F-]{36}\/logo|education\/tasks\/[0-9a-fA-F-]{36}\/cover|posts\/[0-9a-fA-F-]{36}\/image|demo-pets\/[0-9a-fA-F-]{36}\/(cover|(motions|room)\/[0-9a-fA-F-]{36}\/image)|stories\/[0-9a-fA-F-]{36}\/(cover|author-avatar|scenes\/[1-8]\/image))$/

function isPublicImageRequest(method: string, fullPath: string) {
  return (method === 'GET' || method === 'HEAD') && publicImageRoute.test(fullPath)
}

export function createApp(privateRoutes = apiRouter) {
  const app = express()
  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', 1)
  app.use((req,res,next) => {
    res.setHeader('X-Content-Type-Options','nosniff')
    if (isPublicImageRequest(req.method, req.path)) {
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800')
    } else {
      res.setHeader('Cache-Control','no-store')
    }
    const origin = req.get('Origin')
    if (origin) {
      if (!config.origins.includes(origin)) return res.status(403).json({ error: '不允许的请求来源' })
      res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary','Origin')
      res.setHeader('Access-Control-Allow-Credentials','true')
      res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, X-PetCloud-Client')
      res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,PUT,DELETE,OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    if (req.method==='POST' && req.path==='/api/wechat-pay/notify') return next()
    if (!['GET','HEAD'].includes(req.method)) {
      const storyVideoUpload =
        req.method === 'POST' && /^\/api\/h5\/stories\/[0-9a-fA-F-]{36}\/video$/.test(req.path)
      if (!storyVideoUpload && !req.is('application/json')) return res.status(415).json({ error: '请求必须使用 JSON' })
      if (storyVideoUpload && !req.is('multipart/form-data') && !req.is('video/mp4') && !req.is('application/octet-stream')) {
        return res.status(415).json({ error: '请使用表单或 MP4 二进制流上传视频' })
      }
      const publicMiniappPost = req.method === 'POST' && req.get('X-PetCloud-Client') === 'miniprogram' && [
        '/api/auth/wechat', '/api/h5/catalog/service-posts/search', '/api/h5/catalog/map-location',
      ].includes(req.path)
      if (!origin && !req.headers.authorization && req.get('X-PetCloud-Client') !== 'desktop' && !publicMiniappPost) return res.status(403).json({ error: '请求来源校验失败' })
    }
    next()
  })
  app.use('/api', rateLimit({
    windowMs: 60_000,
    limit: 240,
    skip: req => isPublicImageRequest(req.method, req.baseUrl + req.path),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: '请求过于频繁，请稍后再试' },
  }))
  // Verify the exact signed bytes, before JSON parsing. No session is accepted as proof of payment.
  app.post('/api/wechat-pay/notify',express.raw({ type:'application/json',limit:'64kb',inflate:false }),notifyWechatPay)
  app.use(express.json({ limit: '12mb' }))
  app.get('/api/health', async (_req,res) => { await db.query('SELECT 1'); res.json({ ok: true, database: 'mysql' }) })
  app.use('/api/auth',authRouter)
  app.use('/api/admin',adminRouter)
  app.use('/api/h5/payments', paymentsRouter)
  app.use('/api/h5/moderation',reviewMine)
  app.use('/api/h5/home-settings',publicSettingsRouter)
  app.use('/api/h5',h5Router)
  app.use('/api/companion',requireAuth,companionRouter)
  app.use('/api',requireAuth,privateRoutes)
  app.use((_req,res) => res.set('Cache-Control', 'no-store').status(404).json({ error: '接口不存在' }))
  const handler: ErrorRequestHandler = (error,_req,res,next) => {
    if (res.headersSent) return next(error)
    res.setHeader('Cache-Control', 'no-store')
    if (error instanceof ZodError) return res.status(400).json({ error: error.issues[0]?.message || '参数不正确' })
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message })
    if (error.type === 'entity.too.large') return res.status(413).json({ error: '上传内容过大，请选择 8MB 以内的图片' })
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 格式不正确' })
    console.error('API error:', error.code || error.message)
    res.status(500).json({ error: '服务暂时不可用，请稍后重试' })
  }
  app.use(handler)
  return app
}
