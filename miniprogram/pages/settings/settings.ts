import { logoutAccount } from '../../services/campusApi'
import { buildThemeStyle, ensureActiveSession } from '../../services/campusStore'
import { buildDemoSession } from '../../utils/demoData'
import { clearCampusCache, setStoredSession } from '../../utils/storage'

Page({
  data: {
    themeStyle: '',
    userName: '体验用户',
    avatarText: '郑',
    userUid: '',
    userOrg: '郑州大学',
    isDemo: true,
    accountMenuSub: '当前为本地演示模式，点击登录校园账号',
  },

  onShow() {
    const session = ensureActiveSession()
    const name = session.userInfo.name || '郑大同学'
    this.setData({
      themeStyle: buildThemeStyle(),
      userName: name,
      avatarText: name.slice(0, 1),
      userUid: session.userInfo.uid || '未绑定学号',
      userOrg: session.userInfo.organizationName || '郑州大学',
      isDemo: session.mode === 'demo',
      accountMenuSub:
        session.mode === 'demo'
          ? '当前为本地演示模式，点击登录校园账号'
          : '切换账号或重新验证统一身份认证',
    })
  },

  goTheme() {
    wx.navigateTo({ url: '/pages/theme/theme' })
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onClearCache() {
    wx.showModal({
      title: '清理本地缓存',
      content: '确认清除本地缓存的课表、余额并还原演示初始状态？已绑定的宿舍房间列表会保留。',
      success: (res) => {
        if (!res.confirm) return
        clearCampusCache()
        setStoredSession(buildDemoSession())
        wx.showToast({ title: '缓存已清理', icon: 'success' })
        this.onShow()
      },
    })
  },

  async onLogout() {
    const session = ensureActiveSession()
    try {
      if (session.mode === 'live' && session.sessionId) {
        await logoutAccount(session.sessionId)
      }
    } catch {
      // Clear local session regardless of remote reachability
    }
    clearCampusCache()
    setStoredSession(buildDemoSession())
    wx.showToast({ title: '已退出登录', icon: 'success' })
    this.onShow()
  },
})
