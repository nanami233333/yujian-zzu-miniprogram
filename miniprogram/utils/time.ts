import { Semester, TimetableEntry } from '../types/campus'

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']

export function pad2(num: number): string {
  return num < 10 ? `0${num}` : `${num}`
}

export function formatTimeRange(entry: TimetableEntry): string {
  const start = `${pad2(entry.startHour)}:${pad2(entry.startMinute)}`
  const end = `${pad2(entry.endHour)}:${pad2(entry.endMinute)}`
  return `${start} - ${end}`
}

export function computeGreeting(hour: number): string {
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function formatTodayLabel(now: Date = new Date()): string {
  const m = now.getMonth() + 1
  const d = now.getDate()
  const jsDay = now.getDay()
  const weekday = jsDay === 0 ? 7 : jsDay
  return `${m}月${d}日 · 周${WEEKDAY_LABELS[weekday - 1]}`
}

export function getTodayWeekday(now: Date = new Date()): number {
  const jsDay = now.getDay()
  return jsDay === 0 ? 7 : jsDay
}

export function formatTodayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function dayShortName(day: number): string {
  return `周${WEEKDAY_LABELS[Math.max(0, Math.min(6, day - 1))]}`
}

export function parseDateYmd(ymd: string): Date | null {
  if (!ymd || ymd.length < 10) return null
  const parts = ymd.slice(0, 10).split('-')
  if (parts.length !== 3) return null
  const y = Number(parts[0])
  const m = Number(parts[1])
  const d = Number(parts[2])
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

export function inferCurrentWeek(semester: Semester | null | undefined, now: Date = new Date()): number {
  if (!semester || !semester.startDate) return 1
  const start = parseDateYmd(semester.startDate)
  if (!start) return 1
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startMidnight = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime()
  const diffDays = Math.floor((todayMidnight - startMidnight) / 86400000)
  if (diffDays < 0) return semester.weekIndices[0] || 1
  const week = Math.floor(diffDays / 7) + 1
  const maxWeek = semester.weekIndices.length > 0 ? semester.weekIndices[semester.weekIndices.length - 1] : 20
  return Math.max(1, Math.min(maxWeek, week))
}

export function buildWeekDayDates(semester: Semester | null | undefined, week: number): Array<{ day: number; label: string; dateStr: string; isToday: boolean }> {
  const todayStr = formatTodayIso().slice(5)
  const start = semester ? parseDateYmd(semester.startDate) : null
  const result: Array<{ day: number; label: string; dateStr: string; isToday: boolean }> = []
  for (let d = 1; d <= 7; d++) {
    let dateStr = ''
    if (start) {
      const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (week - 1) * 7 + (d - 1))
      dateStr = `${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`
    }
    result.push({
      day: d,
      label: dayShortName(d),
      dateStr,
      isToday: dateStr !== '' && dateStr === todayStr,
    })
  }
  return result
}

export function formatSemesterTitle(semester: Semester | null | undefined): string {
  if (!semester || !semester.nameZh) return '当前学期'
  return semester.schoolYear ? `${semester.schoolYear} 学年第 ${semester.number || '1'} 学期` : semester.nameZh
}

export function formatNowClock(): string {
  const now = new Date()
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
}
