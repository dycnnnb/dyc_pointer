"""Real Windows Search input and accessibility checks. Never launches an app directly."""

import ctypes as ct
from contextlib import contextmanager
from functools import lru_cache
import os
from pathlib import Path

from .cursor import CursorError
from .foreground import ForegroundCursor, normalized_name
from .win_cursor import win
from .win_click import MouseInput


class _Key(ct.Structure):
    _fields_ = [("vk", win.WORD), ("scan", win.WORD), ("flags", win.DWORD),
                ("time", win.DWORD), ("extra", ct.c_size_t)]


class _EventData(ct.Union):
    _fields_ = [("mouse", MouseInput), ("key", _Key)]


class _Input(ct.Structure):
    _fields_ = [("kind", win.DWORD), ("data", _EventData)]


UP, UNICODE = 2, 4
WIN_S = ((0x5B, 0, 1), (0x53, 0, 0), (0x53, 0, UP), (0x5B, 0, UP | 1))


def literal_keys(text):
    payload = text.encode("utf-16-le")
    return tuple((0, int.from_bytes(payload[i:i+2], "little"), flags)
                 for i in range(0, len(payload), 2) for flags in (UNICODE, UNICODE | UP))


class _MonitorInfo(ct.Structure):
    _fields_ = [("size", win.DWORD), ("monitor", win.RECT), ("work", win.RECT), ("flags", win.DWORD)]


def _overlaps(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def _aside_position(chat, avoid, work, gap):
    x, y, r, b = chat
    w, h = r - x, b - y
    l, t, r, b = work
    same_x, same_y = max(l, min(x, r - w)), max(t, min(y, b - h))
    candidates = ((avoid[0] - w - gap, same_y), (avoid[2] + gap, same_y),
                  (same_x, avoid[1] - h - gap), (same_x, avoid[3] + gap))
    return min(((a, c) for a, c in candidates if l <= a <= r - w and t <= c <= b - h),
               key=lambda p: (p[0] - x)**2 + (p[1] - y)**2, default=None)


@lru_cache(maxsize=1)
def _uia():
    import clr

    gac = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Microsoft.NET/assembly/GAC_MSIL"
    for name in ("WindowsBase", "UIAutomationTypes", "UIAutomationClient"):
        clr.AddReference(str(gac / name / "v4.0_4.0.0.0__31bf3856ad364e35" / (name + ".dll")))
    from System.Windows.Automation import AutomationElement, ControlType, ValuePattern
    return AutomationElement, ControlType, ValuePattern


class WindowsSearch(ForegroundCursor):
    def __init__(self, chat_hwnd):
        super().__init__(0)
        self.chat_hwnd = chat_hwnd
        self._kernel = ct.WinDLL("kernel32", use_last_error=True)
        self._kernel.OpenProcess.argtypes = (win.DWORD, win.BOOL, win.DWORD)
        self._kernel.OpenProcess.restype = win.HANDLE
        self._kernel.CloseHandle.argtypes = (win.HANDLE,)
        self._kernel.QueryFullProcessImageNameW.argtypes = (win.HANDLE, win.DWORD, win.LPWSTR, ct.POINTER(win.DWORD))
        self._api.MonitorFromPoint.argtypes = (win.POINT, win.DWORD)
        self._api.MonitorFromPoint.restype = win.HANDLE
        self._api.GetWindowTextW.argtypes = (win.HWND, win.LPWSTR, ct.c_int)
        for name, result, *args in (
            ("MonitorFromWindow", win.HANDLE, win.HWND, win.DWORD),
            ("GetMonitorInfoW", win.BOOL, win.HANDLE, ct.POINTER(_MonitorInfo)),
            ("SetWindowPos", win.BOOL, win.HWND, win.HWND, ct.c_int, ct.c_int, ct.c_int, ct.c_int, win.UINT),
            ("GetWindowLongW", ct.c_long, win.HWND, ct.c_int),
        ):
            fn = getattr(self._api, name)
            fn.restype, fn.argtypes = result, args
        self._keyboard = ct.WinDLL("user32", use_last_error=True).SendInput
        self._keyboard.argtypes = (win.UINT, ct.POINTER(_Input), ct.c_int)
        self._keyboard.restype = win.UINT

    def _place_chat(self, topmost, position=None):
        # Do not activate the chat. HWND_BOTTOM actually puts it behind standard Search windows too.
        flags = 0x211 | (0x2 if position is None else 0)  # NOOWNERZORDER | NOACTIVATE | NOSIZE [| NOMOVE]
        x, y = position or (0, 0)
        if not self._api.SetWindowPos(self.chat_hwnd, -1 if topmost else 1, x, y, 0, 0, flags):
            return False
        return bool(self._api.GetWindowLongW(self.chat_hwnd, -20) & 0x8) == topmost

    @contextmanager
    def clear_search_area(self, frame, region):
        moved = None
        lowered = False
        if not self._owned(self.chat_hwnd):
            raise CursorError("cursor_target_not_owned")
        try:
            with self._physical_dpi_scope():
                chat = self._rect(self.chat_hwnd)
                if _overlaps(chat, region):
                    monitor = self._api.MonitorFromWindow(frame.hwnd, 2)
                    info = _MonitorInfo(ct.sizeof(_MonitorInfo))
                    if monitor and self._api.GetMonitorInfoW(monitor, ct.byref(info)):
                        work = info.work
                        origin = _aside_position(chat, region, (work.left, work.top, work.right, work.bottom),
                                                 round(12 * frame.dpi / 96))
                        if origin:
                            placed = self._place_chat(True, origin)
                            current = self._rect(self.chat_hwnd)
                            if current != chat:
                                moved = current
                            if not placed:
                                raise CursorError("task_window_covered")
                    if moved is None or _overlaps(moved, region):
                        if not self._place_chat(False):
                            raise CursorError("task_window_covered")
                        lowered = True
            yield "beside" if moved and not lowered else "lowered" if lowered else "unchanged"
        finally:
            if (moved or lowered) and self._owned(self.chat_hwnd):
                with self._physical_dpi_scope():
                    try:
                        restore = chat[:2] if moved and self._rect(self.chat_hwnd) == moved else None
                    except CursorError:
                        restore = None
                    if not self._place_chat(True, restore) and restore is not None:
                        self._place_chat(True)

    def _process_image(self, pid):
        handle = self._kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        try:
            buf = ct.create_unicode_buffer(512)
            length = win.DWORD(len(buf))
            if self._kernel.QueryFullProcessImageNameW(handle, 0, buf, ct.byref(length)):
                return Path(buf.value)
        finally:
            self._kernel.CloseHandle(handle)
        return None

    def _send_keys(self, keys):
        def send(events):
            values = (_Input * len(events))(*(_Input(1, _EventData(key=_Key(vk, scan, flags, 0, 0)))
                                               for vk, scan, flags in events))
            return self._keyboard(len(events), values, ct.sizeof(_Input))

        count = send(keys)
        if count == len(keys):
            return
        held = []
        for vk, scan, flags in keys[:count]:
            if flags & UP:
                held.remove((vk, scan, flags & ~UP))
            else:
                held.append((vk, scan, flags))
        if held:
            send(tuple((vk, scan, flags | UP) for vk, scan, flags in reversed(held)))
        raise CursorError("search_keyboard_rejected")

    def _check_input(self):
        if self.buttons_down() or any(self._api.GetAsyncKeyState(key) & 0x8000 for key in (0x10, 0x11, 0x12, 0x5B, 0x5C)):
            raise CursorError("search_input_held")

    def open_search(self):
        if self.foreground() != self.chat_hwnd:
            raise CursorError("search_start_from_anywhere")
        self._check_input()
        self._send_keys(WIN_S)

    def search_frame(self):
        frame = self.frame()
        path = self._process_image(frame.process)
        system = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "SystemApps"
        if path and path.is_relative_to(system) and path.name.casefold() in ("searchhost.exe", "searchapp.exe", "searchui.exe"):
            return frame
        return None

    def input_value(self, frame):
        self.ensure_frame(frame)
        try:
            AE, types, value = _uia()
            item = AE.FocusedElement
            props = item.Current
            if (props.ProcessId != frame.process or props.AutomationId != "SearchTextBox"
                    or props.ControlType != types.Edit or props.IsPassword or not props.IsEnabled):
                return None
            return str(item.GetCurrentPattern(value.Pattern).Current.Value)
        except Exception as error:
            raise CursorError("task_accessibility_unavailable") from error

    def type_query(self, frame, query):
        if self.input_value(frame) != "":
            raise CursorError("search_field_not_empty")
        self._check_input()
        self.ensure_frame(frame)
        self._send_keys(literal_keys(query))

    def monitor(self, point):
        return self._api.MonitorFromPoint(win.POINT(*point), 0)

    def send_left_click(self):
        self._check_input()
        super().send_left_click()

    def app_visible(self, frame, names):
        hwnd = self.foreground()
        if not hwnd or hwnd in (frame.hwnd, self.chat_hwnd):
            return False
        title = ct.create_unicode_buffer(256)
        self._api.GetWindowTextW(hwnd, title, len(title))
        return normalized_name(title.value) in names
