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
import { DormMeter, ElectricityMeterType, LocationNode } from '../../types/campus'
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
  const leaf = path[3].id
  if (leaf.indexOf('--') >= 0) {
    return leaf
  }
  return `${path[0].id}-${path[1].id}--${path[2].id}-${leaf}`
}

function toMeterView(meter: DormMeter | null): MeterView | null {
  if (!meter) return null
  return {
    ...meter,
    remainingText: meter.remainingKwh !== null ? `${meter.remainingKwh.toFixed(1)} 度` : '-- 度',
  }
}

Page({
  data: {
    themeStyle: '',
    cardBalance: '--',
    lightingMeter: null as MeterView | null,
    acMeter: null as MeterView | null,
    pickingType: 'lighting' as ElectricityMeterType,
    pickingTypeLabel: '照明电费',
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

  _requestedType: '' as string,

  onLoad(options: { type?: string }) {
    if (options && (options.type === 'lighting' || options.type === 'ac')) {
      this._requestedType = options.type
    }
  },

  onShow() {
    this.syncState()
    if (this._requestedType) {
      const targetType = this._requestedType as ElectricityMeterType
      this._requestedType = ''
      const meters = ensureDormMeters()
      const hasType = meters.some((m) => m.meterType === targetType)
      if (!hasType) {
        void this.openPickerForType(targetType)
      }
    }
  },

  syncState() {
    const rawMeters = ensureDormMeters()
    const lighting = rawMeters.find((m) => m.meterType === 'lighting') || null
    const ac = rawMeters.find((m) => m.meterType === 'ac') || null
    this.setData({
      themeStyle: buildThemeStyle(),
      cardBalance: getCachedBalance(),
      lightingMeter: toMeterView(lighting),
      acMeter: toMeterView(ac),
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
      for (let i = 0; i < meters.length; i++) {
        const m = meters[i]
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
      const defaultKwh = target.meterType === 'ac' ? 64.0 : 42.5
      const next = meters.map((m) =>
        m.id === id
          ? {
              ...m,
              remainingKwh: m.remainingKwh !== null ? m.remainingKwh : defaultKwh,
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

  onDeleteMeter(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const next = ensureDormMeters().filter((m) => m.id !== id)
    setDormMeters(next)
    this.syncState()
    wx.showToast({ title: '已解绑房间', icon: 'none' })
  },

  async onBindLighting() {
    await this.openPickerForType('lighting')
  },

  async onBindAc() {
    await this.openPickerForType('ac')
  },

  async openPickerForType(meterType: ElectricityMeterType) {
    this.setData({
      pickingType: meterType,
      pickingTypeLabel: meterType === 'ac' ? '空调电费' : '照明电费',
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
    const meterType = this.data.pickingType
    const existing = ensureDormMeters()
    const session = ensureActiveSession()

    let initialKwh: number | null = null
    let updatedAt = '待查询'
    if (session.mode === 'demo') {
      initialKwh = meterType === 'ac' ? 68.5 : 42.8
      updatedAt = '示例数据'
    } else {
      try {
        const energyRes = await fetchRemainingEnergy(roomCode)
        initialKwh = Number(energyRes.energy)
        updatedAt = formatNowClock()
      } catch {
        // Keep bound even if initial energy query fails
      }
    }

    const newMeter: DormMeter = {
      id: `${meterType}-${Date.now()}`,
      meterType,
      label,
      roomCode,
      pathNames: nextPath.map((n) => n.name),
      remainingKwh: initialKwh,
      updatedAt,
      isPinned: true,
    }
    const merged = [
      ...existing.filter((m) => m.meterType !== meterType),
      newMeter,
    ]
    setDormMeters(merged)
    this.setData({ showPicker: false })
    this.syncState()
    wx.showToast({
      title: `${meterType === 'ac' ? '空调' : '照明'}房间绑定成功`,
      icon: 'success',
    })
  },

  async onPickerBack() {
    if (this.data.pickerPath.length === 0) return
    await this.loadPickerLevel(this.data.pickerPath.slice(0, -1))
  },

  openRecharge(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || '')
    const target =
      this.data.lightingMeter && this.data.lightingMeter.id === id
        ? this.data.lightingMeter
        : this.data.acMeter && this.data.acMeter.id === id
          ? this.data.acMeter
          : null
    if (!target) return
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
