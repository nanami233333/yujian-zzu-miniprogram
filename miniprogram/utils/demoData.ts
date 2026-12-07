import {
  AuthSession,
  DormMeter,
  HomeSummaryPayload,
  LocationNode,
  Semester,
  TimetableData,
  TimetableEntry,
} from '../types/campus'
import { formatTodayIso } from './time'

export const DEMO_SEMESTERS: Semester[] = [
  {
    id: 20261,
    code: '2026-2027-1',
    nameZh: '2026-2027-1',
    schoolYear: '2026-2027',
    season: 'autumn',
    number: '1',
    startDate: '2026-09-07',
    endDate: '2027-01-17',
    weekStartOnSunday: false,
    weekIndices: Array.from({ length: 20 }, (_, i) => i + 1),
    isCurrent: true,
  },
  {
    id: 20252,
    code: '2025-2026-2',
    nameZh: '2025-2026-2',
    schoolYear: '2025-2026',
    season: 'spring',
    number: '2',
    startDate: '2026-02-23',
    endDate: '2026-07-05',
    weekStartOnSunday: false,
    weekIndices: Array.from({ length: 19 }, (_, i) => i + 1),
    isCurrent: false,
  },
]

function buildDemoEntriesForWeek(week: number): TimetableEntry[] {
  const templates: Array<Omit<TimetableEntry, 'id' | 'week' | 'date'>> = [
    {
      day: 1,
      startPeriod: 1,
      periodSpan: 2,
      startHour: 8,
      startMinute: 0,
      endHour: 9,
      endMinute: 40,
      title: '计算机网络与分布式系统',
      teacher: '陈明远',
      location: '北核心教学楼 2-304',
      isExperiment: false,
    },
    {
      day: 1,
      startPeriod: 5,
      periodSpan: 2,
      startHour: 14,
      startMinute: 30,
      endHour: 16,
      endMinute: 10,
      title: '操作系统实验',
      teacher: '赵晓燕',
      location: '实验楼 C-402',
      isExperiment: true,
    },
    {
      day: 2,
      startPeriod: 3,
      periodSpan: 2,
      startHour: 10,
      startMinute: 10,
      endHour: 11,
      endMinute: 50,
      title: '编译原理与实践',
      teacher: '王振宇',
      location: '中核心教学楼 1-208',
      isExperiment: false,
    },
    {
      day: 3,
      startPeriod: 1,
      periodSpan: 2,
      startHour: 8,
      startMinute: 0,
      endHour: 9,
      endMinute: 40,
      title: '数据库系统概论',
      teacher: '林志强',
      location: '南核心教学楼 3-105',
      isExperiment: false,
    },
    {
      day: 3,
      startPeriod: 7,
      periodSpan: 2,
      startHour: 16,
      startMinute: 20,
      endHour: 18,
      endMinute: 0,
      title: '人工智能导论',
      teacher: '周思源',
      location: '东核心教学楼 2-112',
      isExperiment: false,
    },
    {
      day: 4,
      startPeriod: 3,
      periodSpan: 2,
      startHour: 10,
      startMinute: 10,
      endHour: 11,
      endMinute: 50,
      title: '软件工程方法学',
      teacher: '吴雅婷',
      location: '中核心教学楼 4-301',
      isExperiment: false,
    },
    {
      day: 5,
      startPeriod: 5,
      periodSpan: 2,
      startHour: 14,
      startMinute: 30,
      endHour: 16,
      endMinute: 10,
      title: '大学生创新创业实践',
      teacher: '韩旭东',
      location: '综合实验中心 B-205',
      isExperiment: false,
    },
    {
      day: 6,
      startPeriod: 9,
      periodSpan: 2,
      startHour: 19,
      startMinute: 0,
      endHour: 20,
      endMinute: 40,
      title: '中原文化与历史鉴赏',
      teacher: '刘文博',
      location: '公共教学区 1-101',
      isExperiment: false,
    },
  ]

  const today = formatTodayIso()
  const jsDay = new Date().getDay()
  const todayWeekday = jsDay === 0 ? 7 : jsDay

  return templates.map((item, idx) => ({
    ...item,
    id: `demo-${week}-${idx}`,
    week,
    date: item.day === todayWeekday ? today : `2026-09-${10 + item.day}`,
  }))
}

export function buildDemoTimetable(semesterId?: number): TimetableData {
  const semester = DEMO_SEMESTERS.find((s) => s.id === semesterId) || DEMO_SEMESTERS[0]
  const entries: TimetableEntry[] = []
  for (let w = 1; w <= 20; w++) {
    entries.push(...buildDemoEntriesForWeek(w))
  }
  return { semester, entries }
}

export function buildDemoSession(): AuthSession {
  return {
    mode: 'demo',
    sessionId: 'demo-session',
    deviceId: 'demo-device',
    userInfo: {
      uid: '202300010001',
      name: '体验用户',
      identityTypeName: '本科生',
      organizationName: '计算机与人工智能学院',
    },
    tokens: null,
  }
}

export function buildDemoHomeSummary(): HomeSummaryPayload {
  return {
    userInfo: buildDemoSession().userInfo,
    balance: '86.40',
    currentSemester: DEMO_SEMESTERS[0],
    semesters: DEMO_SEMESTERS,
    timetable: buildDemoTimetable(DEMO_SEMESTERS[0].id),
    errors: {},
  }
}

export function buildDemoLocations(parent: string): LocationNode[] {
  if (!parent) {
    return [
      { id: 'c1', name: '主校区', hasChildren: true },
      { id: 'c2', name: '南校区', hasChildren: true },
      { id: 'c3', name: '北校区', hasChildren: true },
    ]
  }
  if (!parent.includes('-')) {
    return [
      { id: 'b1', name: '柳园12号楼', hasChildren: true },
      { id: 'b2', name: '松园8号楼', hasChildren: true },
      { id: 'b3', name: '荷园5号楼', hasChildren: true },
    ]
  }
  if (!parent.includes('--')) {
    return [
      { id: 'f3', name: '3层', hasChildren: true },
      { id: 'f4', name: '4层', hasChildren: true },
      { id: 'f5', name: '5层', hasChildren: true },
    ]
  }
  return [
    { id: 'r406', name: '406室', hasChildren: false },
    { id: 'r407', name: '407室', hasChildren: false },
    { id: 'r408', name: '408室', hasChildren: false },
  ]
}

export function getInitialDemoMeters(): DormMeter[] {
  return [
    {
      id: 'demo-meter-1',
      label: '柳园12号楼 · 408室',
      roomCode: 'c1-b1--f4-r408',
      pathNames: ['主校区', '柳园12号楼', '4层', '408室'],
      remainingKwh: 48.2,
      updatedAt: '示例数据',
      isPinned: true,
    },
  ]
}
