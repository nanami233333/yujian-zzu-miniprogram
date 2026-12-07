import { fetchSemesters, fetchTimetable } from '../../services/campusApi'
import { buildThemeStyle, ensureActiveSession } from '../../services/campusStore'
import { Semester, TimetableData, TimetableEntry } from '../../types/campus'
import { buildDemoTimetable, DEMO_SEMESTERS } from '../../utils/demoData'
import {
  getCachedSemesters,
  getCachedTimetable,
  setCachedSemesters,
  setCachedTimetable,
} from '../../utils/storage'
import {
  buildWeekDayDates,
  dayShortName,
  formatSemesterTitle,
  formatTimeRange,
  inferCurrentWeek,
} from '../../utils/time'

const PERIODS = [
  { num: 1, start: '08:00' },
  { num: 2, start: '08:55' },
  { num: 3, start: '10:10' },
  { num: 4, start: '11:05' },
  { num: 5, start: '14:30' },
  { num: 6, start: '15:25' },
  { num: 7, start: '16:20' },
  { num: 8, start: '17:15' },
  { num: 9, start: '19:00' },
  { num: 10, start: '19:55' },
]

const PALETTE = [
  { bg: 'rgba(52, 130, 255, 0.16)', border: '#3482FF', text: '#1D5FD1' },
  { bg: 'rgba(46, 184, 92, 0.16)', border: '#2EB85C', text: '#1C8540' },
  { bg: 'rgba(124, 77, 255, 0.16)', border: '#7C4DFF', text: '#562BD6' },
  { bg: 'rgba(255, 87, 34, 0.16)', border: '#FF5722', text: '#C83B0E' },
  { bg: 'rgba(0, 151, 167, 0.16)', border: '#0097A7', text: '#006E7A' },
  { bg: 'rgba(233, 30, 99, 0.15)', border: '#E91E63', text: '#B6114B' },
]

function pickPalette(title: string) {
  let hash = 0
  for (let i = 0; i < title.length; i++) {
    hash += title.charCodeAt(i)
  }
  return PALETTE[Math.abs(hash) % PALETTE.length]
}

interface CourseDetailItem {
  id: string
  title: string
  location: string
  teacher: string
  week: number
  dayLabel: string
  startPeriod: number
  endPeriod: number
  timeRange: string
  isExperiment: boolean
  bgColor: string
  borderColor: string
  textColor: string
}

interface GridBlock {
  id: string
  stackKey: string
  day: number
  startPeriod: number
  endPeriod: number
  leftPct: number
  widthPct: number
  topRpx: number
  heightRpx: number
  isConflict: boolean
  conflictCount: number
  badgeText: string
  extraHint: string
  showExperimentBadge: boolean
  primary: CourseDetailItem
  underlayBg: string
  underlayBorder: string
  courses: CourseDetailItem[]
}

interface NormalizedDayEntry {
  entry: TimetableEntry
  startPeriod: number
  endPeriod: number
}

Page({
  data: {
    themeStyle: '',
    periods: PERIODS,
    semesters: [] as Semester[],
    semesterNames: [] as string[],
    selectedSemesterIdx: 0,
    currentSemesterTitle: '当前学期',
    selectedWeek: 1,
    totalWeeks: 20,
    weekOptions: [] as string[],
    weekDays: [] as Array<{ day: number; label: string; dateStr: string; isToday: boolean }>,
    weekCourses: [] as TimetableEntry[],
    conflictSlotCount: 0,
    gridBlocks: [] as GridBlock[],
    selectedStack: null as GridBlock | null,
  },

  _timetable: null as TimetableData | null,
  _pinnedByStack: {} as Record<string, string>,

  onShow() {
    this.loadTimetableData(false)
  },

  async onPullDownRefresh() {
    try {
      await this.loadTimetableData(true)
    } finally {
      wx.stopPullDownRefresh()
    }
  },

  async loadTimetableData(forceRemote: boolean) {
    const session = ensureActiveSession()
    let semesters = getCachedSemesters()
    let tt = getCachedTimetable()

    if (session.mode === 'demo') {
      semesters = DEMO_SEMESTERS
      const fallbackSem = semesters[this.data.selectedSemesterIdx]
      const targetSemId = fallbackSem ? fallbackSem.id : semesters[0].id
      tt = buildDemoTimetable(targetSemId)
      setCachedSemesters(semesters)
      setCachedTimetable(tt)
    } else if (forceRemote || !tt) {
      try {
        const semRes = await fetchSemesters()
        if (semRes.semesters && semRes.semesters.length) {
          semesters = semRes.semesters
          setCachedSemesters(semesters)
        }
        const selectedSem = semesters[this.data.selectedSemesterIdx]
        const targetId = selectedSem
          ? selectedSem.id
          : semRes.currentSemester
            ? semRes.currentSemester.id
            : undefined
        tt = await fetchTimetable(targetId, true)
        setCachedTimetable(tt)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '课表加载失败'
        wx.showToast({ title: msg, icon: 'none' })
      }
    }

    this._timetable = tt
    const activeSem =
      (tt && tt.semester) || semesters[this.data.selectedSemesterIdx] || semesters[0]
    const totalWeeks =
      activeSem && activeSem.weekIndices && activeSem.weekIndices.length
        ? activeSem.weekIndices.length
        : 20
    const week = this.data.selectedWeek > totalWeeks
      ? inferCurrentWeek(activeSem)
      : forceRemote
        ? inferCurrentWeek(activeSem)
        : this.data.selectedWeek || inferCurrentWeek(activeSem)

    const semNames = semesters.map((s) => formatSemesterTitle(s))
    const activeSemId = activeSem ? activeSem.id : undefined
    const semIdx = Math.max(
      0,
      semesters.findIndex((s) => s.id === activeSemId)
    )

    this.setData({
      themeStyle: buildThemeStyle(),
      semesters,
      semesterNames: semNames.length ? semNames : ['当前学期'],
      selectedSemesterIdx: semIdx,
      currentSemesterTitle: formatSemesterTitle(activeSem),
      totalWeeks,
      weekOptions: Array.from({ length: totalWeeks }, (_, i) => `第 ${i + 1} 周`),
    })
    this.renderWeek(week)
  },

  renderWeek(week: number): GridBlock[] {
    const tt = this._timetable
    const sem = (tt && tt.semester) || this.data.semesters[this.data.selectedSemesterIdx]
    const weekCourses = (tt && tt.entries ? tt.entries : []).filter((e) => e.week === week)
    const dayWidth = 100 / 7

    const byDay: Record<number, NormalizedDayEntry[]> = {}
    for (let i = 0; i < weekCourses.length; i++) {
      const entry = weekCourses[i]
      const clampedStart = Math.max(1, Math.min(10, entry.startPeriod))
      const span = Math.max(1, Math.min(11 - clampedStart, entry.periodSpan))
      const clampedEnd = clampedStart + span - 1
      if (!byDay[entry.day]) {
        byDay[entry.day] = []
      }
      byDay[entry.day].push({
        entry,
        startPeriod: clampedStart,
        endPeriod: clampedEnd,
      })
    }

    const gridBlocks: GridBlock[] = []
    let conflictSlotCount = 0

    for (let day = 1; day <= 7; day++) {
      const list = byDay[day]
      if (!list || list.length === 0) continue

      list.sort((a, b) => {
        if (a.startPeriod !== b.startPeriod) return a.startPeriod - b.startPeriod
        if (a.endPeriod !== b.endPeriod) return b.endPeriod - a.endPeriod
        return a.entry.title.localeCompare(b.entry.title)
      })

      const clusters: Array<{
        minStart: number
        maxEnd: number
        items: NormalizedDayEntry[]
      }> = []

      for (let i = 0; i < list.length; i++) {
        const item = list[i]
        const prevCluster = clusters.length > 0 ? clusters[clusters.length - 1] : null
        if (prevCluster && item.startPeriod <= prevCluster.maxEnd) {
          prevCluster.items.push(item)
          if (item.endPeriod > prevCluster.maxEnd) {
            prevCluster.maxEnd = item.endPeriod
          }
        } else {
          clusters.push({
            minStart: item.startPeriod,
            maxEnd: item.endPeriod,
            items: [item],
          })
        }
      }

      for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
        const cluster = clusters[cIdx]
        const stackKey = `${week}-${day}-${cluster.minStart}-${cluster.maxEnd}`
        const courses: CourseDetailItem[] = cluster.items.map((item) => {
          const palette = pickPalette(item.entry.title)
          return {
            id: item.entry.id,
            title: item.entry.title,
            location: item.entry.location,
            teacher: item.entry.teacher,
            week: item.entry.week,
            dayLabel: dayShortName(item.entry.day),
            startPeriod: item.startPeriod,
            endPeriod: item.endPeriod,
            timeRange: formatTimeRange(item.entry),
            isExperiment: item.entry.isExperiment,
            bgColor: palette.bg,
            borderColor: palette.border,
            textColor: palette.text,
          }
        })

        const pinnedId = this._pinnedByStack[stackKey]
        let primary = courses[0]
        if (pinnedId) {
          const matched = courses.find((c) => c.id === pinnedId)
          if (matched) {
            primary = matched
          }
        }

        const secondary = courses.find((c) => c.id !== primary.id) || null
        const isConflict = courses.length > 1
        if (isConflict) {
          conflictSlotCount += 1
        }

        gridBlocks.push({
          id: stackKey,
          stackKey,
          day,
          startPeriod: cluster.minStart,
          endPeriod: cluster.maxEnd,
          leftPct: Number(((day - 1) * dayWidth + 0.4).toFixed(2)),
          widthPct: Number((dayWidth - 0.8).toFixed(2)),
          topRpx: (cluster.minStart - 1) * 100 + 4,
          heightRpx: (cluster.maxEnd - cluster.minStart + 1) * 100 - 8,
          isConflict,
          conflictCount: courses.length,
          badgeText: isConflict ? `+${courses.length - 1}` : '',
          extraHint: secondary ? `另有 ${secondary.title}` : '',
          showExperimentBadge: !isConflict && primary.isExperiment,
          primary,
          underlayBg: secondary ? secondary.bgColor : primary.bgColor,
          underlayBorder: secondary ? secondary.borderColor : primary.borderColor,
          courses,
        })
      }
    }

    this.setData({
      selectedWeek: week,
      weekDays: buildWeekDayDates(sem, week),
      weekCourses,
      conflictSlotCount,
      gridBlocks,
    })

    return gridBlocks
  },

  onPrevWeek() {
    if (this.data.selectedWeek <= 1) return
    this.renderWeek(this.data.selectedWeek - 1)
  },

  onNextWeek() {
    if (this.data.selectedWeek >= this.data.totalWeeks) return
    this.renderWeek(this.data.selectedWeek + 1)
  },

  onWeekPickerChange(e: WechatMiniprogram.PickerChange) {
    const idx = Number(e.detail.value)
    this.renderWeek(idx + 1)
  },

  onJumpCurrentWeek() {
    const sem =
      (this._timetable && this._timetable.semester) ||
      this.data.semesters[this.data.selectedSemesterIdx]
    this.renderWeek(inferCurrentWeek(sem))
  },

  async onSemesterChange(e: WechatMiniprogram.PickerChange) {
    const idx = Number(e.detail.value)
    this.setData({ selectedSemesterIdx: idx, selectedWeek: 1 })
    await this.loadTimetableData(true)
  },

  onBlockTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const found = this.data.gridBlocks.find((b) => b.id === id) || null
    this.setData({ selectedStack: found })
  },

  onPinStackCourse(e: WechatMiniprogram.TouchEvent) {
    const stack = this.data.selectedStack
    if (!stack) return
    const courseId = String(e.currentTarget.dataset.courseId || '')
    if (!courseId) return
    this._pinnedByStack[stack.stackKey] = courseId
    const gridBlocks = this.renderWeek(this.data.selectedWeek)
    const updated = gridBlocks.find((b) => b.stackKey === stack.stackKey) || null
    this.setData({ selectedStack: updated })
    wx.showToast({ title: '已切换封面显示课程', icon: 'none' })
  },

  onCloseDetail() {
    this.setData({ selectedStack: null })
  },

  noop() {
    // Prevent mask close when tapping modal card
  },
})
