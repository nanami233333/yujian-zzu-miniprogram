export type ThemeMode = 'system' | 'light' | 'dark'

export type DataSourceMode = 'demo' | 'live'

export interface SeedColorPreset {
  key: string
  name: string
  hex: string
  softHex: string
}

export interface ThemeSettings {
  mode: ThemeMode
  isMonetEnabled: boolean
  seedColor: string
  isBlurEnabled: boolean
}

export interface UserProfile {
  uid: string
  name: string
  identityTypeName: string
  organizationName: string
}

export interface CasTokens {
  userToken: string
  refreshToken: string
}

export interface Semester {
  id: number
  code: string
  nameZh: string
  schoolYear: string
  season: string
  number: string
  startDate: string
  endDate: string
  weekStartOnSunday: boolean
  weekIndices: number[]
  isCurrent: boolean
}

export interface TimetableEntry {
  id: string
  week: number
  day: number
  date: string
  startPeriod: number
  periodSpan: number
  startHour: number
  startMinute: number
  endHour: number
  endMinute: number
  title: string
  teacher: string
  location: string
  isExperiment: boolean
}

export interface TimetableData {
  semester: Semester
  entries: TimetableEntry[]
}

export interface LocationNode {
  id: string
  name: string
  code?: string
  hasChildren?: boolean
}

export type ElectricityMeterType = 'lighting' | 'ac'

export interface DormMeter {
  id: string
  meterType: ElectricityMeterType
  label: string
  roomCode: string
  pathNames: string[]
  remainingKwh: number | null
  updatedAt: string
  isPinned: boolean
}

export interface CampusServiceItem {
  id: string
  title: string
  subtitle: string
  category: '图书馆' | '学生事务' | '本科教务'
  iconText: string
  accentBg: string
  actionType: 'page' | 'sso'
  pageUrl?: string
}

export interface EasSubService {
  id: string
  title: string
  subtitle: string
  group: '学籍与培养' | '考试与成绩' | '课表与教室'
  iconText: string
  actionType: 'page' | 'sso'
  pageUrl?: string
}

export interface HomeSummaryPayload {
  userInfo: UserProfile
  balance: string
  currentSemester: Semester
  semesters: Semester[]
  timetable: TimetableData
  errors?: Record<string, string>
}

export interface AuthSession {
  mode: DataSourceMode
  sessionId: string
  deviceId: string
  userInfo: UserProfile
  tokens: CasTokens | null
}

export interface RechargeResult {
  ok: boolean
  classification?: 'rejected' | 'unconfirmed'
  message?: string
}
