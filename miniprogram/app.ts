import { ensureActiveSession } from './services/campusStore'
import { getThemeSettings } from './utils/storage'

App<IAppOption>({
  globalData: {
    themeMode: 'system',
    seedColor: '#3482FF',
  },
  onLaunch() {
    ensureActiveSession()
    const theme = getThemeSettings()
    this.globalData.themeMode = theme.mode
    this.globalData.seedColor = theme.seedColor
  },
})
