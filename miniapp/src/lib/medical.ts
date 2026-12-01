import { areaLabel, type Listing } from '../../../src/h5/business'
import { money } from './cart'

export const medicalCategories = [
  { id: '', label: '全部' },
  { id: 'hospital', label: '诊疗门诊' },
  { id: 'consultation', label: '接诊安排' },
  { id: 'senior', label: '老年照护' },
] as const

const clockRange = /\b(?:[01]?\d|2[0-3]):[0-5]\d\s*[-–—~～至到]\s*(?:(?:[01]?\d|2[0-3]):[0-5]\d|24:00)\b/g
const day = /(?:每月(?:第[一二三四五1-5]个?|首个?|最后一个)\s*)?(?:每?(?:周|星期)[一二三四五六日天](?:\s*[至到、/／-]\s*(?:周|星期)?[一二三四五六日天])*)|(?:法定)?节假日(?:每日)?|工作日|周末|每日|每天|(?:\d{4}年)?\d{1,2}月\d{1,2}日/
const partOfDay = /凌晨|清晨|早间|早上|上午|中午|午间|下午|傍晚|晚上|晚间|全天/

function publishedSession(item: Listing) {
  if (item.startsAt) {
    const instant = Date.parse(item.startsAt)
    if (Number.isFinite(instant)) {
      const beijing = new Date(instant + 8 * 3_600_000)
      return beijing.toISOString().slice(0, 16).replace('T', ' ')
    }
  }
  // Older announcements carry their actual timetable in the headline or body.
  // Keep the weekday and hours from the same statement, including monthly exceptions.
  let dayOnly = ''
  let window = ''
  let windowDay = ''
  for (const source of [item.title, item.description]) {
    for (const clause of source.replace(/：/g, ':').split(/[。，,；;！!？?\n]/)) {
      if (/停诊|休诊|不接诊|暂停|截至|截止|报名时间|咨询时间|探视时间/.test(clause)) continue
      const hours = clause.match(clockRange) || []
      if (hours.length > 1) return '查看完整排班'
      const when = clause.match(day)?.[0] || ''
      if (source !== item.title && !when && !/开诊|坐诊|接诊|门诊|开放/.test(clause)) continue
      if (hours[0]) {
        const range = hours[0].replace(/\s*[-–—~～至到]\s*/, '–')
        if (window && (range !== window || (when && windowDay && when !== windowDay))) return '查看完整排班'
        window = range
        windowDay ||= when
      }
      const period = clause.match(partOfDay)?.[0]
      if (!dayOnly && when && period) dayOnly = when + period
    }
  }
  return window ? [windowDay, window].filter(Boolean).join(' ') : dayOnly || '时段请咨询'
}

export function medicalInfo(item: Listing) {
  const session = item.institutionContent === 'sessions' || item.category === 'consultation'
  const senior = item.institutionContent === 'senior' || item.category === 'senior'
  const label = session ? '接诊安排' : senior ? '老年照护' : item.institutionContent === 'specialty'
    ? '专科门诊' : item.category === 'medicine' ? '医药与护理' : '诊疗门诊'
  return {
    label, session, priced: item.priceCents != null,
    icon: session ? 'account-appointments' : 'entry-medical',
    region: item.district?.name || areaLabel(item.area),
    fee: item.priceCents != null ? money(item.priceCents).replace(/\.00$/, '') : '费用请咨询',
    timetable: session ? publishedSession(item) : '',
  }
}
