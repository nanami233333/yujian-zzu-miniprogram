import { fetchServiceSsoLink } from '../../services/campusApi'
import {
  buildThemeStyle,
  CAMPUS_SERVICES,
  ensureActiveSession,
} from '../../services/campusStore'
import { CampusServiceItem } from '../../types/campus'

interface ServiceGroup {
  name: string
  items: CampusServiceItem[]
}

Page({
  data: {
    themeStyle: '',
    groups: [] as ServiceGroup[],
  },

  onShow() {
    const categories: Array<'图书馆' | '学生事务' | '本科教务'> = [
      '学生事务',
      '本科教务',
      '图书馆',
    ]
    const groups: ServiceGroup[] = categories.map((cat) => ({
      name: cat,
      items: CAMPUS_SERVICES.filter((s) => s.category === cat),
    }))
    this.setData({
      themeStyle: buildThemeStyle(),
      groups,
    })
  },

  async onServiceTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const svc = CAMPUS_SERVICES.find((item) => item.id === id)
    if (!svc) return

    if (svc.actionType === 'page' && svc.pageUrl) {
      wx.navigateTo({ url: svc.pageUrl })
      return
    }

    const session = ensureActiveSession()
    if (session.mode === 'demo') {
      wx.showModal({
        title: svc.title,
        content: '演示模式下无法生成统一身份认证跳转链接，请先绑定个人校园账号后再试。',
        confirmText: '去登录',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' })
          }
        },
      })
      return
    }

    wx.showLoading({ title: '获取单点登录链接...' })
    try {
      const res = await fetchServiceSsoLink(svc.id)
      wx.hideLoading()
      wx.showModal({
        title: `${svc.title}已就绪`,
        content: '因小程序平台限制外部校园网页直接内嵌，可复制单点登录链接后在手机浏览器打开。',
        confirmText: '复制链接',
        success: (modalRes) => {
          if (modalRes.confirm) {
            wx.setClipboardData({ data: res.ssoUrl })
          }
        },
      })
    } catch (err) {
      wx.hideLoading()
      const msg = err instanceof Error ? err.message : '链接获取失败'
      wx.showToast({ title: msg, icon: 'none' })
    }
  },
})
