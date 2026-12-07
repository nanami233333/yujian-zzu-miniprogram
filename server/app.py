#!/usr/bin/env python3
"""Standalone HTTP API proxy server for 遇见郑大 WeChat Mini Program."""

from __future__ import annotations

import hmac
import json
import os
import re
import secrets
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable
from urllib.parse import urlparse

from cas_proxy import ZzuCasUpstream, ZzuEcardUpstream
from zzu_native import LibZzuLibrary, ZzuNativeError

SESSION_TTL_SECONDS = int(os.environ.get("ZZU_SESSION_TTL", "7200"))

SSO_SERVICE_MAP: dict[str, dict[str, Any]] = {
    "library-portal": {"title": "图书馆门户", "sso": "library", "category": "图书馆"},
    "library-space": {"title": "空间预约", "sso": "library_reservation", "category": "图书馆"},
    "ecard-home": {"title": "一卡通中心", "sso": "ecard", "category": "学生事务"},
    "campus-mail": {"title": "郑大邮箱", "sso": "email", "category": "学生事务"},
    "leave-system": {"title": "请假系统", "sso": "leave", "category": "学生事务"},
    "president-mailbox": {"title": "校长信箱", "sso": "president_mailbox", "category": "学生事务"},
    "eas-student-status": {
        "title": "学籍信息",
        "sso": {"undergrad_eas": "student_status"},
        "category": "学籍与培养",
    },
    "eas-training-plan": {
        "title": "培养方案",
        "sso": {"undergrad_eas": "program_completion"},
        "category": "学籍与培养",
    },
    "eas-academic-warning": {
        "title": "学业预警",
        "sso": {"undergrad_eas": "academic_warnings"},
        "category": "学籍与培养",
    },
    "eas-exam": {
        "title": "考试安排",
        "sso": {"undergrad_eas": "exams"},
        "category": "考试与成绩",
    },
    "eas-grade": {
        "title": "成绩查询",
        "sso": {"undergrad_eas": "grades"},
        "category": "考试与成绩",
    },
    "eas-timetable": {
        "title": "本科课表",
        "sso": {"undergrad_eas": "timetable"},
        "category": "课表与教室",
    },
    "eas-all-courses": {
        "title": "全校开课",
        "sso": {"undergrad_eas": "course_offerings"},
        "category": "课表与教室",
    },
    "eas-calendar": {
        "title": "校历",
        "sso": {"undergrad_eas": "school_calendar"},
        "category": "课表与教室",
    },
    "eas-free-room": {
        "title": "空闲教室",
        "sso": {"undergrad_eas": "available_classrooms"},
        "category": "课表与教室",
    },
    "eas-room-schedule": {
        "title": "教室课表",
        "sso": {"undergrad_eas": "classroom_timetable"},
        "category": "课表与教室",
    },
}


def location_parent_from_path(path: list[dict[str, Any]]) -> str:
    """Compute ZZU ecard hierarchical parent parameter from selected nodes."""
    if not path:
        return ""
    ids = [str(node.get("id") or node.get("code") or "") for node in path]
    if len(path) == 1:
        return ids[0]
    if len(path) == 2:
        return f"{ids[0]}-{ids[1]}"
    return f"{ids[0]}-{ids[1]}--{ids[2]}"


def classify_ecard_error(exc: ZzuNativeError) -> str:
    return "rejected" if exc.is_rejected else "unconfirmed"


def _parse_period_time(value: Any, fallback_h: int = 8, fallback_m: int = 0) -> tuple[int, int]:
    if isinstance(value, str):
        # Supports 'HH:mm' or ISO 'YYYY-MM-DDTHH:mm:ss+08:00'
        time_part = value.split("T", 1)[1] if "T" in value else value
        parts = time_part.split(":", 2)
        if len(parts) >= 2:
            try:
                return int(parts[0]), int(parts[1])
            except ValueError:
                pass
    if isinstance(value, dict):
        return int(value.get("hour", fallback_h)), int(value.get("minute", fallback_m))
    return fallback_h, fallback_m


def _infer_semester_number(name_zh: str, season: str = "", fallback_idx: int = 1) -> str:
    match = re.search(r"-(\d+)$", name_zh.strip())
    if match:
        return match.group(1)
    combined = f"{name_zh}{season}"
    if "春" in combined or "下" in combined or "二" in combined or "spring" in combined.lower():
        return "2"
    if "夏" in combined or "三" in combined or "summer" in combined.lower():
        return "3"
    return str(fallback_idx)


def normalize_semester(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    name_zh = str(raw.get("nameZh") or raw.get("name") or raw.get("code") or "")
    school_year = str(raw.get("schoolYear") or "")
    if not school_year:
        m = re.match(r"(\d{4}-\d{4})", name_zh)
        school_year = m.group(1) if m else ""
    season = str(raw.get("season") or "")
    number = str(raw.get("number") or _infer_semester_number(name_zh, season))
    start_date = str(raw.get("startDate") or raw.get("start") or "")
    end_date = str(raw.get("endDate") or raw.get("end") or "")
    week_start_sun = bool(raw.get("weekStartOnSunday", False))
    week_indices = raw.get("weekIndices")
    if not isinstance(week_indices, list) or not week_indices:
        week_indices = list(range(1, int(raw.get("totalWeeks") or 20) + 1))
    return {
        "id": raw.get("id"),
        "code": raw.get("code") or name_zh,
        "nameZh": name_zh,
        "schoolYear": school_year,
        "season": season,
        "number": number,
        "startDate": start_date,
        "endDate": end_date,
        "weekStartOnSunday": week_start_sun,
        "weekIndices": [int(w) for w in week_indices],
        "isCurrent": bool(raw.get("isCurrent", raw.get("current", False))),
    }


def _compute_entry_date(start_date: str, week_index: int, day_of_week: int) -> str:
    if not start_date:
        return ""
    try:
        base = datetime.strptime(start_date[:10], "%Y-%m-%d").date()
        delta = (max(1, week_index) - 1) * 7 + (max(1, day_of_week) - 1)
        return (base + timedelta(days=delta)).isoformat()
    except ValueError:
        return ""


def _extract_teacher_names(teachers: Any) -> str:
    if isinstance(teachers, str):
        return teachers or "任课教师待定"
    if isinstance(teachers, list):
        names = [
            str(t.get("nameZh") or t.get("name") or "").strip()
            for t in teachers
            if isinstance(t, dict)
        ]
        names = [n for n in names if n]
        if names:
            return "、".join(names)
    return "任课教师待定"


def _extract_location(item: dict[str, Any]) -> str:
    room = item.get("room")
    if isinstance(room, dict):
        name = str(room.get("nameZh") or room.get("name") or "").strip()
        if name:
            return name
    elif isinstance(room, str) and room.strip():
        return room.strip()
    custom = str(item.get("customPlace") or item.get("location") or item.get("classroom") or "").strip()
    return custom or "地点待定"


def normalize_timetable(raw: Any, semester: dict[str, Any] | None = None) -> dict[str, Any]:
    """Normalize libzzu Timetable JSON (classes + sessions or flat sessions) into Mini Program schema."""
    if not isinstance(raw, dict):
        return {"semester": semester or {}, "entries": []}

    sem = normalize_semester(raw.get("semester")) if raw.get("semester") else (semester or {})
    start_date = sem.get("startDate") or ""

    class_by_id: dict[Any, dict[str, Any]] = {}
    for cls in raw.get("classes") or []:
        if isinstance(cls, dict) and cls.get("id") is not None:
            class_by_id[cls["id"]] = cls

    entries: list[dict[str, Any]] = []
    raw_sessions = raw.get("sessions") or raw.get("entries") or raw.get("courses") or []
    for idx, item in enumerate(raw_sessions):
        if not isinstance(item, dict):
            continue

        tc = class_by_id.get(item.get("classId"), {})
        course_obj = tc.get("course") if isinstance(tc.get("course"), dict) else {}
        base_title = str(
            course_obj.get("nameZh")
            or item.get("title")
            or item.get("courseName")
            or item.get("name")
            or "未命名课程"
        )
        exp_obj = item.get("experimentProject")
        if isinstance(exp_obj, dict) and exp_obj.get("nameZh") and exp_obj.get("nameZh") != base_title:
            title = f"{base_title} - {exp_obj['nameZh']}"
        else:
            title = base_title

        teacher = _extract_teacher_names(item.get("teachers") or item.get("teacher") or tc.get("teachers"))
        location = _extract_location(item)

        day = int(item.get("weekday") or item.get("day") or item.get("dayOfWeek") or 1)
        start_period = int(item.get("startUnit") or item.get("startPeriod") or item.get("period") or 1)
        end_period = int(item.get("endUnit") or item.get("endPeriod") or start_period)
        period_span = int(item.get("periodSpan") or item.get("periods") or max(1, end_period - start_period + 1))

        if "startHour" in item and "startMinute" in item:
            sh, sm = int(item["startHour"]), int(item["startMinute"])
        else:
            sh, sm = _parse_period_time(item.get("startTime"), 8, 0)

        if "endHour" in item and "endMinute" in item:
            eh, em = int(item["endHour"]), int(item["endMinute"])
        else:
            eh, em = _parse_period_time(item.get("endTime"), sh + 1, 40)

        weeks = item.get("weeks") or item.get("weekIndices")
        if not isinstance(weeks, list) or not weeks:
            week_val = int(item.get("weekIndex") or item.get("week") or 1)
            weeks = [week_val]

        is_exp = (
            bool(item.get("isExperiment"))
            or item.get("kind") == "experiment"
            or tc.get("origin") == "standalone_experiment"
        )

        for week_num in weeks:
            w = int(week_num)
            date_str = str(item.get("date") or _compute_entry_date(start_date, w, day))
            entries.append(
                {
                    "id": f"{idx}-{w}-{day}-{start_period}",
                    "week": w,
                    "day": day,
                    "date": date_str[:10] if date_str else "",
                    "startPeriod": start_period,
                    "periodSpan": period_span,
                    "startHour": sh,
                    "startMinute": sm,
                    "endHour": eh,
                    "endMinute": em,
                    "title": title,
                    "teacher": teacher,
                    "location": location,
                    "isExperiment": is_exp,
                }
            )

    return {"semester": sem, "entries": entries}


@dataclass
class SessionRecord:
    session_id: str
    cas: Any
    device_id: str
    username: str = ""
    user_info: dict[str, Any] = field(default_factory=dict)
    mfa_state: dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)
    last_used_at: float = field(default_factory=time.time)
    lock: threading.Lock = field(default_factory=threading.Lock)
    _eas: Any = None
    _ecard: Any = None
    _mail: Any = None
    _ecard_token: str = ""
    _ecard_cas_token: str = ""
    _ecard_obtained_at: float = 0.0

    def touch(self) -> None:
        self.last_used_at = time.time()

    def get_eas(self) -> Any:
        if self.cas is None:
            raise ZzuNativeError(5, "尚未完成登录验证", kind="authentication")
        if self._eas is None:
            self._eas = self.cas.create_eas()
            if not self._eas.call("is_logged_in"):
                self._eas.call("login")
        return self._eas

    def get_ecard(self) -> Any:
        if self.cas is None:
            raise ZzuNativeError(5, "尚未完成登录验证", kind="authentication")
        if self._ecard is None:
            self._ecard = self.cas.create_ecard()
            if not self._ecard.call("is_logged_in"):
                self._ecard.call("login")
        return self._ecard

    def close(self) -> None:
        for client in (self._eas, self._ecard, self._mail, self.cas):
            if client is not None and hasattr(client, "close"):
                try:
                    client.close()
                except Exception:
                    pass
        self._eas = None
        self._ecard = None
        self._mail = None
        self.cas = None


class BackendService:
    """Core service layer backing the HTTP API."""

    def __init__(
        self,
        library: LibZzuLibrary | None = None,
        runtime_factory: Callable[[], Any] | None = None,
        cas_upstream: ZzuCasUpstream | None = None,
        ecard_upstream: ZzuEcardUpstream | None = None,
    ) -> None:
        self._library = library
        self._runtime_factory = runtime_factory
        self._cas_upstream = cas_upstream or ZzuCasUpstream()
        self._ecard_upstream = ecard_upstream or ZzuEcardUpstream()
        self._runtime: Any = None
        self._sessions: dict[str, SessionRecord] = {}
        self._lock = threading.Lock()

    def _ensure_runtime(self) -> Any:
        if self._runtime is not None:
            return self._runtime
        if self._runtime_factory is not None:
            self._runtime = self._runtime_factory()
            return self._runtime
        if self._library is None:
            self._library = LibZzuLibrary()
        self._runtime = self._library.create_runtime({})
        return self._runtime

    def health(self) -> dict[str, Any]:
        info: dict[str, Any] = {
            "ok": True,
            "service": "遇见郑大校园代理服务",
            "version": "1.0.0",
        }
        try:
            if self._library is None and self._runtime_factory is None:
                self._library = LibZzuLibrary()
            if self._library is not None:
                info["nativeLoaded"] = True
                info["abiVersion"] = self._library.abi_version() >> 16
                info["libzzuVersion"] = self._library.version()
            else:
                info["nativeLoaded"] = True
                info["abiVersion"] = 2
                info["libzzuVersion"] = "custom-runtime"
        except Exception as exc:
            info["nativeLoaded"] = False
            info["nativeError"] = str(exc)
        return info

    def _cleanup_expired_locked(self) -> None:
        now = time.time()
        expired = [
            sid
            for sid, rec in self._sessions.items()
            if now - rec.last_used_at > SESSION_TTL_SECONDS
        ]
        for sid in expired:
            rec = self._sessions.pop(sid, None)
            if rec is not None:
                rec.close()

    def _new_session(self, cas: Any, device_id: str, username: str = "") -> SessionRecord:
        sid = secrets.token_urlsafe(24)
        rec = SessionRecord(session_id=sid, cas=cas, device_id=device_id, username=username)
        with self._lock:
            self._cleanup_expired_locked()
            self._sessions[sid] = rec
        return rec

    def get_session(self, session_id: str) -> SessionRecord:
        if not session_id:
            raise ZzuNativeError(5, "Missing X-Session-Id header", kind="authentication")
        with self._lock:
            self._cleanup_expired_locked()
            rec = self._sessions.get(session_id)
        if rec is None:
            raise ZzuNativeError(5, "会话已过期，请重新登录", kind="authentication")
        rec.touch()
        return rec

    def cas_public_key(self) -> dict[str, str]:
        return {"publicKey": self._cas_upstream.get_public_key()}

    def _get_ecard_access_token(self, rec: SessionRecord) -> str:
        if rec.cas is None:
            raise ZzuNativeError(5, "尚未完成登录验证", kind="authentication")
        cas_token = str(rec.cas.call("user_token") or "")
        now = time.time()
        if (
            rec._ecard_token
            and rec._ecard_cas_token == cas_token
            and (now - rec._ecard_obtained_at) < 2700
        ):
            return rec._ecard_token
        access_token = self._ecard_upstream.exchange_access_token(cas_token)
        rec._ecard_token = access_token
        rec._ecard_cas_token = cas_token
        rec._ecard_obtained_at = now
        return access_token

    def ecard_pay_challenge(self, session_id: str) -> dict[str, Any]:
        rec = self.get_session(session_id)
        with rec.lock:
            token = self._get_ecard_access_token(rec)
            return self._ecard_upstream.get_pay_challenge(token)

    def _activate_cas_with_tokens(self, rec: SessionRecord, tokens: dict[str, str]) -> None:
        rt = self._ensure_runtime()
        cas = rt.create_cas({"account": rec.username, "password": "", "deviceId": rec.device_id})
        try:
            cas.call("set_tokens", tokens)
            cas.call("login")
        except Exception:
            cas.close()
            raise
        rec.cas = cas

    def _finish_auth_payload(self, rec: SessionRecord) -> dict[str, Any]:
        if rec.cas is None:
            raise ZzuNativeError(5, "尚未完成登录验证", kind="authentication")
        user_info = rec.cas.call("user_info") or {}
        if isinstance(user_info, dict) and rec.username and not user_info.get("uid"):
            user_info.setdefault("uid", rec.username)
        rec.user_info = user_info if isinstance(user_info, dict) else {"raw": user_info}
        tokens = rec.cas.call("tokens")
        return {
            "status": "authenticated",
            "sessionId": rec.session_id,
            "deviceId": rec.device_id,
            "userInfo": rec.user_info,
            "tokens": tokens,
        }

    def login(self, body: dict[str, Any]) -> dict[str, Any]:
        if body.get("password"):
            raise ZzuNativeError(1, "禁止明文传输密码，请先用统一认证公钥加密", kind="invalid_input")
        detect_u = str(body.get("detectUsername") or "").strip()
        detect_p = str(body.get("detectPassword") or "").strip()
        login_u = str(body.get("loginUsername") or "").strip()
        login_p = str(body.get("loginPassword") or "").strip()
        account_hint = str(body.get("accountHint") or body.get("username") or "").strip()
        device_id = str(body.get("deviceId") or "").strip() or uuid.uuid4().hex
        for label, val in (
            ("detectUsername", detect_u),
            ("detectPassword", detect_p),
            ("loginUsername", login_u),
            ("loginPassword", login_p),
        ):
            if not val.startswith("__RSA__"):
                raise ZzuNativeError(1, f"缺少客户端加密凭证 ({label})", kind="invalid_input")

        rec = self._new_session(cas=None, device_id=device_id, username=account_hint)
        try:
            det = self._cas_upstream.detect_mfa(detect_u, detect_p, device_id)
            if det.get("need"):
                if not det.get("canUseSms"):
                    raise ZzuNativeError(5, "当前账号需要多因素认证但未开启手机短信验证", kind="invalid_mfa_state")
                sms_init = self._cas_upstream.init_sms(det["state"])
                rec.mfa_state = {
                    "state": det["state"],
                    "gid": sms_init["gid"],
                    "securePhone": sms_init["securePhone"],
                    "attestUrl": sms_init["attestUrl"],
                    "loginUsername": login_u,
                    "loginPassword": login_p,
                    "isSmsSent": False,
                }
                return {
                    "status": "mfa_required",
                    "sessionId": rec.session_id,
                    "deviceId": rec.device_id,
                    "mfa": {"prepare": {"securePhone": sms_init["securePhone"]}},
                }

            tokens = self._cas_upstream.password_login(login_u, login_p, device_id, det["state"])
            self._activate_cas_with_tokens(rec, tokens)
            return self._finish_auth_payload(rec)
        except Exception:
            if not rec.mfa_state:
                self.logout(rec.session_id)
            raise

    def send_sms(self, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(str(body.get("sessionId") or ""))
        with rec.lock:
            mfa = rec.mfa_state
            if not mfa or not mfa.get("gid"):
                raise ZzuNativeError(5, "当前会话不存在待发送的短信验证", kind="invalid_mfa_state")
            self._cas_upstream.send_sms(str(mfa["attestUrl"]), str(mfa["gid"]))
            mfa["isSmsSent"] = True
            return {"ok": True, "result": {"securePhone": mfa.get("securePhone")}}

    def verify_sms(self, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(str(body.get("sessionId") or ""))
        code = str(body.get("code") or "").strip()
        trust_device = bool(body.get("trustDevice", True))
        if not code:
            raise ZzuNativeError(1, "请输入短信验证码", kind="invalid_input")
        with rec.lock:
            mfa = rec.mfa_state
            if not mfa or not mfa.get("gid") or not mfa.get("isSmsSent"):
                raise ZzuNativeError(5, "请先点击发送短信验证码", kind="invalid_mfa_state")
            self._cas_upstream.verify_sms(str(mfa["attestUrl"]), str(mfa["gid"]), code)
            tokens = self._cas_upstream.password_login(
                str(mfa["loginUsername"]),
                str(mfa["loginPassword"]),
                rec.device_id,
                str(mfa["state"]),
            )
            rec.mfa_state = {}
            self._activate_cas_with_tokens(rec, tokens)
            if trust_device and rec.cas is not None:
                try:
                    rec.cas.call("set_device_trust", {"deviceId": rec.device_id, "isTrusted": True})
                except ZzuNativeError:
                    pass
            return self._finish_auth_payload(rec)

    def restore(self, body: dict[str, Any]) -> dict[str, Any]:
        tokens = body.get("tokens")
        username = str(body.get("username") or "").strip()
        device_id = str(body.get("deviceId") or "").strip() or uuid.uuid4().hex
        if not isinstance(tokens, dict) or not tokens.get("userToken"):
            raise ZzuNativeError(1, "缺少有效登录凭证", kind="invalid_input")

        rt = self._ensure_runtime()
        cas = rt.create_cas({"account": username, "password": "", "deviceId": device_id})
        rec = self._new_session(cas, device_id=device_id, username=username)
        try:
            cas.call("set_tokens", tokens)
            cas.call("login")
            if not cas.call("is_logged_in"):
                raise ZzuNativeError(5, "本地凭证已失效，请重新登录", kind="authentication")
            return self._finish_auth_payload(rec)
        except Exception:
            self.logout(rec.session_id)
            raise

    def logout(self, session_id: str) -> dict[str, Any]:
        with self._lock:
            rec = self._sessions.pop(session_id, None)
        if rec is not None:
            if rec.cas is not None:
                try:
                    rec.cas.call("logout")
                except Exception:
                    pass
            rec.close()
        return {"ok": True}

    def home_summary(self, session_id: str) -> dict[str, Any]:
        rec = self.get_session(session_id)
        errors: dict[str, str] = {}
        balance_val: Any = None
        semesters: list[dict[str, Any]] = []
        current_semester: dict[str, Any] = {}
        timetable: dict[str, Any] = {"semester": {}, "entries": []}

        with rec.lock:
            user_info = rec.user_info or rec.cas.call("user_info") or {}
            try:
                ecard = rec.get_ecard()
                balance_val = ecard.call("balance")
            except ZzuNativeError as exc:
                errors["ecard"] = exc.message

            try:
                eas = rec.get_eas()
                raw_sems = eas.call("semesters") or []
                if isinstance(raw_sems, list):
                    semesters = [normalize_semester(s) for s in raw_sems]
                raw_cur = eas.call("current_semester")
                if raw_cur:
                    current_semester = normalize_semester(raw_cur)
                elif semesters:
                    current_semester = semesters[-1]

                if current_semester.get("id") is not None:
                    raw_tt = eas.call(
                        "timetable",
                        {
                            "semesterId": current_semester["id"],
                            "includeExperiments": True,
                        },
                    )
                    timetable = normalize_timetable(raw_tt, current_semester)
            except ZzuNativeError as exc:
                errors["eas"] = exc.message

        return {
            "userInfo": user_info,
            "balance": balance_val,
            "currentSemester": current_semester,
            "semesters": semesters,
            "timetable": timetable,
            "errors": errors,
        }

    def eas_semesters(self, session_id: str) -> dict[str, Any]:
        rec = self.get_session(session_id)
        with rec.lock:
            eas = rec.get_eas()
            raw_sems = eas.call("semesters") or []
            raw_cur = eas.call("current_semester")
            semesters = [normalize_semester(s) for s in raw_sems] if isinstance(raw_sems, list) else []
            current = normalize_semester(raw_cur) if raw_cur else (semesters[-1] if semesters else {})
            return {"semesters": semesters, "currentSemester": current}

    def eas_timetable(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        semester_id = body.get("semesterId")
        include_experiments = bool(body.get("includeExperiments", True))
        with rec.lock:
            eas = rec.get_eas()
            if semester_id is None:
                cur = normalize_semester(eas.call("current_semester"))
                semester_id = cur.get("id")
                semester_obj = cur
            else:
                semester_obj = {"id": semester_id}
            raw_tt = eas.call(
                "timetable",
                {"semesterId": semester_id, "includeExperiments": include_experiments},
            )
            return normalize_timetable(raw_tt, semester_obj)

    def eas_calendar_ics(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        semester_id = body.get("semesterId")
        with rec.lock:
            eas = rec.get_eas()
            if semester_id is None:
                cur = eas.call("current_semester") or {}
                semester_id = cur.get("id")
            raw_tt = eas.call(
                "timetable",
                {"semesterId": semester_id, "includeExperiments": True},
            )
        if self._library is None:
            raise ZzuNativeError(2, "原生库未加载，无法导出日历", kind="internal")
        ics = self._library.timetable_to_calendar(raw_tt, calendar_name="遇见郑大课表")
        return {"ics": ics}

    def ecard_balance(self, session_id: str) -> dict[str, Any]:
        rec = self.get_session(session_id)
        with rec.lock:
            ecard = rec.get_ecard()
            return {"balance": ecard.call("balance")}

    def ecard_locations(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        if "path" in body and isinstance(body["path"], list):
            parent = location_parent_from_path(body["path"])
        else:
            parent = str(body.get("parent") or "")
        with rec.lock:
            ecard = rec.get_ecard()
            raw_nodes = ecard.call("locations", {"parent": parent}) or []
            if isinstance(raw_nodes, dict):
                nodes = [{"id": str(k), "name": str(v)} for k, v in raw_nodes.items()]
            else:
                nodes = raw_nodes
            return {"parent": parent, "nodes": nodes}

    def ecard_remaining_energy(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        room = str(body.get("room") or "").strip()
        if not room:
            raise ZzuNativeError(1, "请选择或输入房间标识", kind="invalid_input")
        with rec.lock:
            ecard = rec.get_ecard()
            energy = ecard.call("remaining_energy", {"room": room})
            return {"room": room, "energy": energy}

    def ecard_recharge(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        if body.get("paymentPassword"):
            raise ZzuNativeError(1, "禁止明文传输消费密码，请升级客户端", kind="invalid_input")
        encrypt_id = str(body.get("encryptId") or "").strip()
        transaction_id = str(body.get("transactionId") or "").strip()
        enc_params = str(body.get("params") or "").strip()
        enc_sm4_key = str(body.get("sm4Key") or "").strip()
        if not encrypt_id or not transaction_id or not enc_params or not enc_sm4_key:
            raise ZzuNativeError(1, "缺少客户端 SM2 加密支付参数", kind="invalid_input")

        with rec.lock:
            token = self._get_ecard_access_token(rec)
            return self._ecard_upstream.submit_encrypted_pay(
                token,
                encrypt_id,
                transaction_id,
                enc_params,
                enc_sm4_key,
            )

    def service_link(self, session_id: str, body: dict[str, Any]) -> dict[str, Any]:
        rec = self.get_session(session_id)
        service_id = str(body.get("serviceId") or "").strip()
        spec = SSO_SERVICE_MAP.get(service_id)
        if spec is None:
            raise ZzuNativeError(1, f"未知服务标识: {service_id}", kind="invalid_input")
        with rec.lock:
            sso_url = rec.cas.call("service_sso_url", {"service": spec["sso"]})
            return {
                "serviceId": service_id,
                "title": spec["title"],
                "ssoUrl": str(sso_url),
            }


def create_http_handler(service: BackendService, api_token: str = "") -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "YujianZzuBackend/1.0"

        def log_message(self, format: str, *args: Any) -> None:
            print(f"[{self.log_date_time_string()}] {self.address_string()} - {format % args}")

        def _send_json(self, status: int, payload: Any) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Session-Id, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()
            self.wfile.write(raw)

        def _check_api_token(self) -> bool:
            if not api_token:
                return True
            auth = self.headers.get("Authorization", "")
            return hmac.compare_digest(auth, f"Bearer {api_token}")

        def _read_json_body(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length") or "0")
            if length <= 0:
                return {}
            raw = self.rfile.read(min(length, 1_048_576))
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("JSON body must be an object")
            return data

        def _session_id(self, body: dict[str, Any] | None = None) -> str:
            sid = self.headers.get("X-Session-Id", "").strip()
            if not sid and body:
                sid = str(body.get("sessionId") or "").strip()
            return sid

        def do_OPTIONS(self) -> None:
            self.send_response(HTTPStatus.NO_CONTENT)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Session-Id, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()

        def do_GET(self) -> None:
            path = urlparse(self.path).path
            if path == "/health":
                self._send_json(200, service.health())
                return
            if not self._check_api_token():
                self._send_json(401, {"error": "Unauthorized", "message": "无效的 API Token"})
                return
            try:
                if path == "/api/v1/auth/cas-public-key":
                    self._send_json(200, service.cas_public_key())
                    return
                sid = self._session_id()
                if path == "/api/v1/home/summary":
                    self._send_json(200, service.home_summary(sid))
                elif path == "/api/v1/eas/semesters":
                    self._send_json(200, service.eas_semesters(sid))
                elif path == "/api/v1/ecard/balance":
                    self._send_json(200, service.ecard_balance(sid))
                else:
                    self._send_json(404, {"error": "NotFound", "message": f"Unknown path: {path}"})
            except ZzuNativeError as exc:
                code = 401 if exc.status == 5 else (400 if exc.status == 1 else 502)
                self._send_json(code, {"error": exc.kind, "status": exc.status, "message": exc.message})
            except Exception as exc:
                self._send_json(500, {"error": "internal_error", "message": str(exc)})

        def do_POST(self) -> None:
            path = urlparse(self.path).path
            if not self._check_api_token():
                self._send_json(401, {"error": "Unauthorized", "message": "无效的 API Token"})
                return
            try:
                body = self._read_json_body()
                if path == "/api/v1/auth/login":
                    self._send_json(200, service.login(body))
                elif path == "/api/v1/auth/mfa/send-sms":
                    self._send_json(200, service.send_sms(body))
                elif path == "/api/v1/auth/mfa/verify-sms":
                    self._send_json(200, service.verify_sms(body))
                elif path == "/api/v1/auth/restore":
                    self._send_json(200, service.restore(body))
                elif path == "/api/v1/auth/logout":
                    self._send_json(200, service.logout(self._session_id(body)))
                elif path == "/api/v1/eas/timetable":
                    self._send_json(200, service.eas_timetable(self._session_id(body), body))
                elif path == "/api/v1/eas/calendar-ics":
                    self._send_json(200, service.eas_calendar_ics(self._session_id(body), body))
                elif path == "/api/v1/ecard/locations":
                    self._send_json(200, service.ecard_locations(self._session_id(body), body))
                elif path == "/api/v1/ecard/remaining-energy":
                    self._send_json(200, service.ecard_remaining_energy(self._session_id(body), body))
                elif path == "/api/v1/ecard/pay-challenge":
                    self._send_json(200, service.ecard_pay_challenge(self._session_id(body)))
                elif path == "/api/v1/ecard/recharge":
                    self._send_json(200, service.ecard_recharge(self._session_id(body), body))
                elif path == "/api/v1/services/link":
                    self._send_json(200, service.service_link(self._session_id(body), body))
                else:
                    self._send_json(404, {"error": "NotFound", "message": f"Unknown path: {path}"})
            except ValueError as exc:
                self._send_json(400, {"error": "bad_request", "message": str(exc)})
            except ZzuNativeError as exc:
                code = 401 if exc.status == 5 else (400 if exc.status == 1 else 502)
                self._send_json(code, {"error": exc.kind, "status": exc.status, "message": exc.message})
            except Exception as exc:
                self._send_json(500, {"error": "internal_error", "message": str(exc)})

    return Handler


def run_server() -> None:
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8080"))
    api_token = os.environ.get("BACKEND_API_TOKEN", "")
    service = BackendService()
    server = ThreadingHTTPServer((host, port), create_http_handler(service, api_token=api_token))
    print(f"遇见郑大后端服务已启动: http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在停止服务...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
