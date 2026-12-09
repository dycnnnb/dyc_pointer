"""Track the pointer on Windows for frameless move and resize gestures."""

import ctypes
from ctypes import wintypes
import struct
import winreg


DEFAULT_SIZE = (360, 328)
MIN_SIZE = (280, 260)
_PREFS_KEY = r"Software\Anywhere\ChatWindow"
_SIZE_VALUE = "ClientSize"
_SIZE = struct.Struct("<II")

_GESTURES = frozenset(("move", "n", "s", "e", "w", "nw", "ne", "sw", "se"))


def _size_valid(size):
    return all(minimum <= value <= 8192 for value, minimum in zip(size, MIN_SIZE))


def load_window_size():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _PREFS_KEY) as key:
            data, kind = winreg.QueryValueEx(key, _SIZE_VALUE)
            if kind == winreg.REG_BINARY:
                size = _SIZE.unpack(data)
                if _size_valid(size):
                    return size
    except (OSError, struct.error):
        pass
    return DEFAULT_SIZE


def _remember_window_size(size):
    if not _size_valid(size):
        return
    try:
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, _PREFS_KEY, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, _SIZE_VALUE, 0, winreg.REG_BINARY, _SIZE.pack(*size))
    except OSError:
        pass


def resized_bounds(initial, edge, dx, dy, minimum, maximum):
    x, y, width, height = initial
    if edge == "move":
        return x + dx, y + dy, width, height

    def track(offset, length, delta, lower, upper, start, end):
        change = -delta if start else delta if end else 0
        new_length = min(max(length + change, lower), upper) if start or end else length
        return offset + (length - new_length if start else 0), new_length

    x, width = track(x, width, dx, minimum[0], maximum[0], "w" in edge, "e" in edge)
    y, height = track(y, height, dy, minimum[1], maximum[1], "n" in edge, "s" in edge)
    return x, y, width, height


class WindowDrag:
    def __init__(self, form, dpi_scale):
        from System.Windows.Forms import Timer

        self._form = form
        self._dpi_scale = dpi_scale
        self._hwnd = form.Handle.ToInt64()
        self._drag = None
        self.on_finished = lambda: None
        self._timer = Timer()
        self._timer.Interval = 16
        self._timer.Tick += self._update
        form.FormClosed += self._close

        user32 = ctypes.WinDLL("user32")

        def bind(name, result, *args):
            function = getattr(user32, name)
            function.restype = result
            function.argtypes = args
            return function

        self._cursor = bind("GetPhysicalCursorPos", wintypes.BOOL, ctypes.POINTER(wintypes.POINT))
        self._foreground = bind("GetForegroundWindow", wintypes.HWND)
        self._key_state = bind("GetAsyncKeyState", ctypes.c_short, ctypes.c_int)
        self._rectangle = bind("GetWindowRect", wintypes.BOOL, wintypes.HWND, ctypes.POINTER(wintypes.RECT))
        self._position = bind("SetWindowPos", wintypes.BOOL, wintypes.HWND, wintypes.HWND,
                              *([ctypes.c_int] * 4), wintypes.UINT)

    def start(self, edge):
        from System import Action

        if isinstance(edge, str) and edge in _GESTURES and not self._form.IsDisposed:
            self._form.BeginInvoke(Action(lambda: self._start(edge)))

    @property
    def dragging(self):
        return self._drag is not None

    def _start(self, edge):
        from System.Windows.Forms import SystemInformation

        if self._drag is not None or self._foreground() != self._hwnd or not self._key_state(1) & 0x8000:
            return
        point, rect = wintypes.POINT(), wintypes.RECT()
        if not self._cursor(ctypes.byref(point)) or not self._rectangle(self._hwnd, ctypes.byref(rect)):
            return
        initial = (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
        scale = self._dpi_scale()
        minimum = tuple(round(value * scale) for value in MIN_SIZE)
        desktop = SystemInformation.VirtualScreen
        self._drag = (edge, point, initial, minimum, (desktop.Width, desktop.Height))
        self._current = initial
        self._timer.Start()

    def _update(self, *_event):
        if self._drag is None:
            return
        edge, start, initial, minimum, maximum = self._drag
        if self._foreground() != self._hwnd:
            self._finish()
            return
        held = bool(self._key_state(1) & 0x8000)
        point = wintypes.POINT()
        if self._cursor(ctypes.byref(point)):
            bounds = resized_bounds(initial, edge, point.x - start.x, point.y - start.y, minimum, maximum)
            flags = 0x14 | (0x401 if edge == "move" else 0)  # NOACTIVATE | NOZORDER [| NOSENDCHANGING | NOSIZE]
            if bounds != self._current and self._position(self._hwnd, None, *bounds, flags):
                self._current = bounds
        if not held:
            self._finish()

    def _finish(self, *, notify=True):
        self._timer.Stop()
        if self._drag is not None:
            start = self._drag[2]
            self._drag = None
            if self._current[2:] != start[2:]:
                scale = self._dpi_scale()
                _remember_window_size(tuple(round(value / scale) for value in self._current[2:]))
            if notify:
                self.on_finished()

    def _close(self, *_event):
        self._finish(notify=False)
        self._timer.Dispose()
