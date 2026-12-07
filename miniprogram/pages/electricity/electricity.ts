import {
  fetchEcardBalance,
  fetchEcardLocations,
  fetchRemainingEnergy,
  submitElectricityRecharge,
} from '../../services/campusApi'
import {
  buildThemeStyle,
  ensureActiveSession,
  ensureDormMeters,
} from '../../services/campusStore'
import { DormMeter, LocationNode } from '../../types/campus'
import { buildDemoLocations } from '../../utils/demoData'
import {
  getCachedBalance,
  setCachedBalance,
  setDormMeters,
} from '../../utils/storage'
import { formatNowClock } from '../../utils/time'

const LEVEL_NAMES = ['校区', '楼栋', '楼层', '房间']

interface MeterView extends DormMeter {
  remainingText: string
}

function formatLocationParent(path: LocationNode[]): string {
  if (path.length === 0) return ''
  if (path.length === 1) return path[0].id
  if (path.length === 2) return `${path[0].id}-${path[1].id}`
  return `${path[0].id}-${path[1].id}--${path[2].id}`
}

function buildFullRoomCode(path: LocationNode[]): string {
  return `${path[0].id}-${path[1].id}--${path[2].id}-${path[3].id}`
}

Page({
  data: {
    themeStyle: '',
    cardBalance: '--',
    meters: [] as MeterView[],
    showPicker: false,
    pickerLoading: false,
    pickerPath: [] as LocationNode[],
    pickerNodes: [] as LocationNode[],
    pickerBreadcrumb: '',
    levelTitle: '校区',
    rechargeTarget: null as MeterView | null,
    amountPresets: [10, 20, 50, 100, 200],
    rechargeAmount: 50,
    customAmount: '50',
    paymentPassword: '',
    recharging: false,
    rechargeHint: '',
    rechargeHintType: 'err' as 'err' | 'warn',
  },

  onShow() {
    this.syncState()
  },

  syncState() {
    const rawMeters = ensureDormMeters()
    const meters: MeterView[] = rawMeters.map((m) => ({
      ...m,
      remainingText: m.remainingKwh !== null ? `${m.remainingKwh.toFixed(1)} 度` : '-- 度',
    }))
    this.setData({
      themeStyle: buildThemeStyle(),
      cardBalance: getCachedBalance(),
      meters,
    })
  },

  async refreshAllMeters() {
    const session = ensureActiveSession()
    const meters = ensureDormMeters()
    if (session.mode === 'demo') {
      wx.showToast({ title: '已更新示例电表读数', icon: 'none' })
      this.syncState()
      return
    }
    wx.showLoading({ title: '同步电表数据...' })
    try {
      const bal = await fetchEcardBalance()
      setCachedBalance(String(bal.balance))
      const updated: DormMeter[] = []
      for (const m of meters) {
        try {
          const res = await fetchRemainingEnergy(m.roomCode)
          updated.push({
            ...m,
            remainingKwh: Number(res.energy),
            updatedAt: formatNowClock(),
          })
        } catch {
          updated.push(m)
        }
      }
      setDormMeters(updated)
      this.syncState()
      wx.showToast({ title: '刷新完成', icon: 'success' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '刷新失败'
      wx.showToast({ title: msg, icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  async onQueryMeter(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const meters = ensureDormMeters()
    const target = meters.find((m) => m.id === id)
    if (!target) return

    const session = ensureActiveSession()
    if (session.mode === 'demo') {
      const next = meters.map((m) =>
        m.id === id
          ? {
              ...m,
              remainingKwh: m.remainingKwh !== null ? m.remainingKwh : 42.5,
              updatedAt: formatNowClock(),
            }
          : m
      )
      setDormMeters(next)
      this.syncState()
      wx.showToast({ title: '示例查询完成', icon: 'none' })
      return
    }

    wx.showLoading({ title: '查询中...' })
    try {
      const res = await fetchRemainingEnergy(target.roomCode)
      const next = meters.map((m) =>
        m.id === id
          ? { ...m, remainingKwh: Number(res.energy), updatedAt: formatNowClock() }
          : m
      )
      setDormMeters(next)
      this.syncState()
    } catch (err) {
      const msg = err instanceof Error ? err.message : '查询失败'
      wx.showToast({ title: msg, icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  onPinMeter(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const next = ensureDormMeters().map((m) => ({
      ...m,
      isPinned: m.id === id,
    }))
    setDormMeters(next)
    this.syncState()
    wx.showToast({ title: '已设为首页置顶电表', icon: 'success' })
  },

  onDeleteMeter(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const next = ensureDormMeters().filter((m) => m.id !== id)
    if (next.length > 0 && !next.some((m) => m.isPinned)) {
      next[0].isPinned = true
    }
    setDormMeters(next)
    this.syncState()
  },

  async openPicker() {
    this.setData({
      showPicker: true,
      pickerPath: [],
      pickerBreadcrumb: '',
      levelTitle: LEVEL_NAMES[0],
    })
    await this.loadPickerLevel([])
  },

  closePicker() {
    this.setData({ showPicker: false })
  },

  async loadPickerLevel(path: LocationNode[]) {
    const session = ensureActiveSession()
    this.setData({
      pickerLoading: true,
      pickerPath: path,
      pickerBreadcrumb: path.map((n) => n.name).join(' / '),
      levelTitle: LEVEL_NAMES[Math.min(3, path.length)],
    })
    try {
      let nodes: LocationNode[]
      if (session.mode === 'demo') {
        nodes = buildDemoLocations(formatLocationParent(path))
      } else {
        const res = await fetchEcardLocations(path.map((n) => ({ id: n.id })))
        nodes = res.nodes || []
      }
      this.setData({ pickerNodes: nodes })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '获取房间列表失败'
      wx.showToast({ title: msg, icon: 'none' })
    } finally {
      this.setData({ pickerLoading: false })
    }
  },

  async onPickNode(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.index)
    const node = this.data.pickerNodes[idx]
    if (!node) return

    const nextPath = [...this.data.pickerPath, node]
    if (nextPath.length < 4) {
      await this.loadPickerLevel(nextPath)
      return
    }

    const roomCode = buildFullRoomCode(nextPath)
    const label = `${nextPath[1].name} · ${nextPath[3].name}`
    const existing = ensureDormMeters()
    const newMeter: DormMeter = {
      id: `${Date.now()}`,
      label,
      roomCode,
      pathNames: nextPath.map((n) => n.name),
      remainingKwh: null,
      updatedAt: '待查询',
      isPinned: existing.length === 0,
    }
    const merged = [...existing.filter((m) => m.roomCode !== roomCode), newMeter]
    setDormMeters(merged)
    this.setData({ showPicker: false })
    this.syncState()
    wx.showToast({ title: '房间绑定成功', icon: 'success' })
  },

  async onPickerBack() {
    if (this.data.pickerPath.length === 0) return
    await this.loadPickerLevel(this.data.pickerPath.slice(0, -1))
  },

  openRecharge(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const target = this.data.meters.find((m) => m.id === id) || null
    this.setData({
      rechargeTarget: target,
      rechargeAmount: 50,
      customAmount: '50',
      paymentPassword: '',
      rechargeHint: '',
    })
  },

  closeRecharge() {
    this.setData({ rechargeTarget: null, paymentPassword: '', rechargeHint: '' })
  },

  onSelectAmount(e: WechatMiniprogram.TouchEvent) {
    const amount = Number(e.currentTarget.dataset.amount)
    this.setData({ rechargeAmount: amount, customAmount: String(amount) })
  },

  onCustomAmountInput(e: WechatMiniprogram.Input) {
    const val = e.detail.value.trim()
    const num = Math.max(0, Math.floor(Number(val) || 0))
    this.setData({ customAmount: val, rechargeAmount: num })
  },

  onPayPwdInput(e: WechatMiniprogram.Input) {
    this.setData({ paymentPassword: e.detail.value })
  },

  async onSubmitRecharge() {
    const target = this.data.rechargeTarget
    if (!target) return
    const amount = this.data.rechargeAmount
    const password = this.data.paymentPassword
    if (!Number.isInteger(amount) || amount <= 0) {
      this.setData({ rechargeHint: '请输入大于 0 的整数充值金额', rechargeHintType: 'err' })
      return
    }
    if (!password) {
      this.setData({ rechargeHint: '请输入一卡通消费密码', rechargeHintType: 'err' })
      return
    }

    const session = ensureActiveSession()
    if (session.mode === 'demo') {
      const next = ensureDormMeters().map((m) =>
        m.id === target.id
          ? {
              ...m,
              remainingKwh: (m.remainingKwh !== null ? m.remainingKwh : 30) + amount * 1.8,
              updatedAt: formatNowClock(),
            }
          : m
      )
      setDormMeters(next)
      this.setData({ rechargeTarget: null, paymentPassword: '' })
      this.syncState()
      wx.showToast({ title: `示例充值 ¥${amount} 成功`, icon: 'success' })
      return
    }

    this.setData({ recharging: true, rechargeHint: '' })
    try {
      const res = await submitElectricityRecharge(target.roomCode, amount, password)
      if (res.ok) {
        this.setData({ rechargeTarget: null, paymentPassword: '' })
        wx.showToast({ title: '充值提交成功', icon: 'success' })
        await this.refreshAllMeters()
        return
      }
      if (res.classification === 'rejected') {
        this.setData({
          rechargeHint: `充值被拒绝（未扣费）：${res.message || '请核对消费密码或卡片状态'}`,
          rechargeHintType: 'err',
        })
      } else {
        this.setData({
          rechargeHint: `充值状态未确认（可能已扣款，请勿立即重试）：${res.message || '请先查询一卡通余额后再决定是否再次充值'}`,
          rechargeHintType: 'warn',
        })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络异常'
      this.setData({
        rechargeHint: `充值状态未确认（${msg}）：建议先刷新一卡通余额核对是否扣款。`,
        rechargeHintType: 'warn',
      })
    } finally {
      this.setData({ recharging: false })
    }
  },

  noop() {
    // Modal guard
  },
})
