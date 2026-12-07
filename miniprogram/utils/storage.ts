import {
  AuthSession,
  DormMeter,
  Semester,
  ThemeSettings,
  TimetableData,
} from '../types/campus'

const KEYS = {
  session: 'yjzzu_auth_session',
  deviceId: 'yjzzu_device_id',
  balance: 'yjzzu_cached_balance',
  semesters: 'yjzzu_cached_semesters',
  timetable: 'yjzzu_cached_timetable',
  meters: 'yjzzu_dorm_meters_v2',
  bindTipDismissed: 'yjzzu_elec_tip_dismissed',
  theme: 'yjzzu_theme_settings',
}

export const API_BASE_URL = 'https://api1.nanamichiaki.top'

export const DEFAULT_THEME: ThemeSettings = {
  mode: 'system',
  isMonetEnabled: true,
  seedColor: '#3482FF',
  isBlurEnabled: true,
}

function safeGet<T>(key: string, fallback: T): T {
  try {
    const val = wx.getStorageSync(key)
    if (val === '' || val === undefined || val === null) {
      return fallback
    }
    return val as T
  } catch {
    return fallback
  }
}

function safeSet(key: string, value: unknown): void {
  try {
    wx.setStorageSync(key, value)
  } catch {
    // Ignore storage quota issues silently
  }
}

export function getOrCreateDeviceId(): string {
  const existing = safeGet<string>(KEYS.deviceId, '')
  if (existing) return existing
  const chars = 'abcdef0123456789'
  let generated = ''
  for (let i = 0; i < 32; i++) {
    generated += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  safeSet(KEYS.deviceId, generated)
  return generated
}

export function getStoredSession(): AuthSession | null {
  return safeGet<AuthSession | null>(KEYS.session, null)
}

export function setStoredSession(session: AuthSession | null): void {
  if (session === null) {
    try {
      wx.removeStorageSync(KEYS.session)
    } catch {
      // Ignore
    }
    return
  }
  safeSet(KEYS.session, session)
}

export function getCachedBalance(): string {
  return safeGet<string>(KEYS.balance, '--')
}

export function setCachedBalance(balance: string): void {
  safeSet(KEYS.balance, balance)
}

export function getCachedSemesters(): Semester[] {
  return safeGet<Semester[]>(KEYS.semesters, [])
}

export function setCachedSemesters(list: Semester[]): void {
  safeSet(KEYS.semesters, list)
}

export function getCachedTimetable(): TimetableData | null {
  return safeGet<TimetableData | null>(KEYS.timetable, null)
}

export function setCachedTimetable(data: TimetableData): void {
  safeSet(KEYS.timetable, data)
}

export function getDormMeters(): DormMeter[] {
  return safeGet<DormMeter[]>(KEYS.meters, [])
}

export function setDormMeters(meters: DormMeter[]): void {
  safeSet(KEYS.meters, meters)
}

export function getElectricityTipDismissed(): boolean {
  return safeGet<boolean>(KEYS.bindTipDismissed, false)
}

export function setElectricityTipDismissed(dismissed: boolean): void {
  safeSet(KEYS.bindTipDismissed, dismissed)
}

export function getThemeSettings(): ThemeSettings {
  const stored = safeGet<Partial<ThemeSettings>>(KEYS.theme, {})
  return {
    mode: stored.mode || DEFAULT_THEME.mode,
    isMonetEnabled:
      typeof stored.isMonetEnabled === 'boolean'
        ? stored.isMonetEnabled
        : DEFAULT_THEME.isMonetEnabled,
    seedColor: stored.seedColor || DEFAULT_THEME.seedColor,
    isBlurEnabled:
      typeof stored.isBlurEnabled === 'boolean'
        ? stored.isBlurEnabled
        : DEFAULT_THEME.isBlurEnabled,
  }
}

export function setThemeSettings(settings: ThemeSettings): void {
  safeSet(KEYS.theme, settings)
}

export function clearCampusCache(): void {
  for (const key of [KEYS.session, KEYS.balance, KEYS.semesters, KEYS.timetable]) {
    try {
      wx.removeStorageSync(key)
    } catch {
      // Ignore
    }
  }
}
