import {
  AuthSession,
  CampusServiceItem,
  DormMeter,
  EasSubService,
  SeedColorPreset,
  ThemeSettings,
} from '../types/campus'
import {
  buildDemoSession,
  getInitialDemoMeters,
} from '../utils/demoData'
import {
  getDormMeters,
  getStoredSession,
  getThemeSettings,
  setDormMeters,
  setStoredSession,
} from '../utils/storage'

export const SEED_COLORS: SeedColorPreset[] = [
  { key: 'blue', name: '湖畔蓝', hex: '#3482FF', softHex: 'rgba(52, 130, 255, 0.14)' },
  { key: 'green', name: '翠微绿', hex: '#2EB85C', softHex: 'rgba(46, 184, 92, 0.14)' },
  { key: 'purple', name: '丁香紫', hex: '#7C4DFF', softHex: 'rgba(124, 77, 255, 0.14)' },
  { key: 'amber', name: '银杏黄', hex: '#E69B00', softHex: 'rgba(230, 155, 0, 0.14)' },
  { key: 'orange', name: '丹霞橙', hex: '#FF5722', softHex: 'rgba(255, 87, 34, 0.14)' },
  { key: 'pink', name: '樱花粉', hex: '#E91E63', softHex: 'rgba(233, 30, 99, 0.14)' },
  { key: 'teal', name: '青瓷青', hex: '#0097A7', softHex: 'rgba(0, 151, 167, 0.14)' },
  { key: 'red', name: '朱砂红', hex: '#E53935', softHex: 'rgba(229, 57, 53, 0.14)' },
]

export const CAMPUS_SERVICES: CampusServiceItem[] = [
  {
    id: 'library-portal',
    title: '图书馆门户',
    subtitle: '馆藏检索与借阅服务',
    category: '图书馆',
    iconText: '馆',
    accentBg: '#3482FF',
    actionType: 'sso',
  },
  {
    id: 'library-space',
    title: '空间预约',
    subtitle: '座位与研修间预约',
    category: '图书馆',
    iconText: '座',
    accentBg: '#0097A7',
    actionType: 'sso',
  },
  {
    id: 'electricity',
    title: '宿舍电费',
    subtitle: '余量查询与电费充值',
    category: '学生事务',
    iconText: '电',
    accentBg: '#2EB85C',
    actionType: 'page',
    pageUrl: '/pages/electricity/electricity',
  },
  {
    id: 'ecard-home',
    title: '一卡通中心',
    subtitle: '校园卡账单与挂失',
    category: '学生事务',
    iconText: '卡',
    accentBg: '#FF5722',
    actionType: 'sso',
  },
  {
    id: 'campus-mail',
    title: '郑大邮箱',
    subtitle: '学生校内电子邮箱',
    category: '学生事务',
    iconText: '邮',
    accentBg: '#7C4DFF',
    actionType: 'sso',
  },
  {
    id: 'leave-system',
    title: '请假系统',
    subtitle: '学工请销假办理',
    category: '学生事务',
    iconText: '假',
    accentBg: '#E69B00',
    actionType: 'sso',
  },
  {
    id: 'president-mailbox',
    title: '校长信箱',
    subtitle: '意见建议与校园反馈',
    category: '学生事务',
    iconText: '信',
    accentBg: '#E91E63',
    actionType: 'sso',
  },
  {
    id: 'eas-portal',
    title: '本科教务',
    subtitle: '课表、成绩与教室查询',
    category: '本科教务',
    iconText: '教',
    accentBg: '#3482FF',
    actionType: 'page',
    pageUrl: '/pages/eas/eas',
  },
]

export const EAS_SUB_SERVICES: EasSubService[] = [
  {
    id: 'eas-student-status',
    title: '学籍信息',
    subtitle: '个人学籍档案与院系信息',
    group: '学籍与培养',
    iconText: '籍',
    actionType: 'sso',
  },
  {
    id: 'eas-training-plan',
    title: '培养方案',
    subtitle: '培养方案及学分修读进度',
    group: '学籍与培养',
    iconText: '案',
    actionType: 'sso',
  },
  {
    id: 'eas-academic-warning',
    title: '学业预警',
    subtitle: '查看学业预警状态与提示',
    group: '学籍与培养',
    iconText: '警',
    actionType: 'sso',
  },
  {
    id: 'eas-exam',
    title: '考试安排',
    subtitle: '考场时间与座位查询',
    group: '考试与成绩',
    iconText: '考',
    actionType: 'sso',
  },
  {
    id: 'eas-grade',
    title: '成绩查询',
    subtitle: '历年成绩单与绩点详情',
    group: '考试与成绩',
    iconText: '绩',
    actionType: 'sso',
  },
  {
    id: 'eas-timetable-tab',
    title: '个人课表',
    subtitle: '在本小程序查看周视图课表',
    group: '课表与教室',
    iconText: '表',
    actionType: 'page',
    pageUrl: '/pages/timetable/timetable',
  },
  {
    id: 'eas-all-courses',
    title: '全校开课',
    subtitle: '全校课程检索与授课信息',
    group: '课表与教室',
    iconText: '课',
    actionType: 'sso',
  },
  {
    id: 'eas-calendar',
    title: '校历',
    subtitle: '教学周次与节假日安排',
    group: '课表与教室',
    iconText: '历',
    actionType: 'sso',
  },
  {
    id: 'eas-free-room',
    title: '空闲教室',
    subtitle: '按教学楼与节次查空教室',
    group: '课表与教室',
    iconText: '空',
    actionType: 'sso',
  },
  {
    id: 'eas-room-schedule',
    title: '教室课表',
    subtitle: '指定教室整周占用课表',
    group: '课表与教室',
    iconText: '室',
    actionType: 'sso',
  },
]

export function ensureActiveSession(): AuthSession {
  const existing = getStoredSession()
  if (existing) return existing
  const demo = buildDemoSession()
  setStoredSession(demo)
  return demo
}

export function ensureDormMeters(): DormMeter[] {
  const existing = getDormMeters()
  if (existing.length > 0) return existing
  const initial = getInitialDemoMeters()
  setDormMeters(initial)
  return initial
}

export function isDarkActive(settings: ThemeSettings): boolean {
  if (settings.mode === 'dark') return true
  if (settings.mode === 'light') return false
  try {
    const info = wx.getSystemInfoSync()
    return info.theme === 'dark'
  } catch {
    return false
  }
}

export function buildThemeStyle(customSettings?: ThemeSettings): string {
  const settings = customSettings || getThemeSettings()
  const dark = isDarkActive(settings)
  const preset =
    SEED_COLORS.find((item) => item.hex.toLowerCase() === settings.seedColor.toLowerCase()) ||
    SEED_COLORS[0]

  const accent = settings.isMonetEnabled ? preset.hex : '#3482FF'
  const accentSoft = settings.isMonetEnabled ? preset.softHex : 'rgba(52, 130, 255, 0.14)'

  const vars = dark
    ? {
        '--accent': accent,
        '--accent-soft': accentSoft,
        '--bg': '#0F131A',
        '--surface': '#181E28',
        '--surface-2': '#212937',
        '--border': 'rgba(255, 255, 255, 0.08)',
        '--text': '#F3F6FA',
        '--text-sub': '#98A4B8',
        '--text-muted': '#6E7B91',
        '--shadow': '0 10rpx 30rpx rgba(0, 0, 0, 0.35)',
        '--glass': settings.isBlurEnabled ? 'rgba(24, 30, 40, 0.82)' : '#181E28',
      }
    : {
        '--accent': accent,
        '--accent-soft': accentSoft,
        '--bg': '#F4F6FA',
        '--surface': '#FFFFFF',
        '--surface-2': '#EEF2F8',
        '--border': 'rgba(20, 35, 60, 0.08)',
        '--text': '#141B29',
        '--text-sub': '#5C687D',
        '--text-muted': '#8E99AD',
        '--shadow': '0 10rpx 28rpx rgba(22, 41, 74, 0.06)',
        '--glass': settings.isBlurEnabled ? 'rgba(255, 255, 255, 0.86)' : '#FFFFFF',
      }

  return Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';')
}
