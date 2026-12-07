import { buildThemeStyle, SEED_COLORS } from '../../services/campusStore'
import { ThemeMode, ThemeSettings } from '../../types/campus'
import { getThemeSettings, setThemeSettings } from '../../utils/storage'

const MODE_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色模式' },
  { value: 'dark', label: '深色模式' },
]

Page({
  data: {
    themeStyle: '',
    settings: getThemeSettings(),
    modeOptions: MODE_OPTIONS,
    seedColors: SEED_COLORS,
  },

  onShow() {
    const settings = getThemeSettings()
    this.setData({
      settings,
      themeStyle: buildThemeStyle(settings),
    })
  },

  applySettings(next: ThemeSettings) {
    setThemeSettings(next)
    const app = getApp<IAppOption>()
    if (app && app.globalData) {
      app.globalData.themeMode = next.mode
      app.globalData.seedColor = next.seedColor
    }
    this.setData({
      settings: next,
      themeStyle: buildThemeStyle(next),
    })
  },

  onSelectMode(e: WechatMiniprogram.TouchEvent) {
    const mode = String(e.currentTarget.dataset.mode) as ThemeMode
    this.applySettings({ ...this.data.settings, mode })
  },

  onMonetToggle(e: WechatMiniprogram.SwitchChange) {
    this.applySettings({ ...this.data.settings, isMonetEnabled: Boolean(e.detail.value) })
  },

  onSelectSeedColor(e: WechatMiniprogram.TouchEvent) {
    const seedColor = String(e.currentTarget.dataset.hex || '#3482FF')
    this.applySettings({
      ...this.data.settings,
      isMonetEnabled: true,
      seedColor,
    })
  },

  onBlurToggle(e: WechatMiniprogram.SwitchChange) {
    this.applySettings({ ...this.data.settings, isBlurEnabled: Boolean(e.detail.value) })
  },
})
