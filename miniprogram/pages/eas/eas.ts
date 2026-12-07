import { fetchServiceSsoLink } from '../../services/campusApi'
import {
  buildThemeStyle,
  EAS_SUB_SERVICES,
  ensureActiveSession,
} from '../../services/campusStore'
import { EasSubService } from '../../types/campus'

interface EasGroup {
  name: string
  items: EasSubService[]
}

Page({
  data: {
    themeStyle: '',
    groups: [] as EasGroup[],
  },

  onShow() {
    const names: Array<'学籍与培养' | '考试与成绩' | '课表与教室'> = [
      '学籍与培养',
      '考试与成绩',
      '课表与教室',
    ]
    this.setData({
      themeStyle: buildThemeStyle(),
      groups: names.map((name) => ({
        name,
        items: EAS_SUB_SERVICES.filter((item) => item.group === name),
      })),
    })
  },

  async onSubTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const sub = EAS_SUB_SERVICES.find((item) => item.id === id)
    if (!sub) return

    if (sub.actionType === 'page' && sub.pageUrl) {
      wx.switchTab({ url: sub.pageUrl })
      return
    }

    const session = ensureActiveSession()
    if (session.mode === 'demo') {
      wx.showModal({
        title: sub.title,
        content: '需要登录校园统一身份认证后才可获取该教务入口链接，是否前往登录？',
        confirmText: '去登录',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' })
          }
        },
      })
      return
    }

    wx.showLoading({ title: '正在生成登录链接...' })
    try {
      const res = await fetchServiceSsoLink(sub.id)
      wx.hideLoading()
      wx.showModal({
        title: `${sub.title}单点登录链接`,
        content: '请复制链接并在系统浏览器打开以完成单点登录访问。',
        confirmText: '复制链接',
        success: (modalRes) => {
          if (modalRes.confirm) {
            wx.setClipboardData({ data: res.ssoUrl })
          }
        },
      })
    } catch (err) {
      wx.hideLoading()
      const msg = err instanceof Error ? err.message : '获取失败'
      wx.showToast({ title: msg, icon: 'none' })
    }
  },
})
