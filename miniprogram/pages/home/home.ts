import { fetchHomeSummary, fetchRemainingEnergy } from '../../services/campusApi'
import {
  buildThemeStyle,
  ensureActiveSession,
  ensureDormMeters,
} from '../../services/campusStore'
import { DormMeter, TimetableData, TimetableEntry } from '../../types/campus'
import { buildDemoHomeSummary } from '../../utils/demoData'
import {
  getCachedBalance,
  getCachedTimetable,
  getElectricityTipDismissed,
  setCachedBalance,
  setCachedSemesters,
  setCachedTimetable,
  setDormMeters,
  setElectricityTipDismissed,
} from '../../utils/storage'
import {
  computeGreeting,
  formatNowClock,
  formatTimeRange,
  formatTodayLabel,
  getTodayWeekday,
  inferCurrentWeek,
} from '../../utils/time'

interface TodayCourseView {
  id: string
  title: string
  teacher: string
  location: string
  timeRange: string
  periodLabel: string
  isExperiment: boolean
}

Page({
  data: {
    themeStyle: '',
    greeting: '你好',
    displayName: '同学',
    orgLine: '郑州大学',
    todayLabel: '',
    weekBadge: '第 1 周',
    isDemo: true,
    loading: false,
    balanceText: '--',
    lightingBound: false,
    lightingEnergyText: '--',
    lightingRoomLabel: '需要绑定房间',
    acBound: false,
    acEnergyText: '--',
    acRoomLabel: '需要绑定房间',
    showElecBindTip: false,
    todayCourses: [] as TodayCourseView[],
  },

  onShow() {
    this.syncLocalView()
  },

  async onPullDownRefresh() {
    try {
      await this.onRefreshHome()
    } finally {
      wx.stopPullDownRefresh()
    }
  },

  syncLocalView() {
    const session = ensureActiveSession()
    const isDemo = session.mode === 'demo'
    const now = new Date()
    const meters = ensureDormMeters()
    const lighting = meters.find((m) => m.meterType === 'lighting') || null
    const ac = meters.find((m) => m.meterType === 'ac') || null

    let timetable: TimetableData | null = getCachedTimetable()
    let balance = getCachedBalance()
    if (isDemo || !timetable) {
      const demo = buildDemoHomeSummary()
      if (isDemo) {
        timetable = demo.timetable
        balance = demo.balance
        setCachedBalance(balance)
        setCachedSemesters(demo.semesters)
        setCachedTimetable(demo.timetable)
      }
    }

    const currentWeek = timetable ? inferCurrentWeek(timetable.semester, now) : 1
    const todayWeekday = getTodayWeekday(now)
    const todayEntries = (timetable && timetable.entries ? timetable.entries : [])
      .filter((e) => e.week === currentWeek && e.day === todayWeekday)
      .sort((a, b) => a.startPeriod - b.startPeriod)
      .map(
        (e: TimetableEntry): TodayCourseView => ({
          id: e.id,
          title: e.title,
          teacher: e.teacher,
          location: e.location,
          timeRange: formatTimeRange(e),
          periodLabel: `第 ${e.startPeriod}-${e.startPeriod + e.periodSpan - 1} 节`,
          isExperiment: e.isExperiment,
        })
      )

    const tipDismissed = getElectricityTipDismissed()
    const anyUnbound = !lighting || !ac

    this.setData({
      themeStyle: buildThemeStyle(),
      greeting: computeGreeting(now.getHours()),
      displayName: session.userInfo.name || '郑大同学',
      orgLine: session.userInfo.organizationName || '郑州大学',
      todayLabel: formatTodayLabel(now),
      weekBadge: `第 ${currentWeek} 周`,
      isDemo,
      balanceText: balance,
      lightingBound: Boolean(lighting),
      lightingEnergyText:
        lighting && lighting.remainingKwh !== null ? lighting.remainingKwh.toFixed(1) : '--',
      lightingRoomLabel: lighting ? lighting.label : '需要绑定房间',
      acBound: Boolean(ac),
      acEnergyText:
        ac && ac.remainingKwh !== null ? ac.remainingKwh.toFixed(1) : '--',
      acRoomLabel: ac ? ac.label : '需要绑定房间',
      showElecBindTip: anyUnbound && !tipDismissed,
      todayCourses: todayEntries,
    })

    if (!isDemo) {
      void this.onRefreshHome(true)
    }
  },

  async onRefreshHome(silent: boolean = false) {
    const session = ensureActiveSession()
    if (session.mode === 'demo') {
      this.syncLocalView()
      if (!silent) {
        wx.showToast({ title: '已刷新示例数据', icon: 'none' })
      }
      return
    }
    this.setData({ loading: true })
    try {
      const summary = await fetchHomeSummary()
      if (summary.balance) setCachedBalance(String(summary.balance))
      if (summary.semesters && summary.semesters.length) setCachedSemesters(summary.semesters)
      if (summary.timetable) setCachedTimetable(summary.timetable)

      const meters = ensureDormMeters()
      if (meters.length > 0) {
        const updatedMeters: DormMeter[] = []
        for (let i = 0; i < meters.length; i++) {
          const m = meters[i]
          try {
            const energyRes = await fetchRemainingEnergy(m.roomCode)
            updatedMeters.push({
              ...m,
              remainingKwh: Number(energyRes.energy),
              updatedAt: formatNowClock(),
            })
          } catch {
            updatedMeters.push(m)
          }
        }
        setDormMeters(updatedMeters)
      }

      this.syncLocalView()
      if (!silent) {
        wx.showToast({ title: '数据已更新', icon: 'success' })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '同步失败'
      if (!silent) {
        wx.showToast({ title: message, icon: 'none' })
      }
    } finally {
      this.setData({ loading: false })
    }
  },

  onDismissElecTip() {
    setElectricityTipDismissed(true)
    this.setData({ showElecBindTip: false })
  },

  onModeTap() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  goTimetable() {
    wx.switchTab({ url: '/pages/timetable/timetable' })
  },

  goServices() {
    wx.switchTab({ url: '/pages/services/services' })
  },

  goSettings() {
    wx.switchTab({ url: '/pages/settings/settings' })
  },

  goElectricity() {
    wx.navigateTo({ url: '/pages/electricity/electricity' })
  },

  goElectricityLighting() {
    wx.navigateTo({ url: '/pages/electricity/electricity?type=lighting' })
  },

  goElectricityAc() {
    wx.navigateTo({ url: '/pages/electricity/electricity?type=ac' })
  },

  goEas() {
    wx.navigateTo({ url: '/pages/eas/eas' })
  },

  onCourseTap(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.index)
    const course = this.data.todayCourses[idx]
    if (!course) return
    wx.showModal({
      title: course.title,
      content: `时间：${course.timeRange}（${course.periodLabel}）\n地点：${course.location}\n教师：${course.teacher}`,
      showCancel: false,
      confirmText: '知道了',
    })
  },
})
