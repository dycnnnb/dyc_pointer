"""One Win32 left-click pair with a receipt on the owned target HWND."""

import ctypes
from ctypes import wintypes as win
from secrets import randbits

from .cursor import CursorError, Target
from .win_cursor import WinCursor


LEFT_DOWN, LEFT_UP = 0x0002, 0x0004
WM_LEFT_DOWN = 0x0201
WM_NCDESTROY = 0x0082
_live_subclasses = {}


class MouseInput(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_int32), ("dy", ctypes.c_int32), ("mouse_data", ctypes.c_uint32),
        ("flags", ctypes.c_uint32), ("time", ctypes.c_uint32), ("extra", ctypes.c_size_t),
    ]


class Input(ctypes.Structure):
    # MOUSEINPUT is the largest and most aligned member of the Windows INPUT union.
    _fields_ = [("type", ctypes.c_uint32), ("mouse", MouseInput)]


class ClickDispatchError(CursorError):
    def __init__(self, reason: str, events: int = 0, released: bool | None = None):
        super().__init__(reason)
        self.events, self.released = events, released


def send_left_pair(submit, tag: int = 0) -> None:
    count = submit((LEFT_DOWN, LEFT_UP), tag)
    if count == 1:
        # Recovery emits only release, never a second press.
        released = submit((LEFT_UP,), 0) == 1
        raise ClickDispatchError("click_partial_input", count, released)
    if count != 2:
        raise ClickDispatchError("click_input_rejected", count)


def submit_mouse_events(send_input, flags: tuple[int, ...], tag: int) -> int:
    events = (Input * len(flags))(*(Input(0, MouseInput(0, 0, 0, flag, 0, tag)) for flag in flags))
    return send_input(len(events), events, ctypes.sizeof(Input))


class WinClick:
    def __init__(self, cursor: WinCursor, target: Target):
        if cursor.observe(target.window, target.control) != target:
            raise CursorError("cursor_target_changed")
        self.cursor, self.target = cursor, target
        self.tag = randbits(30) + 1
        self.presses = self.target_releases = 0
        self.sent = False
        self._installed = False
        self._api = ctypes.WinDLL("user32", use_last_error=True)
        self._controls = ctypes.WinDLL("comctl32", use_last_error=True)
        callback = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, win.HWND, win.UINT, ctypes.c_size_t,
                                     ctypes.c_ssize_t, ctypes.c_size_t, ctypes.c_size_t)
        signatures = (
            (self._api.SendInput, win.UINT, (win.UINT, ctypes.POINTER(Input), ctypes.c_int)),
            (self._api.GetMessageExtraInfo, ctypes.c_ssize_t, ()),
            (self._api.GetCapture, win.HWND, ()),
            (self._controls.SetWindowSubclass, win.BOOL, (win.HWND, callback, ctypes.c_size_t, ctypes.c_size_t)),
            (self._controls.RemoveWindowSubclass, win.BOOL, (win.HWND, callback, ctypes.c_size_t)),
            (self._controls.DefSubclassProc, ctypes.c_ssize_t,
             (win.HWND, win.UINT, ctypes.c_size_t, ctypes.c_ssize_t)),
        )
        for function, result, params in signatures:
            function.restype, function.argtypes = result, params
        self._callback = callback(self._subclass)
        if not self._controls.SetWindowSubclass(target.control, self._callback, self.tag, 0):
            raise CursorError("click_receipt_unavailable")
        self._installed = True
        _live_subclasses[(target.control, self.tag)] = self

    def _subclass(self, hwnd, message, wparam, lparam, _subclass, _ref):
        if message == WM_NCDESTROY:
            self.close()
            _live_subclasses.pop((hwnd, self.tag), None)
        elif self.sent and message == WM_LEFT_DOWN and self._api.GetMessageExtraInfo() == self.tag:
            self.presses += 1
        return self._controls.DefSubclassProc(hwnd, message, wparam, lparam)

    def _submit(self, flags: tuple[int, ...], tag: int) -> int:
        return submit_mouse_events(self._api.SendInput, flags, tag)

    def send(self) -> None:
        if self.sent or not self._installed:
            raise CursorError("click_already_attempted")
        self.sent = True
        target, cursor = self.target, self.cursor
        if cursor.observe(target.window, target.control) != target:
            raise CursorError("cursor_target_changed")
        if cursor.foreground() != target.window:
            raise CursorError("cursor_focus_changed")
        if self._api.GetCapture() not in (None, 0, target.control):
            raise CursorError("click_other_control_has_capture")
        if cursor.buttons_down():
            raise CursorError("cursor_button_held")
        if cursor.cursor() != target.point or not cursor.hit(target.point, target.control):
            raise CursorError("click_landing_changed")
        send_left_pair(self._submit, self.tag)

    def note_target_release(self) -> None:
        # Tk may receive the up on its capture window and deliver it to the logical target.
        if self.presses == 1:
            self.target_releases += 1

    def received(self) -> bool:
        return self.presses == self.target_releases == 1

    def close(self) -> None:
        if self._installed:
            if self._controls.RemoveWindowSubclass(self.target.control, self._callback, self.tag):
                self._installed = False
                _live_subclasses.pop((self.target.control, self.tag), None)
