"""Thin ctypes wrapper for libzzu C ABI v2."""

from __future__ import annotations

import ctypes
import json
import os
import platform
from pathlib import Path
from typing import Any

# ZzuStatus status codes from libzzu C ABI v2
STATUS_OK = 0
STATUS_INVALID_ARGUMENT = 1
STATUS_INTERNAL = 2
STATUS_SERIALIZATION = 3
STATUS_NETWORK = 4
STATUS_AUTHENTICATION = 5
STATUS_REMOTE = 6
STATUS_TIMEOUT = 12

REJECTED_STATUSES = {STATUS_INVALID_ARGUMENT, STATUS_AUTHENTICATION, STATUS_REMOTE}


class ZzuNativeError(RuntimeError):
    """Error raised when a libzzu C ABI call fails."""

    def __init__(self, status: int, message: str, kind: str = "native_error", detail: Any = None) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
        self.kind = kind
        self.detail = detail

    @property
    def is_rejected(self) -> bool:
        return self.status in REJECTED_STATUSES or self.kind in (
            "remote",
            "authentication",
            "invalid_input",
        )


def _candidate_library_paths() -> list[Path]:
    env_path = os.environ.get("ZZU_LIB_PATH")
    candidates: list[Path] = []
    if env_path:
        candidates.append(Path(env_path))

    server_dir = Path(__file__).resolve().parent
    native_root = server_dir / "native"
    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    arch = "x86_64" if machine in ("amd64", "x86_64") else "aarch64"
    triple_map = {
        ("linux", "x86_64"): ("x86_64-unknown-linux-gnu", "libzzu.so"),
        ("linux", "aarch64"): ("aarch64-unknown-linux-gnu", "libzzu.so"),
        ("windows", "x86_64"): ("x86_64-pc-windows-msvc", "zzu.dll"),
        ("darwin", "aarch64"): ("aarch64-apple-darwin", "libzzu.dylib"),
        ("darwin", "x86_64"): ("x86_64-apple-darwin", "libzzu.dylib"),
    }
    if (sys_name, arch) in triple_map:
        triple, lib_name = triple_map[(sys_name, arch)]
        candidates.append(native_root / triple / lib_name)
        candidates.append(server_dir / lib_name)

    return candidates


def resolve_library_path() -> Path:
    for path in _candidate_library_paths():
        if path.is_file():
            return path
    searched = ", ".join(str(p) for p in _candidate_library_paths())
    raise FileNotFoundError(
        f"libzzu native binary not found. Run 'python3 server/fetch_native.py' first. Searched: {searched}"
    )


class LibZzuLibrary:
    """Loaded libzzu shared library with bound C ABI v2 signatures."""

    def __init__(self, library_path: str | Path | None = None) -> None:
        self.path = Path(library_path) if library_path else resolve_library_path()
        self.lib = ctypes.CDLL(str(self.path))
        self._bind_symbols()

        abi = self.abi_version()
        major = abi >> 16
        if major != 2:
            raise RuntimeError(f"Unsupported libzzu ABI version: {abi} (expected major 2)")

    def _bind_symbols(self) -> None:
        c_u32 = ctypes.c_uint32
        c_i32 = ctypes.c_int32
        c_void_p = ctypes.c_void_p
        c_size_t = ctypes.c_size_t
        c_char_p = ctypes.c_char_p
        c_u8_p = ctypes.POINTER(ctypes.c_uint8)
        c_void_pp = ctypes.POINTER(c_void_p)

        lib = self.lib
        lib.zzu_abi_version.argtypes = []
        lib.zzu_abi_version.restype = c_u32

        lib.zzu_version.argtypes = []
        lib.zzu_version.restype = c_char_p

        lib.zzu_buffer_data.argtypes = [c_void_p]
        lib.zzu_buffer_data.restype = c_void_p

        lib.zzu_buffer_len.argtypes = [c_void_p]
        lib.zzu_buffer_len.restype = c_size_t

        lib.zzu_buffer_free.argtypes = [c_void_p]
        lib.zzu_buffer_free.restype = None

        lib.zzu_runtime_new.argtypes = [c_u8_p, c_size_t, c_void_pp, c_void_pp]
        lib.zzu_runtime_new.restype = c_i32
        lib.zzu_runtime_free.argtypes = [c_void_p]
        lib.zzu_runtime_free.restype = None

        lib.zzu_cas_new.argtypes = [c_void_p, c_u8_p, c_size_t, c_void_pp, c_void_pp]
        lib.zzu_cas_new.restype = c_i32
        lib.zzu_cas_free.argtypes = [c_void_p]
        lib.zzu_cas_free.restype = None
        lib.zzu_cas_call_blocking.argtypes = [c_void_p, c_char_p, c_u8_p, c_size_t, c_void_pp]
        lib.zzu_cas_call_blocking.restype = c_i32

        for name in ("eas", "ecard", "mail", "portal", "self_service"):
            new_fn = getattr(lib, f"zzu_{name}_new")
            free_fn = getattr(lib, f"zzu_{name}_free")
            call_fn = getattr(lib, f"zzu_{name}_call_blocking")
            new_fn.argtypes = [c_void_p, c_void_pp, c_void_pp]
            new_fn.restype = c_i32
            free_fn.argtypes = [c_void_p]
            free_fn.restype = None
            call_fn.argtypes = [c_void_p, c_char_p, c_u8_p, c_size_t, c_void_pp]
            call_fn.restype = c_i32

        lib.zzu_portal_discover_blocking.argtypes = [c_void_p, c_u8_p, c_size_t, c_void_pp]
        lib.zzu_portal_discover_blocking.restype = c_i32

        lib.zzu_timetable_to_calendar.argtypes = [c_u8_p, c_size_t, c_void_pp]
        lib.zzu_timetable_to_calendar.restype = c_i32

        lib.zzu_room_id_parse.argtypes = [c_u8_p, c_size_t, c_void_pp]
        lib.zzu_room_id_parse.restype = c_i32

        lib.zzu_recharge_order_checkout_url_for.argtypes = [c_u8_p, c_size_t, c_void_pp]
        lib.zzu_recharge_order_checkout_url_for.restype = c_i32

    def abi_version(self) -> int:
        return int(self.lib.zzu_abi_version())

    def version(self) -> str:
        raw = self.lib.zzu_version()
        return raw.decode("utf-8", errors="replace") if raw else "unknown"

    def _encode_json(self, payload: Any) -> tuple[Any, int]:
        if payload is None:
            return None, 0
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        buf = (ctypes.c_uint8 * len(raw)).from_buffer_copy(raw)
        return buf, len(raw)

    def _consume_buffer(self, buf_ptr: ctypes.c_void_p) -> bytes:
        if not buf_ptr:
            return b""
        try:
            length = int(self.lib.zzu_buffer_len(buf_ptr))
            data_ptr = self.lib.zzu_buffer_data(buf_ptr)
            if not data_ptr or length == 0:
                return b""
            return ctypes.string_at(data_ptr, length)
        finally:
            self.lib.zzu_buffer_free(buf_ptr)

    def _decode_json_buffer(self, buf_ptr: ctypes.c_void_p) -> Any:
        raw = self._consume_buffer(buf_ptr)
        if not raw:
            return None
        text = raw.decode("utf-8", errors="replace")
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return text

    def _raise_from_buffer(self, status: int, buf_ptr: ctypes.c_void_p) -> None:
        payload = self._decode_json_buffer(buf_ptr)
        if isinstance(payload, dict):
            msg = str(payload.get("message") or payload.get("error") or f"libzzu error ({status})")
            kind = str(payload.get("kind") or payload.get("code") or "native_error")
            raise ZzuNativeError(status=status, message=msg, kind=kind, detail=payload)
        msg = str(payload) if payload else f"libzzu call failed with status {status}"
        raise ZzuNativeError(status=status, message=msg)

    def create_runtime(self, options: dict[str, Any] | None = None) -> "NativeRuntime":
        ptr, length = self._encode_json(options if options is not None else {})
        out_runtime = ctypes.c_void_p()
        out_err = ctypes.c_void_p()
        status = self.lib.zzu_runtime_new(ptr, length, ctypes.byref(out_runtime), ctypes.byref(out_err))
        if status != STATUS_OK or not out_runtime:
            self._raise_from_buffer(status, out_err)
        if out_err:
            self.lib.zzu_buffer_free(out_err)
        return NativeRuntime(self, out_runtime)

    def room_id_parse(self, room: str) -> Any:
        raw = room.encode("utf-8")
        buf = (ctypes.c_uint8 * len(raw)).from_buffer_copy(raw)
        out_payload = ctypes.c_void_p()
        status = self.lib.zzu_room_id_parse(buf, len(raw), ctypes.byref(out_payload))
        if status != STATUS_OK:
            self._raise_from_buffer(status, out_payload)
        return self._decode_json_buffer(out_payload)

    def timetable_to_calendar(self, timetable: dict[str, Any], calendar_name: str = "遇见郑大课表") -> Any:
        ptr, length = self._encode_json(
            {"timetable": timetable, "options": {"calendarName": calendar_name}}
        )
        out_payload = ctypes.c_void_p()
        status = self.lib.zzu_timetable_to_calendar(ptr, length, ctypes.byref(out_payload))
        if status != STATUS_OK:
            self._raise_from_buffer(status, out_payload)
        return self._decode_json_buffer(out_payload)

    def recharge_order_checkout_url_for(self, order: dict[str, Any], channel: dict[str, Any]) -> Any:
        ptr, length = self._encode_json({"order": order, "channel": channel})
        out_payload = ctypes.c_void_p()
        status = self.lib.zzu_recharge_order_checkout_url_for(ptr, length, ctypes.byref(out_payload))
        if status != STATUS_OK:
            self._raise_from_buffer(status, out_payload)
        return self._decode_json_buffer(out_payload)


class NativeRuntime:
    def __init__(self, lib: LibZzuLibrary, handle: ctypes.c_void_p) -> None:
        self._lib = lib
        self._handle: ctypes.c_void_p | None = handle

    def close(self) -> None:
        if self._handle:
            self._lib.lib.zzu_runtime_free(self._handle)
            self._handle = None

    def __del__(self) -> None:
        self.close()

    def create_cas(self, config: dict[str, Any] | None = None) -> "NativeCasClient":
        assert self._handle is not None
        ptr, length = self._lib._encode_json(config if config is not None else {})
        out_cas = ctypes.c_void_p()
        out_err = ctypes.c_void_p()
        status = self._lib.lib.zzu_cas_new(
            self._handle, ptr, length, ctypes.byref(out_cas), ctypes.byref(out_err)
        )
        if status != STATUS_OK or not out_cas:
            self._lib._raise_from_buffer(status, out_err)
        if out_err:
            self._lib.lib.zzu_buffer_free(out_err)
        return NativeCasClient(self._lib, out_cas)

    def portal_discover(self, options: dict[str, Any] | None = None) -> Any:
        assert self._handle is not None
        ptr, length = self._lib._encode_json(options if options is not None else {})
        out_payload = ctypes.c_void_p()
        status = self._lib.lib.zzu_portal_discover_blocking(
            self._handle, ptr, length, ctypes.byref(out_payload)
        )
        if status != STATUS_OK:
            self._lib._raise_from_buffer(status, out_payload)
        return self._lib._decode_json_buffer(out_payload)


class _BaseClient:
    def __init__(self, lib: LibZzuLibrary, handle: ctypes.c_void_p, service_name: str) -> None:
        self._lib = lib
        self._handle: ctypes.c_void_p | None = handle
        self._service_name = service_name
        self._call_fn = getattr(lib.lib, f"zzu_{service_name}_call_blocking")
        self._free_fn = getattr(lib.lib, f"zzu_{service_name}_free")

    def call(self, method: str, params: dict[str, Any] | None = None) -> Any:
        if not self._handle:
            raise RuntimeError(f"{self._service_name} client has been closed")
        ptr, length = self._lib._encode_json(params)
        out_payload = ctypes.c_void_p()
        status = self._call_fn(
            self._handle,
            method.encode("utf-8"),
            ptr,
            length,
            ctypes.byref(out_payload),
        )
        if status != STATUS_OK:
            self._lib._raise_from_buffer(status, out_payload)
        return self._lib._decode_json_buffer(out_payload)

    def close(self) -> None:
        if self._handle:
            self._free_fn(self._handle)
            self._handle = None

    def __del__(self) -> None:
        self.close()


class NativeCasClient(_BaseClient):
    def __init__(self, lib: LibZzuLibrary, handle: ctypes.c_void_p) -> None:
        super().__init__(lib, handle, "cas")

    def _spawn_subclient(self, service_name: str) -> _BaseClient:
        if not self._handle:
            raise RuntimeError("CAS client has been closed")
        new_fn = getattr(self._lib.lib, f"zzu_{service_name}_new")
        out_client = ctypes.c_void_p()
        out_err = ctypes.c_void_p()
        status = new_fn(self._handle, ctypes.byref(out_client), ctypes.byref(out_err))
        if status != STATUS_OK or not out_client:
            self._lib._raise_from_buffer(status, out_err)
        if out_err:
            self._lib.lib.zzu_buffer_free(out_err)
        return _BaseClient(self._lib, out_client, service_name)

    def create_eas(self) -> _BaseClient:
        return self._spawn_subclient("eas")

    def create_ecard(self) -> _BaseClient:
        return self._spawn_subclient("ecard")

    def create_mail(self) -> _BaseClient:
        return self._spawn_subclient("mail")

    def create_portal(self) -> _BaseClient:
        return self._spawn_subclient("portal")

    def create_self_service(self) -> _BaseClient:
        return self._spawn_subclient("self_service")
