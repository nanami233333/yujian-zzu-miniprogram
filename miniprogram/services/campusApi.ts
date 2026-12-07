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
  const keyRes = await requestJson<{ publicKey: string; nonce: string }>(
    'GET',
    '/api/v1/ecard/pay-public-key'
  )
  const payloadText = JSON.stringify({
    nonce: keyRes.nonce,
    paymentPassword,
  })
  const encryptedPayment = await rsaEncryptToCasFormat(keyRes.publicKey, payloadText)
  return requestJson<RechargeResult>('POST', '/api/v1/ecard/recharge', {
    room,
    amount,
    encryptedPayment,
  })
}

export function fetchServiceSsoLink(
  serviceId: string
): Promise<{ serviceId: string; title: string; ssoUrl: string }> {
  return requestJson('POST', '/api/v1/services/link', { serviceId })
}
