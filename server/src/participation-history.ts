import { communityVisible } from './community-review.js'
import { z } from 'zod'
import { catalogProvider, catalogStore, catalogVenue, catalogVisible } from './catalog.js'
import { rows } from './db.js'
import { activityFrom } from './h5-activities.js'
import { taskFrom } from './h5-education.js'
import { activityAuthorized, taskAuthorized } from './institution-access.js'
import { publicName } from './qualification-profile.js'
import { travelHistorySelect } from './travel-bookings.js'

const engagementFields = `r.id, r.item_id AS itemId, r.pet_id AS petId,
  i.module,i.category,i.kind,i.title,${catalogProvider} AS provider,${catalogVenue} AS venue,i.starts_at AS startsAt,
  p.name AS petName, r.status, r.note, r.checked_in_at AS checkedInAt, r.created_at AS createdAt`
const engagementFrom = `FROM h5_engagements r JOIN h5_catalog_items i ON i.id=r.item_id
  ${catalogStore} LEFT JOIN pets p ON p.id=r.pet_id`
export const engagementSelect = `SELECT ${engagementFields} ${engagementFrom}`

const querySchema = z.object({
  panel: z.enum(['all', 'learning', 'appointments', 'charity']),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
const pageSize = 20
const filters = {
  all: '',
  learning: "AND i.module='education'",
  appointments: "AND i.kind='appointment'",
  charity: "AND i.module='charity'",
}

// Page each section separately so a busy section cannot push other types out of the first view.
export async function participationHistory(owner: string, query: unknown) {
  const { panel, page } = querySchema.parse(query)
  const all = panel === 'all'
  const offset = (page - 1) * pageSize
  function section(enabled: boolean, sql: string, params: string[] = [owner]) {
    return enabled ? rows(`${sql} LIMIT ? OFFSET ?`, [...params, pageSize + 1, offset]) : []
  }
  const [engagements, courses, bookings, meetups, activities] = await Promise.all([
    section(true, `SELECT ${engagementFields},IF(${catalogVisible},1,0) AS available ${engagementFrom}
      WHERE r.user_id=? ${filters[panel]} ORDER BY r.created_at DESC,r.id`),
    section(all || panel === 'learning', `
      SELECT e.id,e.task_id AS taskId,e.pet_id AS petId,p.name AS petName,t.title,${publicName} AS provider,
        IF(t.published=1 AND ${taskAuthorized},1,0) AS available,
        JSON_LENGTH(t.steps) AS total,
        (SELECT COUNT(*) FROM h5_education_task_checkins c WHERE c.task_id=e.task_id
          AND c.user_id=e.user_id AND c.subject_key=e.subject_key AND c.step_index<JSON_LENGTH(t.steps)) AS completed
      ${taskFrom} JOIN h5_education_enrollments e ON e.task_id=t.id
      LEFT JOIN pets p ON p.id=e.pet_id AND p.user_id=e.user_id
      WHERE e.user_id=? ORDER BY e.enrolled_at DESC,e.id`),
    section(all || panel === 'appointments', `${travelHistorySelect} ORDER BY b.created_at DESC,b.id`),
    section(all, `
      SELECT m.id,m.title,m.venue,m.starts_at AS startsAt,m.owner_id=? AS isOwner
      FROM h5_pet_meetups m
      WHERE ${communityVisible('meetup','m.id')} AND (m.owner_id=? OR EXISTS (SELECT 1 FROM h5_pet_meetup_members j WHERE j.meetup_id=m.id AND j.user_id=?))
      ORDER BY m.starts_at<UTC_TIMESTAMP(3),IF(m.starts_at>=UTC_TIMESTAMP(3),m.starts_at,NULL),m.starts_at DESC,m.id`,
      [owner, owner, owner]),
    section(all, `
      SELECT act.id,act.title,act.venue,act.starts_at AS startsAt,act.ends_at AS endsAt,${publicName} AS provider,
        s.pet_name AS petName,s.checkin_code AS checkinCode,s.paid_cents AS paidCents,
        IF(act.published=1 AND ${activityAuthorized},1,0) AS available
      ${activityFrom} JOIN h5_offline_activity_signups s ON s.activity_id=act.id
      WHERE s.user_id=? AND s.status='confirmed'
      ORDER BY act.ends_at<UTC_TIMESTAMP(3),s.created_at DESC,s.id`),
  ])
  return {
    engagements: engagements.slice(0, pageSize),
    courses: courses.slice(0, pageSize),
    bookings: bookings.slice(0, pageSize),
    meetups: meetups.slice(0, pageSize),
    activities: activities.slice(0, pageSize),
    hasMore: [engagements, courses, bookings, meetups, activities].some(items => items.length > pageSize),
  }
}
