"""Zero-knowledge ZZU CAS upstream client & ephemeral payment RSA cipher box."""

from __future__ import annotations

import base64
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from zzu_native import ZzuNativeError

CAS_URL = "https://cas.s.zzu.edu.cn"
APP_AGENT = "SWSuperApp/1.1.1()"
PUBKEY_AGENT = "okhttp/3.12.1"

_SMALL_PRIMES = (
    3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73,
    79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157,
    163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223, 227, 229, 233, 239,
    241, 251, 257, 263, 269, 271, 277, 281, 283, 293,
)


def _der_len(length: int) -> bytes:
    if length < 0x80:
        return bytes([length])
    raw = length.to_bytes((length.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(raw)]) + raw


def _der_tlv(tag: int, content: bytes) -> bytes:
    return bytes([tag]) + _der_len(len(content)) + content


def _der_int(value: int) -> bytes:
    raw = value.to_bytes(max(1, (value.bit_length() + 7) // 8), "big")
    if raw[0] & 0x80:
        raw = b"\x00" + raw
    return _der_tlv(0x02, raw)


def _is_probable_prime(n: int, rounds: int = 16) -> bool:
    if n < 2:
        return False
    for p in _SMALL_PRIMES:
        if n == p:
            return True
        if n % p == 0:
            return False
    d = n - 1
    s = 0
    while (d & 1) == 0:
        d >>= 1
        s += 1
    for _ in range(rounds):
        a = secrets.randbelow(n - 3) + 2
        x = pow(a, d, n)
        if x == 1 or x == n - 1:
            continue
        for _ in range(s - 1):
            x = (x * x) % n
            if x == n - 1:
                break
        else:
            return False
    return True


def _generate_prime(bits: int) -> int:
    while True:
        cand = secrets.randbits(bits)
        # Fix top two bits so n = p * q is guaranteed full bit length, and LSB so it's odd.
        cand |= (1 << (bits - 1)) | (1 << (bits - 2)) | 1
        if _is_probable_prime(cand):
            return cand


def _encode_spki_pem(n: int, e: int) -> str:
    rsa_pub = _der_tlv(0x30, _der_int(n) + _der_int(e))
    # OID 1.2.840.113549.1.1.1 + NULL
    alg_id = bytes.fromhex("300d06092a864886f70d0101010500")
    bit_string = _der_tlv(0x03, b"\x00" + rsa_pub)
    spki = _der_tlv(0x30, alg_id + bit_string)
    b64 = base64.b64encode(spki).decode("ascii")
    lines = [b64[i : i + 64] for i in range(0, len(b64), 64)]
    return "-----BEGIN PUBLIC KEY-----\n" + "\n".join(lines) + "\n-----END PUBLIC KEY-----"


class PayCipherBox:
    """In-memory 2048-bit RSA keypair + single-use nonce store for payment passwords."""

    def __init__(self, bits: int = 2048, nonce_ttl_seconds: int = 120) -> None:
        self.e = 65537
        half = bits // 2
        while True:
            p = _generate_prime(half)
            if (p - 1) % self.e == 0:
                continue
            q = _generate_prime(bits - half)
            if q == p or (q - 1) % self.e == 0:
                continue
            n = p * q
            if n.bit_length() == bits:
                break
        phi = (p - 1) * (q - 1)
        self.n = n
        self.d = pow(self.e, -1, phi)
        self.key_bytes = bits // 8
        self.public_key_pem = _encode_spki_pem(self.n, self.e)
        self._nonce_ttl = nonce_ttl_seconds
        self._nonces: dict[str, float] = {}
        self._lock = threading.Lock()

    def issue_challenge(self) -> dict[str, str]:
        nonce = secrets.token_urlsafe(18)
        now = time.time()
        with self._lock:
            expired = [k for k, exp in self._nonces.items() if exp < now]
            for k in expired:
                del self._nonces[k]
            self._nonces[nonce] = now + self._nonce_ttl
        return {
            "publicKey": self.public_key_pem,
            "nonce": nonce,
        }

    def decrypt_payment_password(self, encrypted_payload: str) -> str:
        if not isinstance(encrypted_payload, str) or not encrypted_payload.startswith("__RSA__"):
            raise ZzuNativeError(1, "消费密码必须加密传输", kind="invalid_input")
        try:
            cipher_bytes = base64.b64decode(encrypted_payload[7:], validate=True)
        except Exception as exc:
            raise ZzuNativeError(1, f"消费密码密文编码无效: {exc}", kind="invalid_input") from exc
        if len(cipher_bytes) != self.key_bytes:
            raise ZzuNativeError(1, "消费密码密文长度无效", kind="invalid_input")

        c_int = int.from_bytes(cipher_bytes, "big")
        if c_int >= self.n:
            raise ZzuNativeError(1, "消费密码密文超出模数范围", kind="invalid_input")

        em = pow(c_int, self.d, self.n).to_bytes(self.key_bytes, "big")
        if len(em) < 11 or em[0] != 0x00 or em[1] != 0x02:
            raise ZzuNativeError(1, "消费密码解密失败", kind="crypto")
        try:
            sep = em.index(0x00, 2)
        except ValueError as exc:
            raise ZzuNativeError(1, "消费密码填充无效", kind="crypto") from exc
        if sep < 10:
            raise ZzuNativeError(1, "消费密码填充长度不足", kind="crypto")

        plaintext = em[sep + 1 :].decode("utf-8", errors="strict")
        try:
            payload = json.loads(plaintext)
        except json.JSONDecodeError as exc:
            raise ZzuNativeError(1, "消费密码明文格式无效", kind="crypto") from exc

        nonce = str(payload.get("nonce") or "")
        payment_password = str(payload.get("paymentPassword") or "")
        if not nonce or not payment_password:
            raise ZzuNativeError(1, "消费密码或防重放凭证缺失", kind="invalid_input")

        now = time.time()
        with self._lock:
            exp = self._nonces.pop(nonce, None)
        if exp is None or exp < now:
            raise ZzuNativeError(1, "支付加密凭证已过期或已使用，请重试", kind="invalid_input")
        return payment_password


def _ensure_rsa_ciphertext(value: Any, field_name: str) -> str:
    text = str(value or "").strip()
    if not text.startswith("__RSA__") or len(text) < 24:
        raise ZzuNativeError(1, f"{field_name} 必须使用统一认证公钥在客户端加密", kind="invalid_input")
    return text


def _extract_error_message(body_text: str, fallback: str) -> str:
    try:
        obj = json.loads(body_text)
        if isinstance(obj, dict):
            for key in ("message", "msg", "error"):
                val = obj.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()
    except Exception:
        pass
    return fallback


class ZzuCasUpstream:
    """Direct HTTP client for ZZU CAS endpoints accepting client-encrypted credentials."""

    def __init__(self, base_url: str = CAS_URL, pubkey_ttl_seconds: int = 600) -> None:
        self._base_url = base_url.rstrip("/")
        self._pubkey_ttl = pubkey_ttl_seconds
        self._cached_pubkey: str = ""
        self._cached_at: float = 0.0
        self._lock = threading.Lock()

    def get_public_key(self, force_refresh: bool = False) -> str:
        now = time.time()
        with self._lock:
            if not force_refresh and self._cached_pubkey and (now - self._cached_at) < self._pubkey_ttl:
                return self._cached_pubkey

        req = urllib.request.Request(
            f"{self._base_url}/token/jwt/publicKey",
            headers={"User-Agent": PUBKEY_AGENT},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                pem = resp.read().decode("utf-8", errors="replace").strip()
        except urllib.error.HTTPError as err:
            raise ZzuNativeError(3, f"获取统一认证公钥失败 (HTTP {err.code})", kind="http") from err
        except Exception as exc:
            raise ZzuNativeError(4, f"无法连接统一认证获取公钥: {exc}", kind="transport") from exc

        if "BEGIN " not in pem or "PUBLIC KEY" not in pem:
            raise ZzuNativeError(4, "统一认证返回的公钥格式无效", kind="decode")

        with self._lock:
            self._cached_pubkey = pem
            self._cached_at = time.time()
        return pem

    def _request_json(
        self,
        method: str,
        url: str,
        *,
        params: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
        is_login: bool = False,
    ) -> dict[str, Any]:
        full_url = f"{url}?{urllib.parse.urlencode(params)}" if params else url
        data: bytes | None = None
        headers = {"User-Agent": APP_AGENT}
        if json_body is not None:
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        elif method == "POST":
            data = b""

        req = urllib.request.Request(full_url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw_text = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as err:
            raw_err = err.read().decode("utf-8", errors="replace")
            msg = _extract_error_message(raw_err, f"HTTP {err.code}")
            if is_login and msg == "Bad credentials":
                raise ZzuNativeError(5, "学号或密码错误", kind="invalid_credentials") from err
            if is_login or err.code == 401:
                raise ZzuNativeError(5, f"统一认证拒绝 ({msg})", kind="authentication") from err
            raise ZzuNativeError(3, f"统一认证请求失败 ({msg})", kind="http") from err
        except TimeoutError as exc:
            raise ZzuNativeError(12, "连接统一认证服务超时", kind="timeout") from exc
        except Exception as exc:
            raise ZzuNativeError(4, f"统一认证网络异常: {exc}", kind="transport") from exc

        try:
            payload = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ZzuNativeError(4, "统一认证响应不是有效的 JSON", kind="decode") from exc

        if not isinstance(payload, dict):
            raise ZzuNativeError(4, "统一认证响应结构无效", kind="decode")

        code = payload.get("code")
        if code != 0:
            msg = _extract_error_message(raw_text, "统一认证返回业务失败")
            raise ZzuNativeError(5, msg, kind="authentication")
        data_field = payload.get("data")
        if data_field is None:
            return {}
        if not isinstance(data_field, dict):
            raise ZzuNativeError(4, "统一认证 data 字段格式异常", kind="decode")
        return data_field

    def detect_mfa(self, enc_username: str, enc_password: str, device_id: str) -> dict[str, Any]:
        u = _ensure_rsa_ciphertext(enc_username, "detectUsername")
        p = _ensure_rsa_ciphertext(enc_password, "detectPassword")
        data = self._request_json(
            "POST",
            f"{self._base_url}/token/mfa/detect",
            params={"username": u, "password": p, "deviceId": device_id},
        )
        state = str(data.get("state") or "")
        if not state:
            raise ZzuNativeError(4, "统一认证返回的 MFA state 为空", kind="decode")
        return {
            "state": state,
            "need": bool(data.get("need", False)),
            "canUseSms": bool(data.get("mfaTypeSecurePhone", False)),
        }

    def init_sms(self, state: str) -> dict[str, Any]:
        data = self._request_json(
            "GET",
            f"{self._base_url}/token/mfa/initByType/securephone",
            params={"state": state},
        )
        gid = str(data.get("gid") or "").strip()
        if not gid:
            raise ZzuNativeError(4, "MFA 初始化缺少 gid", kind="decode")
        phone = str(data.get("securePhone") or "").strip() or None
        attest = str(data.get("attestServerUrl") or "").strip() or f"{self._base_url}/attest"
        return {
            "gid": gid,
            "securePhone": phone,
            "attestUrl": attest.rstrip("/"),
        }

    def send_sms(self, attest_url: str, gid: str) -> None:
        self._request_json(
            "POST",
            f"{attest_url.rstrip('/')}/api/guard/securephone/send",
            json_body={"gid": gid},
        )

    def verify_sms(self, attest_url: str, gid: str, code: str) -> None:
        data = self._request_json(
            "POST",
            f"{attest_url.rstrip('/')}/api/guard/securephone/valid",
            json_body={"gid": gid, "code": code},
        )
        if data.get("status") != 2:
            raise ZzuNativeError(5, "短信验证码校验失败，请确认后重试", kind="mfa_verification_failed")

    def password_login(
        self,
        enc_username: str,
        enc_password: str,
        device_id: str,
        mfa_state: str,
    ) -> dict[str, str]:
        u = _ensure_rsa_ciphertext(enc_username, "loginUsername")
        p = _ensure_rsa_ciphertext(enc_password, "loginPassword")
        data = self._request_json(
            "POST",
            f"{self._base_url}/token/password/passwordLogin",
            params={
                "username": u,
                "password": p,
                "appId": "com.supwisdom.zzu",
                "osType": "android",
                "geo": "",
                "deviceId": device_id,
                "clientId": "",
                "mfaState": mfa_state,
            },
            is_login=True,
        )
        user_token = str(data.get("userToken") or data.get("idToken") or "").strip()
        refresh_token = str(data.get("refreshToken") or "").strip()
        if not user_token or not refresh_token:
            raise ZzuNativeError(4, "统一认证登录响应缺少令牌", kind="decode")
        return {
            "userToken": user_token,
            "refreshToken": refresh_token,
        }
