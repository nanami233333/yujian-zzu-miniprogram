import {
  CasTokens,
  HomeSummaryPayload,
  LocationNode,
  RechargeResult,
  Semester,
  TimetableData,
  UserProfile,
} from '../types/campus'
import { rsaEncryptToCasFormat } from '../utils/rsa'
import {
  generateRandomSm4Key,
  parseRoomLocationFields,
  sm2EncryptToHex,
  sm4DecryptBase64ToUtf8,
  utf8ToBytes,
} from '../utils/smCrypto'
import { API_BASE_URL, getStoredSession } from '../utils/storage'

export class ApiRequestError extends Error {
  statusCode: number
  kind: string

  constructor(message: string, statusCode: number = 0, kind: string = 'network') {
    super(message)
    this.statusCode = statusCode
    this.kind = kind
  }
}

function buildHeaders(sessionId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const stored = getStoredSession()
  const sid = sessionId || (stored ? stored.sessionId : '')
  if (sid) {
    headers['X-Session-Id'] = sid
  }
  return headers
}

function requestJson<T>(
  method: 'GET' | 'POST',
  path: string,
  data?: Record<string, unknown>,
  sessionId?: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method,
      data,
      header: buildHeaders(sessionId),
      timeout: 20000,
      success: (res) => {
        const body = (res.data || {}) as Record<string, unknown>
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T)
          return
        }
        const msg =
          typeof body.message === 'string'
            ? body.message
            : `服务请求失败 (${res.statusCode})`
        const kind = typeof body.error === 'string' ? body.error : 'remote'
        reject(new ApiRequestError(msg, res.statusCode, kind))
      },
      fail: (err) => {
        const reason = err.errMsg || '网络连接失败'
        reject(new ApiRequestError(`请求失败：${reason}`, 0, 'network'))
      },
    })
  })
}

export interface LoginResponse {
  status: 'authenticated' | 'mfa_required'
  sessionId: string
  deviceId: string
  userInfo?: UserProfile
  tokens?: CasTokens
  mfa?: {
    detect?: { isRequired: boolean; canUseSms: boolean; isVerified: boolean }
    prepare?: { securePhone?: string }
  }
}

let cachedCasPublicKey = ''
let cachedCasPublicKeyAt = 0

export function fetchCasPublicKey(): Promise<{ publicKey: string }> {
  const now = Date.now()
  if (cachedCasPublicKey && now - cachedCasPublicKeyAt < 300000) {
    return Promise.resolve({ publicKey: cachedCasPublicKey })
  }
  return requestJson<{ publicKey: string }>('GET', '/api/v1/auth/cas-public-key').then((res) => {
    if (res && res.publicKey) {
      cachedCasPublicKey = res.publicKey
      cachedCasPublicKeyAt = Date.now()
    }
    return res
  })
}

export async function loginAccount(
  username: string,
  password: string,
  deviceId?: string
): Promise<LoginResponse> {
  const keyRes = await fetchCasPublicKey()
  const detectUsername = await rsaEncryptToCasFormat(keyRes.publicKey, username)
  const detectPassword = await rsaEncryptToCasFormat(keyRes.publicKey, password)
  const loginUsername = await rsaEncryptToCasFormat(keyRes.publicKey, username)
  const loginPassword = await rsaEncryptToCasFormat(keyRes.publicKey, password)
  return requestJson<LoginResponse>('POST', '/api/v1/auth/login', {
    accountHint: username,
    detectUsername,
    detectPassword,
    loginUsername,
    loginPassword,
    deviceId: deviceId || '',
  })
}

export function sendMfaSms(sessionId: string): Promise<{ ok: boolean; result?: { securePhone?: string } }> {
  return requestJson('POST', '/api/v1/auth/mfa/send-sms', { sessionId }, sessionId)
}

export function verifyMfaSms(
  sessionId: string,
  code: string,
  trustDevice: boolean = true
): Promise<LoginResponse> {
  return requestJson<LoginResponse>(
    'POST',
    '/api/v1/auth/mfa/verify-sms',
    { sessionId, code, trustDevice },
    sessionId
  )
}

export function restoreAuthSession(
  tokens: CasTokens,
  username: string,
  deviceId: string
): Promise<LoginResponse> {
  return requestJson<LoginResponse>('POST', '/api/v1/auth/restore', {
    tokens,
    username,
    deviceId,
  })
}

export function logoutAccount(sessionId: string): Promise<{ ok: boolean }> {
  return requestJson('POST', '/api/v1/auth/logout', { sessionId }, sessionId)
}

export function fetchHomeSummary(): Promise<HomeSummaryPayload> {
  return requestJson<HomeSummaryPayload>('GET', '/api/v1/home/summary')
}

export function fetchSemesters(): Promise<{ semesters: Semester[]; currentSemester: Semester }> {
  return requestJson('GET', '/api/v1/eas/semesters')
}

export function fetchTimetable(
  semesterId?: number,
  includeExperiments: boolean = true
): Promise<TimetableData> {
  return requestJson<TimetableData>('POST', '/api/v1/eas/timetable', {
    semesterId,
    includeExperiments,
  })
}

export function fetchEcardBalance(): Promise<{ balance: string }> {
  return requestJson('GET', '/api/v1/ecard/balance')
}

export function fetchEcardLocations(
  path: Array<{ id: string }>
): Promise<{ parent: string; nodes: LocationNode[] }> {
  return requestJson('POST', '/api/v1/ecard/locations', { path })
}

export function fetchRemainingEnergy(room: string): Promise<{ room: string; energy: number }> {
  return requestJson('POST', '/api/v1/ecard/remaining-energy', { room })
}

export async function submitElectricityRecharge(
  room: string,
  amount: number,
  paymentPassword: string
): Promise<RechargeResult> {
  const loc = parseRoomLocationFields(room)
  const challenge = await requestJson<{
    encryptId: string
    sm2PublicKey: string
    transactionId: string
    timestampMs: number
  }>('POST', '/api/v1/ecard/pay-challenge', {})

  const paymentObj = {
    utilityType: 'electric',
    bigArea: '',
    area: loc.area,
    building: loc.building,
    unit: '',
    level: loc.level,
    room: loc.room,
    subArea: '',
    appId: 'electric',
    payCode: '06',
    password: paymentPassword,
    amt: String(amount),
    timestamp: challenge.timestampMs,
    customfield: {},
  }

  const sm4Key = await generateRandomSm4Key()
  const encryptedParams = await sm2EncryptToHex(
    challenge.sm2PublicKey,
    utf8ToBytes(JSON.stringify(paymentObj))
  )
  const encryptedSm4Key = await sm2EncryptToHex(
    challenge.sm2PublicKey,
    utf8ToBytes(sm4Key)
  )

  const res = await requestJson<{
    ok: boolean
    classification?: 'rejected' | 'unconfirmed'
    message?: string
    rawResponse?: Record<string, unknown>
  }>('POST', '/api/v1/ecard/recharge', {
    encryptId: challenge.encryptId,
    transactionId: challenge.transactionId,
    params: encryptedParams,
    sm4Key: encryptedSm4Key,
  })

  if (!res.ok) {
    return {
      ok: false,
      classification: res.classification || 'unconfirmed',
      message: res.message,
    }
  }

  let actual = (res.rawResponse || {}) as Record<string, unknown>
  if (actual.success !== true && typeof actual.data === 'string' && actual.data.length > 0) {
    try {
      actual = JSON.parse(sm4DecryptBase64ToUtf8(actual.data, sm4Key)) as Record<string, unknown>
    } catch {
      return {
        ok: false,
        classification: 'unconfirmed',
        message: '充值响应解密失败，支付结果未知，请先查询一卡通余额后再决定是否重试',
      }
    }
  }

  if (actual.success === true) {
    return { ok: true }
  }
  if (actual.success === false) {
    const errMsg =
      typeof actual.message === 'string' && actual.message
        ? actual.message
        : typeof actual.msg === 'string' && actual.msg
          ? actual.msg
          : '充值未成功，请核对消费密码或卡片状态'
    return { ok: false, classification: 'rejected', message: errMsg }
  }
  return {
    ok: false,
    classification: 'unconfirmed',
    message: '充值响应缺少确认结果，请先核对一卡通余额后再决定是否重试',
  }
}

export function fetchServiceSsoLink(
  serviceId: string
): Promise<{ serviceId: string; title: string; ssoUrl: string }> {
  return requestJson('POST', '/api/v1/services/link', { serviceId })
}
