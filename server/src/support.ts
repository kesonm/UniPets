import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { publicUserId } from './auth.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'

export const userSupportRouter = Router()
export const adminSupportRouter = Router()

const userIdSchema = z.string().uuid()
const messageInput = z.object({
  body: z.string().trim().min(1, '请输入消息').max(1000, '每条消息最多 1000 字'),
  requestKey: z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/),
}).strict()
const cursor = z.coerce.number().int().min(1).max(4294967295)
const historyInput = z.object({ before: cursor.optional(), after: cursor.optional() }).strict()
  .refine(value => !(value.before && value.after), '一次只能指定一个方向')
const messageFields = 'id, sender, body, created_at AS createdAt'
const pageSize = 40

async function history(owner: string, query: unknown) {
  const { before, after } = historyInput.parse(query)
  const boundary = after ? 'AND id > ?' : before ? 'AND id < ?' : ''
  const pivot = after ?? before
  const params = pivot === undefined ? [owner] : [owner, pivot]
  const batch = await rows<RowDataPacket>(
    `SELECT ${messageFields} FROM support_messages WHERE user_id=? ${boundary}
     ORDER BY id ${after ? 'ASC' : 'DESC'} LIMIT ?`, [...params, pageSize + 1])
  const messages = batch.slice(0, pageSize)
  return { messages: after ? messages : messages.reverse(), hasMore: batch.length > pageSize }
}

async function send(owner: string, admin: string | null, input: unknown) {
  const { body, requestKey } = messageInput.parse(input)
  const sender = admin ? 'admin' : 'user'
  return transaction(async conn => {
    // Serialize a conversation's writes so a polling reader cannot skip a later-committing lower id.
    const [[account]] = await conn.execute<RowDataPacket[]>('SELECT id FROM users WHERE id=? FOR UPDATE', [owner])
    if (!account) throw new HttpError(404, '会话不存在')
    const [[prior]] = await conn.execute<RowDataPacket[]>(
      `SELECT ${messageFields}, admin_id AS adminId FROM support_messages WHERE user_id=? AND sender=? AND request_key=?`,
      [owner, sender, requestKey])
    if (prior) {
      const { adminId, ...message } = prior
      if (adminId !== admin || message.body !== body) throw new HttpError(409, '这条消息已用于其他发送请求')
      return { status: 200, message }
    }
    if (admin) {
      const [[started]] = await conn.execute<RowDataPacket[]>('SELECT id FROM support_messages WHERE user_id=? LIMIT 1', [owner])
      if (!started) throw new HttpError(404, '会话不存在')
    }
    const [insert] = await conn.execute<ResultSetHeader>(
      'INSERT INTO support_messages (user_id,sender,admin_id,request_key,body,created_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP(3))',
      [owner, sender, admin, requestKey, body])
    const [[message]] = await conn.execute<RowDataPacket[]>(
      `SELECT ${messageFields} FROM support_messages WHERE id=?`, [insert.insertId])
    return { status: 201, message }
  })
}

userSupportRouter.get('/messages', async (req, res) => res.json(await history(req.user.id, req.query)))
userSupportRouter.post('/messages', async (req, res) => {
  const { status, message } = await send(req.user.id, null, req.body)
  res.status(status).json({ message })
})

adminSupportRouter.get('/conversations', async (req, res) => {
  const { before } = z.object({ before: cursor.optional() }).strict().parse(req.query)
  const batch = await rows<{ userId: string; displayName: string; publicNumber: number; lastId: number; lastSender: string; preview: string; updatedAt: Date }>(
    `SELECT u.id AS userId, u.display_name AS displayName, u.public_number AS publicNumber,
       m.id AS lastId, m.sender AS lastSender, LEFT(m.body,100) AS preview, m.created_at AS updatedAt
     FROM (SELECT user_id, MAX(id) AS last_id FROM support_messages GROUP BY user_id) latest
     JOIN support_messages m ON m.id=latest.last_id JOIN users u ON u.id=latest.user_id
     ${before ? 'WHERE m.id < ?' : ''} ORDER BY m.id DESC LIMIT ?`,
    before ? [before, pageSize + 1] : [pageSize + 1])
  res.json({ conversations: batch.slice(0, pageSize).map(({ publicNumber, ...row }) => ({ ...row, publicId: publicUserId(publicNumber) })), hasMore: batch.length > pageSize })
})
adminSupportRouter.get('/conversations/:userId/messages', async (req, res) => {
  res.json(await history(userIdSchema.parse(req.params.userId), req.query))
})
adminSupportRouter.post('/conversations/:userId/messages', async (req, res) => {
  const { status, message } = await send(userIdSchema.parse(req.params.userId), req.user.id, req.body)
  res.status(status).json({ message })
})
