import {
  loginAccount,
  sendMfaSms,
  verifyMfaSms,
} from '../../services/campusApi'
import { buildThemeStyle } from '../../services/campusStore'
import { buildDemoSession } from '../../utils/demoData'
import { getOrCreateDeviceId, setStoredSession } from '../../utils/storage'

Page({
  data: {
    themeStyle: '',
    username: '',
    password: '',
    submitting: false,
    mfaRequired: false,
    pendingSessionId: '',
    pendingDeviceId: '',
    maskedPhone: '',
    smsCode: '',
    trustDevice: true,
    countdown: 0,
  },

  _timer: 0 as number,

  onShow() {
    this.setData({
      themeStyle: buildThemeStyle(),
    })
  },

  onUnload() {
    if (this._timer) {
      clearInterval(this._timer)
    }
  },

  onUserInput(e: WechatMiniprogram.Input) {
    this.setData({ username: e.detail.value.trim() })
  },

  onPasswordInput(e: WechatMiniprogram.Input) {
    this.setData({ password: e.detail.value })
  },

  onSmsInput(e: WechatMiniprogram.Input) {
    this.setData({ smsCode: e.detail.value.trim() })
  },

  toggleTrust() {
    this.setData({ trustDevice: !this.data.trustDevice })
  },

  async onLoginSubmit() {
    if (!this.data.username || !this.data.password) {
      wx.showToast({ title: '请填写学号与密码', icon: 'none' })
      return
    }
    this.setData({ submitting: true })
    try {
      const res = await loginAccount(
        this.data.username,
        this.data.password,
        getOrCreateDeviceId()
      )
      if (res.status === 'mfa_required') {
        this.setData({
          mfaRequired: true,
          pendingSessionId: res.sessionId,
          pendingDeviceId: res.deviceId,
          maskedPhone:
            res.mfa && res.mfa.prepare && res.mfa.prepare.securePhone
              ? res.mfa.prepare.securePhone
              : '',
        })
        wx.showToast({ title: '需要短信二次验证', icon: 'none' })
        return
      }
      setStoredSession({
        mode: 'live',
        sessionId: res.sessionId,
        deviceId: res.deviceId,
        userInfo: res.userInfo || {
          uid: this.data.username,
          name: this.data.username,
          identityTypeName: '校内用户',
          organizationName: '郑州大学',
        },
        tokens: res.tokens || null,
      })
      wx.showToast({ title: '登录成功', icon: 'success' })
      wx.switchTab({ url: '/pages/home/home' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '登录失败'
      wx.showToast({ title: msg, icon: 'none' })
    } finally {
      this.setData({ submitting: false })
    }
  },

  async onSendSms() {
    if (this.data.countdown > 0 || !this.data.pendingSessionId) return
    try {
      const res = await sendMfaSms(this.data.pendingSessionId)
      wx.showToast({ title: '验证码已发送', icon: 'success' })
      if (res.result && res.result.securePhone) {
        this.setData({ maskedPhone: res.result.securePhone })
      }
      this.setData({ countdown: 60 })
      this._timer = setInterval(() => {
        const next = this.data.countdown - 1
        if (next <= 0) {
          clearInterval(this._timer)
          this._timer = 0
        }
        this.setData({ countdown: Math.max(0, next) })
      }, 1000) as unknown as number
    } catch (err) {
      const msg = err instanceof Error ? err.message : '发送失败'
      wx.showToast({ title: msg, icon: 'none' })
    }
  },

  async onVerifySms() {
    if (!this.data.smsCode) {
      wx.showToast({ title: '请输入短信验证码', icon: 'none' })
      return
    }
    this.setData({ submitting: true })
    try {
      const res = await verifyMfaSms(
        this.data.pendingSessionId,
        this.data.smsCode,
        this.data.trustDevice
      )
      setStoredSession({
        mode: 'live',
        sessionId: res.sessionId,
        deviceId: res.deviceId,
        userInfo: res.userInfo || {
          uid: this.data.username,
          name: this.data.username,
          identityTypeName: '校内用户',
          organizationName: '郑州大学',
        },
        tokens: res.tokens || null,
      })
      wx.showToast({ title: '验证成功', icon: 'success' })
      wx.switchTab({ url: '/pages/home/home' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '验证失败'
      wx.showToast({ title: msg, icon: 'none' })
    } finally {
      this.setData({ submitting: false })
    }
  },

  resetMfa() {
    this.setData({ mfaRequired: false, smsCode: '' })
  },

  onUseDemoMode() {
    setStoredSession(buildDemoSession())
    wx.showToast({ title: '已切换到本地演示模式', icon: 'success' })
    wx.switchTab({ url: '/pages/home/home' })
  },
})
