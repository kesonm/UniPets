import assert from 'node:assert/strict'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'

// Exercise the real moderation endpoint, including its optimistic locking and visibility checks.
export async function approveFixture(
  base: string,
  admin: { cookie?: string; token?: string },
  kind: string,
  sourceId: string,
  action?: string,
) {
  const [pending] = await rows('SELECT id,revision,state,action FROM publication_reviews WHERE kind=? AND source_id=?', [kind, sourceId])
  assert.ok(pending, `No review for ${kind} ${sourceId}`)
  assert.equal(pending.state, 'pending')
  if (action !== undefined) assert.equal(pending.action, action)
  const response = await fetch(`${base}/admin/reviews/${pending.id}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: config.origins[0],
      ...(admin.token ? { Authorization: 'Bearer ' + admin.token } : { Cookie: admin.cookie ?? '' }),
    },
    body: JSON.stringify({ state: 'approved', revision: pending.revision }),
  })
  const body = await response.json()
  assert.equal(response.status, 200, body.error)
  assert.equal(body.ok, true)
  const [approved] = await rows('SELECT revision,state FROM publication_reviews WHERE id=?', [pending.id])
  assert.equal(approved.state, 'approved')
  assert.equal(approved.revision, pending.revision + 1)
  return pending.id
}

export async function clearReviewFixtures(userIds: string[]) {
  for (const id of userIds) {
    await db.execute(`DELETE e,p,r FROM publication_reviews r
      LEFT JOIN publication_review_events e ON e.review_id=r.id
      LEFT JOIN publication_reports p ON p.review_id=r.id WHERE r.user_id=?`, [id])
    await db.execute('DELETE FROM admin_audit WHERE user_id=?', [id])
  }
}
