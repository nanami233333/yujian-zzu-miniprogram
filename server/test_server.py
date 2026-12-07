"""Unit and integration tests for 遇见郑大 backend proxy server."""

from __future__ import annotations

import base64
import json
import secrets
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from typing import Any

from app import BackendService, create_http_handler, location_parent_from_path, normalize_timetable
from cas_proxy import _ensure_sm2_hex
from zzu_native import LibZzuLibrary, ZzuNativeError

_TEST_CAS_PEM = """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtRlvyHKvdgJYgTkemXtT
BQnVyLs8P7LBVKZcrq05UVb+kygoLg6migOVCK8Xy8sKSncinPr/Hg0Kj1djz3mW
mnU0aXn5iSoaoy8kZXxcxetwnyRkLaO+69VMw1BbL4JXxLaT4X3PS4nLQJ0a7Rtd
aECcGBD+nnHCutMCmo108Nscm7A1KJ+mRcaUBQhpJb7+b2qHD2tenjG0zvYVW0Cm
8EJ5l6LVbySH5UyJI0TLtl7GP2zQgVy33itGGHkIQ9fCLIYYH5bQfj65zHGskQ4K
IqgK3ih4fZ8dX63pqeKDT3ZT8ehOnRskAAYyLf+UOxHxu4TDV8ciMM5kUz8+btQA
RQIDAQAB
-----END PUBLIC KEY-----"""


def _parse_spki_n_e(pem: str) -> tuple[int, int]:
    b64 = "".join(line for line in pem.splitlines() if "-----" not in line)
    der = base64.b64decode(b64)

    def read_tlv(buf: bytes, idx: int) -> tuple[int, int, int]:
        tag = buf[idx]
        idx += 1
        length = buf[idx]
        idx += 1
        if length & 0x80:
            n_bytes = length & 0x7F
            length = int.from_bytes(buf[idx : idx + n_bytes], "big")
            idx += n_bytes
        return tag, idx, idx + length

    _, spki_s, _ = read_tlv(der, 0)
    _, _, alg_e = read_tlv(der, spki_s)
    _, bs_s, _ = read_tlv(der, alg_e)
    _, rsa_s, _ = read_tlv(der, bs_s + 1)
    _, n_s, n_e = read_tlv(der, rsa_s)
    _, e_s, e_e = read_tlv(der, n_e)
    return int.from_bytes(der[n_s:n_e], "big"), int.from_bytes(der[e_s:e_e], "big")


def _rsa_encrypt_pkcs1(pem: str, text: str) -> str:
    n, e = _parse_spki_n_e(pem)
    k = (n.bit_length() + 7) // 8
    msg = text.encode("utf-8")
    ps_len = k - len(msg) - 3
    ps = bytearray()
    while len(ps) < ps_len:
        b = secrets.randbelow(255) + 1
        ps.append(b)
    em = b"\x00\x02" + bytes(ps) + b"\x00" + msg
    c = pow(int.from_bytes(em, "big"), e, n).to_bytes(k, "big")
    return "__RSA__" + base64.b64encode(c).decode("ascii")


class _MockSubClient:
    def __init__(self, handler_map: dict[str, Any]) -> None:
        self._map = handler_map

    def call(self, method: str, params: dict[str, Any] | None = None) -> Any:
        val = self._map[method]
        return val(params or {}) if callable(val) else val

    def close(self) -> None:
        pass


class _MockCasClient:
    def __init__(self, require_mfa: bool = False) -> None:
        self.require_mfa = require_mfa
        self.authenticated = False
        self.mfa_verified = False
        self.has_tokens = False

    def call(self, method: str, params: dict[str, Any] | None = None) -> Any:
        p = params or {}
        if method == "login":
            if self.has_tokens:
                self.authenticated = True
                return None
            if self.require_mfa and not self.mfa_verified:
                raise ZzuNativeError(5, "需要完成 MFA 验证", kind="mfa_required")
            self.authenticated = True
            return None
        if method == "detect_mfa":
            return {
                "isRequired": self.require_mfa,
                "canUseSms": True,
                "isVerified": self.mfa_verified,
            }
        if method == "prepare_sms":
            return {"securePhone": "138****5678"}
        if method == "send_sms":
            return {"securePhone": "138****5678"}
        if method == "verify_sms":
            if p.get("code") == "123456":
                self.mfa_verified = True
                return None
            raise ZzuNativeError(5, "验证码错误", kind="authentication")
        if method == "set_device_trust":
            return None
        if method == "is_logged_in":
            return self.authenticated
        if method == "user_info":
            return {
                "uid": "202300010001",
                "name": "郑大同学",
                "identityTypeName": "本科生",
                "organizationName": "计算机与人工智能学院",
            }
        if method == "tokens":
            return {"userToken": "UT-MOCK-TOKEN", "refreshToken": "RT-MOCK-TOKEN"}
        if method == "user_token":
            return "UT-MOCK-TOKEN"
        if method == "set_tokens":
            self.has_tokens = True
            return None
        if method == "service_sso_url":
            return f"https://cas.s.zzu.edu.cn/login?service={p.get('service', '')}"
        if method == "logout":
            self.authenticated = False
            return None
        raise KeyError(method)

    def create_eas(self) -> _MockSubClient:
        return _MockSubClient(
            {
                "is_logged_in": True,
                "login": None,
                "semesters": [
                    {
                        "id": 101,
                        "nameZh": "2025-2026-2",
                        "schoolYear": "2025-2026",
                        "season": "spring",
                        "startDate": "2026-02-23",
                        "endDate": "2026-07-05",
                    }
                ],
                "current_semester": {
                    "id": 101,
                    "nameZh": "2025-2026-2",
                    "schoolYear": "2025-2026",
                    "season": "spring",
                    "startDate": "2026-02-23",
                    "endDate": "2026-07-05",
                    "isCurrent": True,
                },
                "timetable": {
                    "semester": {
                        "id": 101,
                        "nameZh": "2025-2026-2",
                        "startDate": "2026-02-23",
                    },
                    "classes": [
                        {
                            "id": 1,
                            "origin": "regular",
                            "course": {"nameZh": "数据结构与算法"},
                        }
                    ],
                    "sessions": [
                        {
                            "classId": 1,
                            "weekIndex": 1,
                            "date": "2026-02-23",
                            "weekday": 1,
                            "startTime": "2026-02-23T08:00:00+08:00",
                            "endTime": "2026-02-23T09:40:00+08:00",
                            "startUnit": 1,
                            "endUnit": 2,
                            "teachers": [{"nameZh": "李明"}],
                            "room": {"nameZh": "北核心 2-301"},
                        },
                        {
                            "classId": 1,
                            "weekIndex": 2,
                            "date": "2026-03-02",
                            "weekday": 1,
                            "startTime": "2026-03-02T08:00:00+08:00",
                            "endTime": "2026-03-02T09:40:00+08:00",
                            "startUnit": 1,
                            "endUnit": 2,
                            "teachers": [{"nameZh": "李明"}],
                            "room": {"nameZh": "北核心 2-301"},
                        },
                    ],
                },
            }
        )

    def create_ecard(self) -> _MockSubClient:
        def recharge(params: dict[str, Any]) -> Any:
            if params.get("paymentPassword") == "000000":
                raise ZzuNativeError(6, "支付密码不正确", kind="remote")
            if params.get("room") == "timeout-room":
                raise ZzuNativeError(12, "请求上游超时", kind="timeout")
            return {"orderId": "ECARD-ORDER-1"}

        return _MockSubClient(
            {
                "is_logged_in": True,
                "login": None,
                "balance": "68.50",
                "locations": lambda p: [{"id": "n1", "name": f"节点({p.get('parent', '')})"}],
                "remaining_energy": 32.4,
                "recharge_energy": recharge,
            }
        )

    def close(self) -> None:
        pass


class _MockRuntime:
    def __init__(self, require_mfa: bool = False) -> None:
        self.require_mfa = require_mfa

    def create_cas(self, _cfg: dict[str, Any]) -> _MockCasClient:
        return _MockCasClient(require_mfa=self.require_mfa)


class _MockCasUpstream:
    def __init__(self, require_mfa: bool = True) -> None:
        self.require_mfa = require_mfa

    def get_public_key(self) -> str:
        return _TEST_CAS_PEM

    def detect_mfa(self, enc_u: str, enc_p: str, _device_id: str) -> dict[str, Any]:
        assert enc_u.startswith("__RSA__") and enc_p.startswith("__RSA__")
        return {"state": "mock-mfa-state", "need": self.require_mfa, "canUseSms": True}

    def init_sms(self, _state: str) -> dict[str, Any]:
        return {"gid": "mock-gid", "securePhone": "138****5678", "attestUrl": "https://cas.s.zzu.edu.cn/attest"}

    def send_sms(self, _attest_url: str, _gid: str) -> None:
        return None

    def verify_sms(self, _attest_url: str, _gid: str, code: str) -> None:
        if code != "123456":
            raise ZzuNativeError(5, "短信验证码错误", kind="mfa_verification_failed")

    def password_login(self, enc_u: str, enc_p: str, _device_id: str, _mfa_state: str) -> dict[str, str]:
        assert enc_u.startswith("__RSA__") and enc_p.startswith("__RSA__")
        return {"userToken": "UT-MOCK-TOKEN", "refreshToken": "RT-MOCK-TOKEN"}


class _MockEcardUpstream:
    def __init__(self) -> None:
        self.tx_counter = 0

    def exchange_access_token(self, cas_user_token: str) -> str:
        assert cas_user_token == "UT-MOCK-TOKEN"
        return "ECARD-ACCESS-TOKEN"

    def get_pay_challenge(self, access_token: str) -> dict[str, Any]:
        assert access_token == "ECARD-ACCESS-TOKEN"
        self.tx_counter += 1
        return {
            "encryptId": "enc-id-1",
            "sm2PublicKey": "04" + "11" * 64,
            "transactionId": f"tx-{self.tx_counter}",
            "timestampMs": 1765090000000,
        }

    def submit_encrypted_pay(
        self,
        access_token: str,
        encrypt_id: str,
        transaction_id: str,
        enc_params: str,
        enc_sm4_key: str,
    ) -> dict[str, Any]:
        assert access_token == "ECARD-ACCESS-TOKEN"
        _ensure_sm2_hex(enc_params, "params")
        _ensure_sm2_hex(enc_sm4_key, "sm4Key")
        if transaction_id == "tx-timeout":
            return {"ok": False, "classification": "unconfirmed", "status": 12, "message": "请求上游超时"}
        return {"ok": True, "rawResponse": {"success": True, "resultData": {"orderId": encrypt_id}}}


class NativeLibraryTests(unittest.TestCase):
    def test_native_c_abi_and_helpers(self) -> None:
        lib = LibZzuLibrary()
        self.assertEqual(lib.abi_version() >> 16, 2)
        self.assertTrue(len(lib.version()) > 0)
        rt = lib.create_runtime({})
        try:
            cas = rt.create_cas(
                {
                    "account": "202300010001",
                    "password": "dummy-password",
                    "deviceId": "test-device-id",
                }
            )
            self.assertFalse(cas.call("is_logged_in"))
            cas.close()
        finally:
            rt.close()

        parsed = lib.room_id_parse("1-2--3-4")
        self.assertIsNotNone(parsed)


class DomainHelpersTests(unittest.TestCase):
    def test_location_parent_path(self) -> None:
        self.assertEqual(location_parent_from_path([]), "")
        self.assertEqual(location_parent_from_path([{"id": "c1"}]), "c1")
        self.assertEqual(location_parent_from_path([{"id": "c1"}, {"id": "b2"}]), "c1-b2")
        self.assertEqual(
            location_parent_from_path([{"id": "c1"}, {"id": "b2"}, {"id": "f3"}]),
            "c1-b2--f3",
        )

    def test_normalize_timetable(self) -> None:
        data = normalize_timetable(
            {
                "semester": {"id": 1, "nameZh": "2026-2027-1", "startDate": "2026-09-07"},
                "sessions": [
                    {
                        "title": "高等数学",
                        "teacher": "张老师",
                        "location": "中2-101",
                        "day": 2,
                        "startPeriod": 3,
                        "endPeriod": 4,
                        "startTime": "10:10",
                        "endTime": "11:50",
                        "weeks": [1, 3],
                    }
                ],
            }
        )
        self.assertEqual(data["semester"]["number"], "1")
        self.assertEqual(len(data["entries"]), 2)
        self.assertEqual(data["entries"][0]["date"], "2026-09-08")
        self.assertEqual(data["entries"][1]["date"], "2026-09-22")


class CryptoHelpersTests(unittest.TestCase):
    def test_sm2_hex_validator_and_rsa_encrypt(self) -> None:
        cipher = _rsa_encrypt_pkcs1(_TEST_CAS_PEM, "202300010001")
        self.assertTrue(cipher.startswith("__RSA__"))
        valid_hex = "ab" * 100
        self.assertEqual(_ensure_sm2_hex(valid_hex, "params"), valid_hex)
        with self.assertRaises(ZzuNativeError):
            _ensure_sm2_hex("plaintext", "params")
        with self.assertRaises(ZzuNativeError):
            _ensure_sm2_hex("zz" * 100, "params")


class HttpProxyIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.rt = _MockRuntime(require_mfa=True)
        self.upstream = _MockCasUpstream(require_mfa=True)
        self.ecard_upstream = _MockEcardUpstream()
        self.service = BackendService(
            runtime_factory=lambda: self.rt,
            cas_upstream=self.upstream,  # type: ignore[arg-type]
            ecard_upstream=self.ecard_upstream,  # type: ignore[arg-type]
        )
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), create_http_handler(self.service))
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def _req(self, method: str, path: str, body: dict[str, Any] | None = None, sid: str = "") -> tuple[int, dict[str, Any]]:
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"}
        if sid:
            headers["X-Session-Id"] = sid
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            with err:
                return err.code, json.loads(err.read().decode("utf-8"))

    def test_mfa_login_home_eas_ecard_and_error_classification(self) -> None:
        code, health = self._req("GET", "/health")
        self.assertEqual(code, 200)
        self.assertTrue(health["ok"])

        code, bad_plain = self._req("POST", "/api/v1/auth/login", {"username": "202300010001", "password": "secret"})
        self.assertEqual(code, 400)

        code, key_res = self._req("GET", "/api/v1/auth/cas-public-key")
        self.assertEqual(code, 200)
        cas_pem = key_res["publicKey"]

        code, login_res = self._req(
            "POST",
            "/api/v1/auth/login",
            {
                "accountHint": "202300010001",
                "detectUsername": _rsa_encrypt_pkcs1(cas_pem, "202300010001"),
                "detectPassword": _rsa_encrypt_pkcs1(cas_pem, "secret"),
                "loginUsername": _rsa_encrypt_pkcs1(cas_pem, "202300010001"),
                "loginPassword": _rsa_encrypt_pkcs1(cas_pem, "secret"),
            },
        )
        self.assertEqual(code, 200)
        self.assertEqual(login_res["status"], "mfa_required")
        sid = login_res["sessionId"]

        code, sms_res = self._req("POST", "/api/v1/auth/mfa/send-sms", {"sessionId": sid})
        self.assertEqual(code, 200)
        self.assertTrue(sms_res["ok"])

        code, auth_res = self._req("POST", "/api/v1/auth/mfa/verify-sms", {"sessionId": sid, "code": "123456"})
        self.assertEqual(code, 200)
        self.assertEqual(auth_res["status"], "authenticated")
        self.assertEqual(auth_res["userInfo"]["name"], "郑大同学")

        code, summary = self._req("GET", "/api/v1/home/summary", sid=sid)
        self.assertEqual(code, 200)
        self.assertEqual(summary["balance"], "68.50")
        self.assertEqual(len(summary["timetable"]["entries"]), 2)
        self.assertEqual(summary["timetable"]["entries"][0]["title"], "数据结构与算法")

        code, plain_pay_reject = self._req(
            "POST",
            "/api/v1/ecard/recharge",
            {"room": "c1-b2--f3-r4", "amount": 50, "paymentPassword": "000000"},
            sid=sid,
        )
        self.assertEqual(code, 400)

        code, ch = self._req("POST", "/api/v1/ecard/pay-challenge", {}, sid=sid)
        self.assertEqual(code, 200)
        self.assertEqual(ch["encryptId"], "enc-id-1")

        code, pay_ok = self._req(
            "POST",
            "/api/v1/ecard/recharge",
            {
                "encryptId": ch["encryptId"],
                "transactionId": ch["transactionId"],
                "params": "aa" * 120,
                "sm4Key": "bb" * 112,
            },
            sid=sid,
        )
        self.assertEqual(code, 200)
        self.assertTrue(pay_ok["ok"])
        self.assertTrue(pay_ok["rawResponse"]["success"])

        code, unconfirmed = self._req(
            "POST",
            "/api/v1/ecard/recharge",
            {
                "encryptId": ch["encryptId"],
                "transactionId": "tx-timeout",
                "params": "aa" * 120,
                "sm4Key": "bb" * 112,
            },
            sid=sid,
        )
        self.assertEqual(code, 200)
        self.assertFalse(unconfirmed["ok"])
        self.assertEqual(unconfirmed["classification"], "unconfirmed")

        code, link = self._req(
            "POST",
            "/api/v1/services/link",
            {"serviceId": "library-portal"},
            sid=sid,
        )
        self.assertEqual(code, 200)
        self.assertEqual(link["ssoUrl"], "https://cas.s.zzu.edu.cn/login?service=library")


if __name__ == "__main__":
    unittest.main()
