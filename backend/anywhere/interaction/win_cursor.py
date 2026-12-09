"""Win32 physical cursor access, scoped to a control owned by this process."""

from contextlib import contextmanager
import ctypes
from ctypes import wintypes as win
import os

from .cursor import CursorError, Point, Rect, Target


GA_ROOT = 2
PER_MONITOR_AWARE_V2 = -4
BUTTON_KEYS = (0x01, 0x02, 0x04, 0x05, 0x06)


class WinCursor:
    def __init__(self) -> None:
        if os.name != "nt":
            raise CursorError("cursor_windows_required")
        self._api = ctypes.WinDLL("user32", use_last_error=True)
        signatures = {
            "GetPhysicalCursorPos": (win.BOOL, ctypes.POINTER(win.POINT)),
            "SetPhysicalCursorPos": (win.BOOL, ctypes.c_int, ctypes.c_int),
            "WindowFromPhysicalPoint": (win.HWND, win.POINT),
            "GetWindowRect": (win.BOOL, win.HWND, ctypes.POINTER(win.RECT)),
            "GetForegroundWindow": (win.HWND,),
            "GetAncestor": (win.HWND, win.HWND, win.UINT),
            "IsChild": (win.BOOL, win.HWND, win.HWND),
            "IsWindowVisible": (win.BOOL, win.HWND),
            "GetWindowThreadProcessId": (win.DWORD, win.HWND, ctypes.POINTER(win.DWORD)),
            "GetDpiForWindow": (win.UINT, win.HWND),
            "SetThreadDpiAwarenessContext": (win.HANDLE, win.HANDLE),
            "GetAsyncKeyState": (ctypes.c_short, ctypes.c_int),
        }
        try:
            for name, (result, *arguments) in signatures.items():
                function = getattr(self._api, name)
                function.restype, function.argtypes = result, arguments
        except AttributeError as error:
            raise CursorError("cursor_win_api_unavailable") from error

    def root_window(self, hwnd: int) -> int:
        return self._api.GetAncestor(hwnd, GA_ROOT) or 0

    def _owned(self, hwnd: int) -> bool:
        owner_pid = win.DWORD()
        thread = self._api.GetWindowThreadProcessId(hwnd, ctypes.byref(owner_pid))
        return bool(thread and owner_pid.value == os.getpid())

    @contextmanager
    def _physical_dpi_scope(self):
        set_context = self._api.SetThreadDpiAwarenessContext
        old = set_context(ctypes.c_void_p(PER_MONITOR_AWARE_V2))
        if not old:
            raise CursorError("cursor_dpi_context_unavailable")
        try:
            yield
        finally:
            set_context(old)

    def _rect(self, hwnd: int) -> Rect:
        rect = win.RECT()
        if not self._api.GetWindowRect(hwnd, ctypes.byref(rect)):
            raise CursorError("cursor_bounds_unavailable")
        if rect.left >= rect.right or rect.top >= rect.bottom:
            raise CursorError("cursor_bounds_unavailable")
        return rect.left, rect.top, rect.right, rect.bottom

    def observe(self, window: int, control: int) -> Target:
        if not (self._owned(window) and self._owned(control) and self._api.IsChild(window, control)):
            raise CursorError("cursor_target_not_owned")
        if not (self._api.IsWindowVisible(window) and self._api.IsWindowVisible(control)):
            raise CursorError("cursor_target_not_visible")
        with self._physical_dpi_scope():
            window_rect, control_rect = self._rect(window), self._rect(control)
            dpi = self._api.GetDpiForWindow(window)
        if not dpi:
            raise CursorError("cursor_dpi_context_unavailable")
        return Target(window, control, window_rect, control_rect, dpi)

    def cursor(self) -> Point:
        point = win.POINT()
        with self._physical_dpi_scope():
            if not self._api.GetPhysicalCursorPos(ctypes.byref(point)):
                raise CursorError("cursor_position_unavailable")
        return point.x, point.y

    def foreground(self) -> int:
        return self.root_window(self._api.GetForegroundWindow() or 0)

    def buttons_down(self) -> bool:
        return any(self._api.GetAsyncKeyState(key) & 0x8000 for key in BUTTON_KEYS)

    def hit(self, point: Point, hwnd: int) -> bool:
        # Keep hit-testing in the same DPI context as the captured window bounds.
        with self._physical_dpi_scope():
            found = self._api.WindowFromPhysicalPoint(win.POINT(*point))
        return bool(found and (found == hwnd or self._api.IsChild(hwnd, found)))

    def move(self, point: Point) -> None:
        with self._physical_dpi_scope():
            if not self._api.SetPhysicalCursorPos(*point):
                raise CursorError("cursor_physical_move_failed")
