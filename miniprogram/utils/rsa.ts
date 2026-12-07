// Pure ES2017 RSA PKCS#1 v1.5 (SPKI / PKCS#1 PEM) encryption using 15-bit limbs

const BASE_BITS = 15
const BASE = 32768 // 2^15
const MASK = 32767
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function utf8ToBytes(str: string): Uint8Array {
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

function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i]
    const hasB2 = i + 1 < bytes.length
    const hasB3 = i + 2 < bytes.length
    const b2 = hasB2 ? bytes[i + 1] : 0
    const b3 = hasB3 ? bytes[i + 2] : 0
    out += B64_CHARS.charAt(b1 >> 2)
    out += B64_CHARS.charAt(((b1 & 3) << 4) | (b2 >> 4))
    out += hasB2 ? B64_CHARS.charAt(((b2 & 15) << 2) | (b3 >> 6)) : '='
    out += hasB3 ? B64_CHARS.charAt(b3 & 63) : '='
  }
  return out
}

interface DerNode {
  tag: number
  headerEnd: number
  end: number
}

function readDerNode(der: Uint8Array, offset: number): DerNode {
  if (offset >= der.length) {
    throw new Error('DER 偏移越界')
  }
  const tag = der[offset]
  let pos = offset + 1
  if (pos >= der.length) {
    throw new Error('DER 缺少长度字节')
  }
  let len = der[pos++]
  if (len & 0x80) {
    const numBytes = len & 0x7f
    if (numBytes === 0 || pos + numBytes > der.length) {
      throw new Error('DER 长度编码无效')
    }
    len = 0
    for (let i = 0; i < numBytes; i++) {
      len = (len << 8) | der[pos++]
    }
  }
  if (pos + len > der.length) {
    throw new Error('DER 内容截断')
  }
  return { tag, headerEnd: pos, end: pos + len }
}

function stripLeadingZeros(bytes: Uint8Array): Uint8Array {
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start++
  }
  return bytes.slice(start)
}

function parseRsaPublicKeyPem(pem: string): { modulus: Uint8Array; exponent: Uint8Array } {
  const isPkcs1 = pem.indexOf('BEGIN RSA PUBLIC KEY') >= 0
  const body = pem
    .replace(/-----[^-]+-----/g, '')
    .replace(/\s+/g, '')
  const der = base64ToBytes(body)

  let rsaSeqStart = 0
  let rsaSeqEnd = der.length

  if (isPkcs1) {
    const outer = readDerNode(der, 0)
    if (outer.tag !== 0x30) throw new Error('PKCS#1 公钥结构无效')
    rsaSeqStart = outer.headerEnd
    rsaSeqEnd = outer.end
  } else {
    const spki = readDerNode(der, 0)
    if (spki.tag !== 0x30) throw new Error('SPKI 公钥结构无效')
    const algId = readDerNode(der, spki.headerEnd)
    const bitStr = readDerNode(der, algId.end)
    if (bitStr.tag !== 0x03 || bitStr.headerEnd >= bitStr.end) {
      throw new Error('SPKI 缺少 BIT STRING')
    }
    const innerRsa = readDerNode(der, bitStr.headerEnd + 1)
    if (innerRsa.tag !== 0x30) throw new Error('内部 RSA 公钥结构无效')
    rsaSeqStart = innerRsa.headerEnd
    rsaSeqEnd = innerRsa.end
  }

  const modNode = readDerNode(der, rsaSeqStart)
  const expNode = readDerNode(der, modNode.end)
  if (modNode.tag !== 0x02 || expNode.tag !== 0x02 || expNode.end > rsaSeqEnd) {
    throw new Error('RSA 公钥模数或指数解析失败')
  }

  return {
    modulus: stripLeadingZeros(der.slice(modNode.headerEnd, modNode.end)),
    exponent: stripLeadingZeros(der.slice(expNode.headerEnd, expNode.end)),
  }
}

function trimLimbs(a: number[]): number[] {
  let end = a.length
  while (end > 1 && a[end - 1] === 0) {
    end--
  }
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
  if (acc > 0 || limbs.length === 0) {
    limbs.push(acc)
  }
  return trimLimbs(limbs)
}

function limbsToBytes(limbs: number[], outLen: number): Uint8Array {
  const out = new Uint8Array(outLen)
  let acc = 0
  let accBits = 0
  let outIdx = outLen - 1
  for (let i = 0; i < limbs.length && outIdx >= 0; i++) {
    acc |= limbs[i] << accBits
    accBits += BASE_BITS
    while (accBits >= 8 && outIdx >= 0) {
      out[outIdx--] = acc & 0xff
      acc >>= 8
      accBits -= 8
    }
  }
  while (acc > 0 && outIdx >= 0) {
    out[outIdx--] = acc & 0xff
    acc >>= 8
  }
  return out
}

function cmpLimbs(a: number[], b: number[]): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  return 0
}

function subLimbs(a: number[], b: number[]): number[] {
  const out = a.slice()
  let borrow = 0
  for (let i = 0; i < out.length; i++) {
    const bi = i < b.length ? b[i] : 0
    let diff = out[i] - bi - borrow
    if (diff < 0) {
      diff += BASE
      borrow = 1
    } else {
      borrow = 0
    }
    out[i] = diff
  }
  return trimLimbs(out)
}

function bitLengthLimbs(a: number[]): number {
  const top = a[a.length - 1]
  let bits = (a.length - 1) * BASE_BITS
  let v = top
  while (v > 0) {
    bits++
    v >>= 1
  }
  return bits
}

function shlLimbs(a: number[], shiftBits: number): number[] {
  if (shiftBits === 0) return a.slice()
  const limbShift = Math.floor(shiftBits / BASE_BITS)
  const bitShift = shiftBits % BASE_BITS
  const out = new Array<number>(limbShift + a.length + (bitShift > 0 ? 1 : 0))
  for (let i = 0; i < limbShift; i++) out[i] = 0
  let carry = 0
  for (let i = 0; i < a.length; i++) {
    const val = (a[i] << bitShift) | carry
    out[limbShift + i] = val & MASK
    carry = val >> BASE_BITS
  }
  if (bitShift > 0) {
    out[limbShift + a.length] = carry
  }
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

function modLimbs(a: number[], mod: number[]): number[] {
  if (cmpLimbs(a, mod) < 0) return a.slice()
  let rem = a.slice()
  const diffBits = bitLengthLimbs(rem) - bitLengthLimbs(mod)
  let shifted = shlLimbs(mod, diffBits)
  for (let step = diffBits; step >= 0; step--) {
    if (cmpLimbs(rem, shifted) >= 0) {
      rem = subLimbs(rem, shifted)
    }
    if (step > 0) {
      shifted = shrOneBit(shifted)
    }
  }
  return rem
}

function mulModLimbs(a: number[], b: number[], mod: number[]): number[] {
  const prod = new Array<number>(a.length + b.length)
  for (let i = 0; i < prod.length; i++) prod[i] = 0

  for (let i = 0; i < a.length; i++) {
    const ai = a[i]
    let carry = 0
    for (let j = 0; j < b.length; j++) {
      const sum = prod[i + j] + ai * b[j] + carry
      prod[i + j] = sum & MASK
      carry = Math.floor(sum / BASE)
    }
    prod[i + b.length] += carry
  }

  for (let i = 0; i < prod.length - 1; i++) {
    if (prod[i] >= BASE) {
      prod[i + 1] += prod[i] >> BASE_BITS
      prod[i] &= MASK
    }
  }

  return modLimbs(trimLimbs(prod), mod)
}

function modPowBytes(baseBytes: Uint8Array, expBytes: Uint8Array, modBytes: Uint8Array): Uint8Array {
  const mod = bytesToLimbs(modBytes)
  const base = modLimbs(bytesToLimbs(baseBytes), mod)
  let res = [1]

  for (let i = 0; i < expBytes.length; i++) {
    const byte = expBytes[i]
    for (let bit = 7; bit >= 0; bit--) {
      res = mulModLimbs(res, res, mod)
      if ((byte >> bit) & 1) {
        res = mulModLimbs(res, base, mod)
      }
    }
  }

  return limbsToBytes(res, modBytes.length)
}

function getNonZeroRandomBytes(count: number): Promise<Uint8Array> {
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
      const r = Math.floor(Math.random() * 255) + 1
      out[i] = r
    }
  }

  if (typeof wxObj.getRandomValues !== 'function') {
    fillFallback(0)
    return Promise.resolve(out)
  }

  return new Promise<Uint8Array>((resolve) => {
    wxObj.getRandomValues!({
      length: count * 2,
      success: (res) => {
        const view = new Uint8Array(res.randomValues)
        let filled = 0
        for (let i = 0; i < view.length && filled < count; i++) {
          if (view[i] !== 0) {
            out[filled++] = view[i]
          }
        }
        if (filled < count) {
          fillFallback(filled)
        }
        resolve(out)
      },
      fail: () => {
        fillFallback(0)
        resolve(out)
      },
    })
  })
}

export async function rsaEncryptToCasFormat(
  publicKeyPem: string,
  plaintext: string
): Promise<string> {
  const { modulus, exponent } = parseRsaPublicKeyPem(publicKeyPem)
  const msgBytes = utf8ToBytes(plaintext)
  const k = modulus.length
  if (msgBytes.length > k - 11) {
    throw new Error('加密内容过长')
  }

  const psLen = k - msgBytes.length - 3
  const ps = await getNonZeroRandomBytes(psLen)
  const em = new Uint8Array(k)
  em[0] = 0x00
  em[1] = 0x02
  em.set(ps, 2)
  em[2 + psLen] = 0x00
  em.set(msgBytes, 3 + psLen)

  const cipherBytes = modPowBytes(em, exponent, modulus)
  return '__RSA__' + bytesToBase64(cipherBytes)
}
