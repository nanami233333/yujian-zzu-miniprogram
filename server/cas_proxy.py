"""Zero-knowledge ZZU CAS and Ecard upstream proxy helpers."""

from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any

from zzu_native import ZzuNativeError

CAS_URL = "https://cas.s.zzu.edu.cn"
ECARD_URL = "https://ecard.v.zzu.edu.cn/server"
APP_AGENT = "SWSuperApp/1.1.1()"
PUBKEY_AGENT = "okhttp/3.12.1"

_SHANGHAI_TZ = timezone(timedelta(hours=8))


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        return None


_NO_REDIRECT_OPENER = urllib.request.build_opener(_NoRedirectHandler())


def _ensure_rsa_ciphertext(value: Any, field_name: str) -> str:
    text = str(value or "").strip()
    if not text.startswith("__RSA__") or len(text) < 24:
        raise ZzuNativeError(1, f"{field_name} 必须使用统一认证公钥在客户端加密", kind="invalid_input")
    return text


def _ensure_sm2_hex(value: Any, field_name: str) -> str:
    text = str(value or "").strip().lower()
    if len(text) < 194 or (len(text) % 2) != 0:
        raise ZzuNativeError(1, f"{field_name} 必须为客户端 SM2 密文", kind="invalid_input")
    try:
        bytes.fromhex(text)
    except ValueError as exc:
        raise ZzuNativeError(1, f"{field_name} 不是有效的十六进制密文", kind="invalid_input") from exc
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


class ZzuEcardUpstream:
    """Direct HTTP client forwarding client-side SM2-encrypted Ecard payments without plaintext."""

    def __init__(self, base_url: str = ECARD_URL) -> None:
        self._base_url = base_url.rstrip("/")

    def exchange_access_token(self, cas_user_token: str) -> str:
        open_url = (
            f"{self._base_url}/auth/host/open?"
            + urllib.parse.urlencode({"host": "11", "org": "2", "token": cas_user_token})
        )
        req = urllib.request.Request(open_url, method="GET")
        location = ""
        try:
            with _NO_REDIRECT_OPENER.open(req, timeout=12) as resp:
                if 300 <= resp.status < 400:
                    location = str(resp.headers.get("Location") or "").strip()
        except urllib.error.HTTPError as err:
            with err:
                if 300 <= err.code < 400:
                    location = str(err.headers.get("Location") or "").strip()
                else:
                    raise ZzuNativeError(3, f"校园卡认证跳转失败 (HTTP {err.code})", kind="http") from err
        except Exception as exc:
            raise ZzuNativeError(4, f"校园卡认证网络异常: {exc}", kind="transport") from exc

        if not location:
            raise ZzuNativeError(4, "校园卡响应缺少 Location 跳转头", kind="decode")

        redirect_url = urllib.parse.urljoin(open_url, location)
        tid_list = urllib.parse.parse_qs(urllib.parse.urlparse(redirect_url).query).get("tid")
        tid = tid_list[0].strip() if tid_list else ""
        if not tid:
            raise ZzuNativeError(4, "校园卡重定向缺少 tid", kind="decode")

        data = self._ecard_post_json(
            f"{self._base_url}/auth/getToken",
            json_body={"tid": tid},
        )
        result_data = self._require_ecard_success(data)
        if not isinstance(result_data, dict):
            raise ZzuNativeError(4, "校园卡令牌响应格式无效", kind="decode")
        access_token = str(result_data.get("accessToken") or "").strip()
        if not access_token:
            raise ZzuNativeError(4, "校园卡 accessToken 为空", kind="decode")
        return access_token

    def get_pay_challenge(self, access_token: str) -> dict[str, Any]:
        enc_resp = self._ecard_post_json(
            f"{self._base_url}/auth/getEncrypt",
            headers={"Authorization": access_token},
            json_body={"protocolVersion": 2},
        )
        enc_data = self._require_ecard_success(enc_resp)
        if not isinstance(enc_data, dict):
            raise ZzuNativeError(4, "校园卡加密配置响应无效", kind="decode")

        raw_id = enc_data.get("id")
        if isinstance(raw_id, bool) or raw_id is None or str(raw_id).strip() == "":
            raise ZzuNativeError(4, "校园卡加密配置缺少有效的 id", kind="decode")
        encrypt_id = str(raw_id)
        sm2_public_key = str(enc_data.get("publicKey") or "").strip()
        if not sm2_public_key:
            raise ZzuNativeError(4, "校园卡加密配置缺少 SM2 公钥", kind="decode")

        dt_str = datetime.now(_SHANGHAI_TZ).strftime("%Y-%m-%d %H:%M:%S")
        tx_resp = self._ecard_post_json(
            f"{self._base_url}/consume/transaction",
            headers={"Authorization": access_token},
            json_body={"datetime": dt_str},
        )
        tx_id = self._require_ecard_success(tx_resp)
        if not isinstance(tx_id, str) or not tx_id.strip():
            raise ZzuNativeError(4, "扣款交易号为空", kind="decode")

        return {
            "encryptId": encrypt_id,
            "sm2PublicKey": sm2_public_key,
            "transactionId": tx_id.strip(),
            "timestampMs": int(time.time() * 1000),
        }

    def submit_encrypted_pay(
        self,
        access_token: str,
        encrypt_id: str,
        transaction_id: str,
        enc_params: str,
        enc_sm4_key: str,
    ) -> dict[str, Any]:
        clean_id = str(encrypt_id or "").strip()
        clean_tx = str(transaction_id or "").strip()
        if not clean_id or not clean_tx:
            raise ZzuNativeError(1, "缺少加密会话标识或交易号", kind="invalid_input")
        params_hex = _ensure_sm2_hex(enc_params, "params")
        sm4_hex = _ensure_sm2_hex(enc_sm4_key, "sm4Key")

        try:
            raw_resp = self._ecard_post_json(
                f"{self._base_url}/utilities/pay",
                headers={
                    "Authorization": access_token,
                    "transactionId": clean_tx,
                },
                json_body={
                    "id": clean_id,
                    "params": params_hex,
                    "sm4Key": sm4_hex,
                },
            )
            return {
                "ok": True,
                "rawResponse": raw_resp,
            }
        except ZzuNativeError as exc:
            classification = "rejected" if exc.is_rejected else "unconfirmed"
            return {
                "ok": False,
                "classification": classification,
                "status": exc.status,
                "message": exc.message,
            }

    def _ecard_post_json(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json_body: dict[str, Any],
    ) -> dict[str, Any]:
        req_headers = {"Content-Type": "application/json"}
        if headers:
            req_headers.update(headers)
        data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers=req_headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw_text = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as err:
            with err:
                raw_err = err.read().decode("utf-8", errors="replace")
            msg = _extract_error_message(raw_err, f"HTTP {err.code}")
            raise ZzuNativeError(3, f"校园卡请求失败 ({msg})", kind="http") from err
        except TimeoutError as exc:
            raise ZzuNativeError(12, "连接校园卡服务超时", kind="timeout") from exc
        except Exception as exc:
            raise ZzuNativeError(4, f"校园卡网络异常: {exc}", kind="transport") from exc

        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ZzuNativeError(4, "校园卡响应不是有效的 JSON", kind="decode") from exc
        if not isinstance(parsed, dict):
            raise ZzuNativeError(4, "校园卡响应结构无效", kind="decode")
        return parsed

    def _require_ecard_success(self, payload: dict[str, Any]) -> Any:
        success = payload.get("success")
        if success is True:
            return payload.get("resultData")
        if success is False:
            msg = _extract_error_message(json.dumps(payload, ensure_ascii=False), "校园卡业务处理失败")
            raise ZzuNativeError(6, msg, kind="remote")
        raise ZzuNativeError(4, "校园卡响应缺少有效的 success 字段", kind="decode")
