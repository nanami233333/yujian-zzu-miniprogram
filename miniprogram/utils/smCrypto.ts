// Pure ES2017 GM/T SM2 (sm2p256v1), SM3, and SM4-ECB cryptographic helpers

const BASE_BITS = 15
const BASE = 32768
const MASK = 32767
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const SM4_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_+-='

// sm2p256v1 domain parameters (big-endian hex)
const SM2_P_HEX = 'FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF00000000FFFFFFFFFFFFFFFF'
const SM2_A_HEX = 'FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF00000000FFFFFFFFFFFFFFFC'
const SM2_B_HEX = '28E9FA9E9D9F5E344D5A9E4BCF6509A7F39789F515AB8F92DDBCBD414D940E93'
const SM2_N_HEX = 'FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFF7203DF6B21C6052B53BBF40939D54123'
const SM2_GX_HEX = '32C4AE2C1F1981195F9904466A39C9948FE30BBFF2660BE1715A4589334C74C7'
const SM2_GY_HEX = 'BC3736A2F4F6779C59BDCEE36B692153D0A9877CC62A474002DF32E52139F0A0'

// SM4 S-box and constants
const SM4_SBOX = [
  0xd6, 0x90, 0xe9, 0xfe, 0xcc, 0xe1, 0x3d, 0xb7, 0x16, 0xb6, 0x14, 0xc2, 0x28, 0xfb, 0x2c, 0x05,
  0x2b, 0x67, 0x9a, 0x76, 0x2a, 0xbe, 0x04, 0xc3, 0xaa, 0x44, 0x13, 0x26, 0x49, 0x86, 0x06, 0x99,
  0x9c, 0x42, 0x50, 0xf4, 0x91, 0xef, 0x98, 0x7a, 0x33, 0x54, 0x0b, 0x43, 0xed, 0xcf, 0xac, 0x62,
  0xe4, 0xb3, 0x1c, 0xa9, 0xc9, 0x08, 0xe8, 0x95, 0x80, 0xdf, 0x94, 0xfa, 0x75, 0x8f, 0x3f, 0xa6,
  0x47, 0x07, 0xa7, 0xfc, 0xf3, 0x73, 0x17, 0xba, 0x83, 0x59, 0x3c, 0x19, 0xe6, 0x85, 0x4f, 0xa8,
  0x68, 0x6b, 0x81, 0xb2, 0x71, 0x64, 0xda, 0x8b, 0xf8, 0xeb, 0x0f, 0x4b, 0x70, 0x56, 0x9d, 0x35,
  0x1e, 0x24, 0x0e, 0x5e, 0x63, 0x58, 0xd1, 0xa2, 0x25, 0x22, 0x7c, 0x3b, 0x01, 0x21, 0x78, 0x87,
  0xd4, 0x00, 0x46, 0x57, 0x9f, 0xd3, 0x27, 0x52, 0x4c, 0x36, 0x02, 0xe7, 0xa0, 0xc4, 0xc8, 0x9e,
  0xea, 0xbf, 0x8a, 0xd2, 0x40, 0xc7, 0x38, 0xb5, 0xa3, 0xf7, 0xf2, 0xce, 0xf9, 0x61, 0x15, 0xa1,
  0xe0, 0xae, 0x5d, 0xa4, 0x9b, 0x34, 0x1a, 0x55, 0xad, 0x93, 0x32, 0x30, 0xf5, 0x8c, 0xb1, 0xe3,
  0x1d, 0xf6, 0xe2, 0x2e, 0x82, 0x66, 0xca, 0x60, 0xc0, 0x29, 0x23, 0xab, 0x0d, 0x53, 0x4e, 0x6f,
  0xd5, 0xdb, 0x37, 0x45, 0xde, 0xfd, 0x8e, 0x2f, 0x03, 0xff, 0x6a, 0x72, 0x6d, 0x6c, 0x5b, 0x51,
  0x8d, 0x1b, 0xaf, 0x92, 0xbb, 0xdd, 0xbc, 0x7f, 0x11, 0xd9, 0x5c, 0x41, 0x1f, 0x10, 0x5a, 0xd8,
  0x0a, 0xc1, 0x31, 0x88, 0xa5, 0xcd, 0x7b, 0xbd, 0x2d, 0x74, 0xd0, 0x12, 0xb8, 0xe5, 0xb4, 0xb0,
  0x89, 0x69, 0x97, 0x4a, 0x0c, 0x96, 0x77, 0x7e, 0x65, 0xb9, 0xf1, 0x09, 0xc5, 0x6e, 0xc6, 0x84,
  0x18, 0xf0, 0x7d, 0xec, 0x3a, 0xdc, 0x4d, 0x20, 0x79, 0xee, 0x5f, 0x3e, 0xd7, 0xcb, 0x39, 0x48,
]

const SM4_FK = [0xa3b1bac6, 0x56aa3350, 0x677d9197, 0xb27022dc]
const SM4_CK = [
  0x00070e15, 0x1c232a31, 0x383f464d, 0x545b6269,
  0x70777e85, 0x8c939aa1, 0xa8afb6bd, 0xc4cbd2d9,
  0xe0e7eef5, 0xfc030a11, 0x181f262d, 0x343b4249,
  0x50575e65, 0x6c737a81, 0x888f969d, 0xa4abb2b9,
  0xc0c7ced5, 0xdce3eaf1, 0xf8ff060d, 0x141b2229,
  0x30373e45, 0x4c535a61, 0x686f767d, 0x848b9299,
  0xa0a7aeb5, 0xbcc3cad1, 0xd8dfe6ed, 0xf4fb0209,
  0x10171e25, 0x2c333a41, 0x484f565d, 0x646b7279,
]

export function utf8ToBytes(str: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000
        i++
      }
    }
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    }
  }
  return new Uint8Array(bytes)
}

function bytesToUtf8(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  while (i < bytes.length) {
    const b0 = bytes[i++]
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1)
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i++] & 0x3f
      const b2 = bytes[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2)
    } else {
      const b1 = bytes[i++] & 0x3f
      const b2 = bytes[i++] & 0x3f
      const b3 = bytes[i++] & 0x3f
      const cp = ((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3
      const adj = cp - 0x10000
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff))
    }
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim()
  if (clean.length % 2 !== 0) throw new Error('Hex 长度必须为偶数')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    const v = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
    if (isNaN(v)) throw new Error('Hex 字符无效')
    out[i] = v
  }
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    const h = bytes[i].toString(16)
    out += h.length < 2 ? '0' + h : h
  }
  return out
}

function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/[^A-Za-z0-9+/=]/g, '')
  const out: number[] = []
  let i = 0
  while (i < cleaned.length) {
    const c1 = B64_CHARS.indexOf(cleaned.charAt(i++))
    const c2 = B64_CHARS.indexOf(cleaned.charAt(i++))
    const ch3 = cleaned.charAt(i++)
    const ch4 = cleaned.charAt(i++)
    const c3 = ch3 === '=' ? -1 : B64_CHARS.indexOf(ch3)
    const c4 = ch4 === '=' ? -1 : B64_CHARS.indexOf(ch4)
    if (c1 < 0 || c2 < 0) break
    out.push((c1 << 2) | (c2 >> 4))
    if (c3 >= 0) {
      out.push(((c2 & 15) << 4) | (c3 >> 2))
      if (c4 >= 0) {
        out.push(((c3 & 3) << 6) | c4)
      }
    }
  }
  return new Uint8Array(out)
}

function getRandomBytes(count: number): Promise<Uint8Array> {
  const out = new Uint8Array(count)
  const wxObj = wx as unknown as {
    getRandomValues?: (opts: {
      length: number
      success?: (res: { randomValues: ArrayBuffer }) => void
      fail?: () => void
    }) => void
  }

  const fillFallback = (startIdx: number) => {
    for (let i = startIdx; i < count; i++) {
      out[i] = Math.floor(Math.random() * 256)
    }
  }

  if (typeof wxObj.getRandomValues !== 'function') {
    fillFallback(0)
    return Promise.resolve(out)
  }

  return new Promise<Uint8Array>((resolve) => {
    wxObj.getRandomValues!({
      length: count,
      success: (res) => {
        const view = new Uint8Array(res.randomValues)
        const n = Math.min(count, view.length)
        for (let i = 0; i < n; i++) out[i] = view[i]
        if (n < count) fillFallback(n)
        resolve(out)
      },
      fail: () => {
        fillFallback(0)
        resolve(out)
      },
    })
  })
}

// --- SM3 (GM/T 0004-2012) ---

function rotl32(x: number, n: number): number {
  const k = n & 31
  if (k === 0) return x >>> 0
  return ((x << k) | (x >>> (32 - k))) >>> 0
}

export function sm3Digest(msg: Uint8Array): Uint8Array {
  const bitLen = msg.length * 8
  const padLen = (64 - ((msg.length + 9) % 64)) % 64
  const totalLen = msg.length + 1 + padLen + 8
  const buf = new Uint8Array(totalLen)
  buf.set(msg, 0)
  buf[msg.length] = 0x80
  const highBits = Math.floor(bitLen / 4294967296)
  const lowBits = bitLen >>> 0
  buf[totalLen - 8] = (highBits >>> 24) & 0xff
  buf[totalLen - 7] = (highBits >>> 16) & 0xff
  buf[totalLen - 6] = (highBits >>> 8) & 0xff
  buf[totalLen - 5] = highBits & 0xff
  buf[totalLen - 4] = (lowBits >>> 24) & 0xff
  buf[totalLen - 3] = (lowBits >>> 16) & 0xff
  buf[totalLen - 2] = (lowBits >>> 8) & 0xff
  buf[totalLen - 1] = lowBits & 0xff

  const v = [
    0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600,
    0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e,
  ]
  const w = new Array<number>(68)
  const w1 = new Array<number>(64)

  for (let off = 0; off < totalLen; off += 64) {
    for (let j = 0; j < 16; j++) {
      const p = off + j * 4
      w[j] = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0
    }
    for (let j = 16; j < 68; j++) {
      const x = w[j - 16] ^ w[j - 9] ^ rotl32(w[j - 3], 15)
      const p1 = (x ^ rotl32(x, 15) ^ rotl32(x, 23)) >>> 0
      w[j] = (p1 ^ rotl32(w[j - 13], 7) ^ w[j - 6]) >>> 0
    }
    for (let j = 0; j < 64; j++) {
      w1[j] = (w[j] ^ w[j + 4]) >>> 0
    }

    let a = v[0]
    let b = v[1]
    let c = v[2]
    let d = v[3]
    let e = v[4]
    let f = v[5]
    let g = v[6]
    let h = v[7]

    for (let j = 0; j < 64; j++) {
      const tj = j < 16 ? 0x79cc4519 : 0x7a879d8a
      const ss1 = rotl32((rotl32(a, 12) + e + rotl32(tj, j)) >>> 0, 7)
      const ss2 = (ss1 ^ rotl32(a, 12)) >>> 0
      const ff = j < 16 ? ((a ^ b ^ c) >>> 0) : (((a & b) | (a & c) | (b & c)) >>> 0)
      const gg = j < 16 ? ((e ^ f ^ g) >>> 0) : (((e & f) | ((~e) & g)) >>> 0)
      const tt1 = (ff + d + ss2 + w1[j]) >>> 0
      const tt2 = (gg + h + ss1 + w[j]) >>> 0
      d = c
      c = rotl32(b, 9)
      b = a
      a = tt1
      h = g
      g = rotl32(f, 19)
      f = e
      e = (tt2 ^ rotl32(tt2, 9) ^ rotl32(tt2, 17)) >>> 0
    }

    v[0] = (v[0] ^ a) >>> 0
    v[1] = (v[1] ^ b) >>> 0
    v[2] = (v[2] ^ c) >>> 0
    v[3] = (v[3] ^ d) >>> 0
    v[4] = (v[4] ^ e) >>> 0
    v[5] = (v[5] ^ f) >>> 0
    v[6] = (v[6] ^ g) >>> 0
    v[7] = (v[7] ^ h) >>> 0
  }

  const digest = new Uint8Array(32)
  for (let i = 0; i < 8; i++) {
    digest[i * 4] = (v[i] >>> 24) & 0xff
    digest[i * 4 + 1] = (v[i] >>> 16) & 0xff
    digest[i * 4 + 2] = (v[i] >>> 8) & 0xff
    digest[i * 4 + 3] = v[i] & 0xff
  }
  return digest
}

// --- SM4-ECB Decryption (GM/T 0002-2012) ---

function sm4Tau(a: number): number {
  return (
    ((SM4_SBOX[(a >>> 24) & 0xff] << 24) |
      (SM4_SBOX[(a >>> 16) & 0xff] << 16) |
      (SM4_SBOX[(a >>> 8) & 0xff] << 8) |
      SM4_SBOX[a & 0xff]) >>>
    0
  )
}

function sm4KeyExp(keyBytes: Uint8Array): number[] {
  const mk = [
    ((keyBytes[0] << 24) | (keyBytes[1] << 16) | (keyBytes[2] << 8) | keyBytes[3]) >>> 0,
    ((keyBytes[4] << 24) | (keyBytes[5] << 16) | (keyBytes[6] << 8) | keyBytes[7]) >>> 0,
    ((keyBytes[8] << 24) | (keyBytes[9] << 16) | (keyBytes[10] << 8) | keyBytes[11]) >>> 0,
    ((keyBytes[12] << 24) | (keyBytes[13] << 16) | (keyBytes[14] << 8) | keyBytes[15]) >>> 0,
  ]
  const k = [
    (mk[0] ^ SM4_FK[0]) >>> 0,
    (mk[1] ^ SM4_FK[1]) >>> 0,
    (mk[2] ^ SM4_FK[2]) >>> 0,
    (mk[3] ^ SM4_FK[3]) >>> 0,
  ]
  const rk = new Array<number>(32)
  for (let i = 0; i < 32; i++) {
    const tmp = (k[i + 1] ^ k[i + 2] ^ k[i + 3] ^ SM4_CK[i]) >>> 0
    const b = sm4Tau(tmp)
    const lp = (b ^ rotl32(b, 13) ^ rotl32(b, 23)) >>> 0
    rk[i] = (k[i] ^ lp) >>> 0
    k.push(rk[i])
  }
  return rk
}

function sm4DecryptBlock(block: Uint8Array, off: number, rk: number[], out: Uint8Array): void {
  const x = [
    ((block[off] << 24) | (block[off + 1] << 16) | (block[off + 2] << 8) | block[off + 3]) >>> 0,
    ((block[off + 4] << 24) | (block[off + 5] << 16) | (block[off + 6] << 8) | block[off + 7]) >>> 0,
    ((block[off + 8] << 24) | (block[off + 9] << 16) | (block[off + 10] << 8) | block[off + 11]) >>> 0,
    ((block[off + 12] << 24) | (block[off + 13] << 16) | (block[off + 14] << 8) | block[off + 15]) >>> 0,
  ]
  for (let r = 0; r < 32; r++) {
    const tmp = (x[r + 1] ^ x[r + 2] ^ x[r + 3] ^ rk[31 - r]) >>> 0
    const b = sm4Tau(tmp)
    const l = (b ^ rotl32(b, 2) ^ rotl32(b, 10) ^ rotl32(b, 18) ^ rotl32(b, 24)) >>> 0
    x.push((x[r] ^ l) >>> 0)
  }
  const y = [x[35], x[34], x[33], x[32]]
  for (let i = 0; i < 4; i++) {
    out[off + i * 4] = (y[i] >>> 24) & 0xff
    out[off + i * 4 + 1] = (y[i] >>> 16) & 0xff
    out[off + i * 4 + 2] = (y[i] >>> 8) & 0xff
    out[off + i * 4 + 3] = y[i] & 0xff
  }
}

export function sm4DecryptBase64ToUtf8(b64Data: string, keyStr: string): string {
  const cipher = base64ToBytes(b64Data)
  const keyBytes = utf8ToBytes(keyStr)
  if (keyBytes.length !== 16) throw new Error('SM4 密钥必须为 16 字节')
  if (cipher.length === 0 || cipher.length % 16 !== 0) {
    throw new Error('SM4 密文长度无效')
  }
  const rk = sm4KeyExp(keyBytes)
  const plain = new Uint8Array(cipher.length)
  for (let off = 0; off < cipher.length; off += 16) {
    sm4DecryptBlock(cipher, off, rk, plain)
  }
  const pad = plain[plain.length - 1]
  if (pad < 1 || pad > 16 || pad > plain.length) {
    throw new Error('SM4 PKCS#7 填充无效')
  }
  for (let i = plain.length - pad; i < plain.length; i++) {
    if (plain[i] !== pad) {
      throw new Error('SM4 PKCS#7 填充校验失败')
    }
  }
  return bytesToUtf8(plain.slice(0, plain.length - pad))
}

export async function generateRandomSm4Key(): Promise<string> {
  const rnd = await getRandomBytes(16)
  let out = ''
  for (let i = 0; i < 16; i++) {
    out += SM4_ALPHABET.charAt(rnd[i] % SM4_ALPHABET.length)
  }
  return out
}

// --- 256-bit Field & SM2 Curve Arithmetic (15-bit limbs) ---

function trimLimbs(a: number[]): number[] {
  let end = a.length
  while (end > 1 && a[end - 1] === 0) end--
  return end === a.length ? a : a.slice(0, end)
}

function bytesToLimbs(bytes: Uint8Array): number[] {
  const limbs: number[] = []
  let acc = 0
  let accBits = 0
  for (let i = bytes.length - 1; i >= 0; i--) {
    acc |= bytes[i] << accBits
    accBits += 8
    while (accBits >= BASE_BITS) {
      limbs.push(acc & MASK)
      acc >>= BASE_BITS
      accBits -= BASE_BITS
    }
  }
  if (acc > 0 || limbs.length === 0) limbs.push(acc)
  return trimLimbs(limbs)
}

function limbsToBytes(limbs: number[], outLen: number): Uint8Array {
  const out = new Uint8Array(outLen)
  let acc = 0
  let accBits = 0
  let idx = outLen - 1
  for (let i = 0; i < limbs.length && idx >= 0; i++) {
    acc |= limbs[i] << accBits
    accBits += BASE_BITS
    while (accBits >= 8 && idx >= 0) {
      out[idx--] = acc & 0xff
      acc >>= 8
      accBits -= 8
    }
  }
  while (acc > 0 && idx >= 0) {
    out[idx--] = acc & 0xff
    acc >>= 8
  }
  return out
}

function isZeroLimbs(a: number[]): boolean {
  return a.length === 1 && a[0] === 0
}

function cmpLimbs(a: number[], b: number[]): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  return 0
}

function addRaw(a: number[], b: number[]): number[] {
  const maxLen = Math.max(a.length, b.length)
  const out = new Array<number>(maxLen + 1)
  let carry = 0
  for (let i = 0; i < maxLen; i++) {
    const s = (i < a.length ? a[i] : 0) + (i < b.length ? b[i] : 0) + carry
    out[i] = s & MASK
    carry = s >> BASE_BITS
  }
  out[maxLen] = carry
  return trimLimbs(out)
}

function subRaw(a: number[], b: number[]): number[] {
  const out = a.slice()
  let borrow = 0
  for (let i = 0; i < out.length; i++) {
    let d = out[i] - (i < b.length ? b[i] : 0) - borrow
    if (d < 0) {
      d += BASE
      borrow = 1
    } else {
      borrow = 0
    }
    out[i] = d
  }
  return trimLimbs(out)
}

function bitLengthLimbs(a: number[]): number {
  let bits = (a.length - 1) * BASE_BITS
  let top = a[a.length - 1]
  while (top > 0) {
    bits++
    top >>= 1
  }
  return bits
}

function shlLimbs(a: number[], shiftBits: number): number[] {
  if (shiftBits === 0) return a.slice()
  const ls = Math.floor(shiftBits / BASE_BITS)
  const bs = shiftBits % BASE_BITS
  const out = new Array<number>(ls + a.length + (bs > 0 ? 1 : 0))
  for (let i = 0; i < ls; i++) out[i] = 0
  let carry = 0
  for (let i = 0; i < a.length; i++) {
    const val = (a[i] << bs) | carry
    out[ls + i] = val & MASK
    carry = val >> BASE_BITS
  }
  if (bs > 0) out[ls + a.length] = carry
  return trimLimbs(out)
}

function shrOneBit(a: number[]): number[] {
  const out = new Array<number>(a.length)
  let carry = 0
  for (let i = a.length - 1; i >= 0; i--) {
    const nextCarry = (a[i] & 1) << (BASE_BITS - 1)
    out[i] = (a[i] >> 1) | carry
    carry = nextCarry
  }
  return trimLimbs(out)
}

const SM2_P = bytesToLimbs(hexToBytes(SM2_P_HEX))
const SM2_P_MINUS_2 = subRaw(SM2_P, [2])
const SM2_A = bytesToLimbs(hexToBytes(SM2_A_HEX))
const SM2_B = bytesToLimbs(hexToBytes(SM2_B_HEX))
const SM2_N = bytesToLimbs(hexToBytes(SM2_N_HEX))
const SM2_GX = bytesToLimbs(hexToBytes(SM2_GX_HEX))
const SM2_GY = bytesToLimbs(hexToBytes(SM2_GY_HEX))

function modLimbs(a: number[], m: number[]): number[] {
  if (cmpLimbs(a, m) < 0) return a.slice()
  let rem = a.slice()
  const diff = bitLengthLimbs(rem) - bitLengthLimbs(m)
  let shifted = shlLimbs(m, diff)
  for (let step = diff; step >= 0; step--) {
    if (cmpLimbs(rem, shifted) >= 0) {
      rem = subRaw(rem, shifted)
    }
    if (step > 0) shifted = shrOneBit(shifted)
  }
  return rem
}

function addModP(a: number[], b: number[]): number[] {
  const s = addRaw(a, b)
  return cmpLimbs(s, SM2_P) >= 0 ? subRaw(s, SM2_P) : s
}

function subModP(a: number[], b: number[]): number[] {
  return cmpLimbs(a, b) >= 0 ? subRaw(a, b) : subRaw(addRaw(a, SM2_P), b)
}

function mulModP(a: number[], b: number[]): number[] {
  const prod = new Array<number>(a.length + b.length)
  for (let i = 0; i < prod.length; i++) prod[i] = 0
  for (let i = 0; i < a.length; i++) {
    const ai = a[i]
    let carry = 0
    for (let j = 0; j < b.length; j++) {
      const s = prod[i + j] + ai * b[j] + carry
      prod[i + j] = s & MASK
      carry = Math.floor(s / BASE)
    }
    prod[i + b.length] += carry
  }
  for (let i = 0; i < prod.length - 1; i++) {
    if (prod[i] >= BASE) {
      prod[i + 1] += prod[i] >> BASE_BITS
      prod[i] &= MASK
    }
  }
  return modLimbs(trimLimbs(prod), SM2_P)
}

function sqrModP(a: number[]): number[] {
  return mulModP(a, a)
}

function mulSmallModP(a: number[], k: number): number[] {
  let acc = a
  let res = [0]
  let rem = k
  while (rem > 0) {
    if (rem & 1) res = addModP(res, acc)
    rem >>= 1
    if (rem > 0) acc = addModP(acc, acc)
  }
  return res
}

function invModP(z: number[]): number[] {
  const expBytes = limbsToBytes(SM2_P_MINUS_2, 32)
  let res = [1]
  for (let i = 0; i < expBytes.length; i++) {
    const byte = expBytes[i]
    for (let bit = 7; bit >= 0; bit--) {
      res = sqrModP(res)
      if ((byte >> bit) & 1) {
        res = mulModP(res, z)
      }
    }
  }
  return res
}

interface JacPoint {
  x: number[]
  y: number[]
  z: number[]
}

const POINT_INF: JacPoint = { x: [1], y: [1], z: [0] }

function pointDouble(p: JacPoint): JacPoint {
  if (isZeroLimbs(p.z) || isZeroLimbs(p.y)) return POINT_INF
  // a = -3 mod p
  const delta = sqrModP(p.z)
  const gamma = sqrModP(p.y)
  const beta = mulModP(p.x, gamma)
  const alpha = mulSmallModP(
    mulModP(subModP(p.x, delta), addModP(p.x, delta)),
    3
  )
  const x3 = subModP(sqrModP(alpha), mulSmallModP(beta, 8))
  const z3 = subModP(subModP(sqrModP(addModP(p.y, p.z)), gamma), delta)
  const y3 = subModP(
    mulModP(alpha, subModP(mulSmallModP(beta, 4), x3)),
    mulSmallModP(sqrModP(gamma), 8)
  )
  return { x: x3, y: y3, z: z3 }
}

function pointAddAffine(p: JacPoint, ax: number[], ay: number[]): JacPoint {
  if (isZeroLimbs(p.z)) {
    return { x: ax.slice(), y: ay.slice(), z: [1] }
  }
  const z1z1 = sqrModP(p.z)
  const u2 = mulModP(ax, z1z1)
  const s2 = mulModP(mulModP(ay, p.z), z1z1)
  const h = subModP(u2, p.x)
  const r = subModP(s2, p.y)
  if (isZeroLimbs(h)) {
    return isZeroLimbs(r) ? pointDouble(p) : POINT_INF
  }
  const hh = sqrModP(h)
  const hhh = mulModP(h, hh)
  const v = mulModP(p.x, hh)
  const x3 = subModP(subModP(sqrModP(r), hhh), addModP(v, v))
  const y3 = subModP(mulModP(r, subModP(v, x3)), mulModP(p.y, hhh))
  const z3 = mulModP(p.z, h)
  return { x: x3, y: y3, z: z3 }
}

function scalarMultAffine(kBytes: Uint8Array, ax: number[], ay: number[]): { x: Uint8Array; y: Uint8Array } | null {
  let acc: JacPoint = POINT_INF
  for (let i = 0; i < kBytes.length; i++) {
    const byte = kBytes[i]
    for (let bit = 7; bit >= 0; bit--) {
      if (!isZeroLimbs(acc.z)) {
        acc = pointDouble(acc)
      }
      if ((byte >> bit) & 1) {
        acc = pointAddAffine(acc, ax, ay)
      }
    }
  }
  if (isZeroLimbs(acc.z)) return null
  const zInv = invModP(acc.z)
  const zInv2 = sqrModP(zInv)
  const xAff = mulModP(acc.x, zInv2)
  const yAff = mulModP(acc.y, mulModP(zInv2, zInv))
  return {
    x: limbsToBytes(xAff, 32),
    y: limbsToBytes(yAff, 32),
  }
}

function sm2Kdf(x2: Uint8Array, y2: Uint8Array, klen: number): Uint8Array {
  const out = new Uint8Array(klen)
  const input = new Uint8Array(68)
  input.set(x2, 0)
  input.set(y2, 32)
  let ct = 1
  let off = 0
  while (off < klen) {
    input[64] = (ct >>> 24) & 0xff
    input[65] = (ct >>> 16) & 0xff
    input[66] = (ct >>> 8) & 0xff
    input[67] = ct & 0xff
    const block = sm3Digest(input)
    const take = Math.min(32, klen - off)
    for (let i = 0; i < take; i++) {
      out[off + i] = block[i]
    }
    off += take
    ct++
  }
  return out
}

function isOnSm2Curve(px: number[], py: number[]): boolean {
  if (cmpLimbs(px, SM2_P) >= 0 || cmpLimbs(py, SM2_P) >= 0) return false
  const lhs = sqrModP(py)
  const rhs = addModP(addModP(mulModP(sqrModP(px), px), mulModP(SM2_A, px)), SM2_B)
  return cmpLimbs(lhs, rhs) === 0
}

export async function sm2EncryptToHex(publicKeyHex: string, plaintext: Uint8Array): Promise<string> {
  if (plaintext.length === 0) throw new Error('SM2 明文不能为空')
  let pubBytes = hexToBytes(publicKeyHex)
  if (pubBytes.length === 65 && pubBytes[0] === 0x04) {
    pubBytes = pubBytes.slice(1)
  }
  if (pubBytes.length !== 64) {
    throw new Error('SM2 公钥长度无效')
  }
  const px = bytesToLimbs(pubBytes.slice(0, 32))
  const py = bytesToLimbs(pubBytes.slice(32, 64))
  if (!isOnSm2Curve(px, py)) {
    throw new Error('SM2 公钥点不在曲线上')
  }

  for (let attempt = 0; attempt < 16; attempt++) {
    const kRaw = await getRandomBytes(32)
    const kLimbs = bytesToLimbs(kRaw)
    if (isZeroLimbs(kLimbs) || cmpLimbs(kLimbs, SM2_N) >= 0) continue

    const c1 = scalarMultAffine(kRaw, SM2_GX, SM2_GY)
    const kP = scalarMultAffine(kRaw, px, py)
    if (!c1 || !kP) continue

    const t = sm2Kdf(kP.x, kP.y, plaintext.length)
    let allZero = true
    for (let i = 0; i < t.length; i++) {
      if (t[i] !== 0) {
        allZero = false
        break
      }
    }
    if (allZero) continue

    const c2 = new Uint8Array(plaintext.length)
    for (let i = 0; i < plaintext.length; i++) {
      c2[i] = plaintext[i] ^ t[i]
    }
    const c3In = new Uint8Array(64 + plaintext.length)
    c3In.set(kP.x, 0)
    c3In.set(plaintext, 32)
    c3In.set(kP.y, 32 + plaintext.length)
    const c3 = sm3Digest(c3In)

    // Wire layout matches sm-crypto C1C3C2 without leading 0x04
    const wire = new Uint8Array(64 + 32 + c2.length)
    wire.set(c1.x, 0)
    wire.set(c1.y, 32)
    wire.set(c3, 64)
    wire.set(c2, 96)
    return bytesToHex(wire)
  }

  throw new Error('SM2 加密随机数生成失败')
}

export function parseRoomLocationFields(roomCode: string): {
  area: string
  building: string
  level: string
  room: string
} {
  const dblIdx = roomCode.indexOf('--')
  if (dblIdx < 0) {
    throw new Error('房间编码格式无效，应为 area-building--level-room')
  }
  const left = roomCode.slice(0, dblIdx)
  const right = roomCode.slice(dblIdx + 2)
  const leftIdx = left.indexOf('-')
  const rightIdx = right.indexOf('-')
  if (leftIdx <= 0 || rightIdx <= 0) {
    throw new Error('房间编码格式无效，应为 area-building--level-room')
  }
  const area = left.slice(0, leftIdx)
  const building = left.slice(leftIdx + 1)
  const level = right.slice(0, rightIdx)
  const roomTail = right.slice(rightIdx + 1)
  if (
    !area ||
    !building ||
    !level ||
    !roomTail ||
    building.indexOf('-') >= 0 ||
    roomTail.indexOf('-') >= 0
  ) {
    throw new Error('房间编码格式无效，应为 area-building--level-room')
  }
  return { area, building, level, room: roomCode }
}
