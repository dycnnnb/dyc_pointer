"""Observe one user-selected foreground window without widening the owned-test driver."""

import ctypes
from dataclasses import dataclass
from io import BytesIO

from .cursor import CursorError, Rect, inside
from .win_click import Input, send_left_pair, submit_mouse_events
from .win_cursor import WinCursor, win
from ..perception.coordinates import Geometry


@dataclass(frozen=True)
class Foreground:
    hwnd: int
    process: int
    thread: int
    rect: Rect
    dpi: int


def normalized_name(name: str) -> str:
    return " ".join(name.casefold().split())


class ForegroundCursor(WinCursor):
    def __init__(self, avoid_window: int):
        super().__init__()
        self.avoid_window = avoid_window
        for name, result, args in (
            ("GetClientRect", win.BOOL, (win.HWND, ctypes.POINTER(win.RECT))),
            ("ClientToScreen", win.BOOL, (win.HWND, ctypes.POINTER(win.POINT))),
            ("SendInput", win.UINT, (win.UINT, ctypes.POINTER(Input), ctypes.c_int)),
        ):
            fn = getattr(self._api, name)
            fn.restype, fn.argtypes = result, args

    def frame(self) -> Foreground:
        hwnd = self.foreground()
        if not hwnd or hwnd == self.avoid_window or not self._api.IsWindowVisible(hwnd):
            raise CursorError("task_foreground_required")
        process = win.DWORD()
        thread = self._api.GetWindowThreadProcessId(hwnd, ctypes.byref(process))
        with self._physical_dpi_scope():
            rect, origin = win.RECT(), win.POINT()
            if not (self._api.GetClientRect(hwnd, ctypes.byref(rect))
                    and self._api.ClientToScreen(hwnd, ctypes.byref(origin))):
                raise CursorError("cursor_bounds_unavailable")
            dpi = self._api.GetDpiForWindow(hwnd)
        if not (thread and process.value and dpi and rect.right > 8 and rect.bottom > 8):
            raise CursorError("cursor_bounds_unavailable")
        return Foreground(hwnd, process.value, thread,
                          (origin.x, origin.y, origin.x + rect.right, origin.y + rect.bottom), dpi)

    def ensure_frame(self, frame: Foreground):
        if self.frame() != frame:
            raise CursorError("task_window_changed")

    def grab(self, frame: Foreground, rect: Rect):
        from PIL import ImageGrab

        self.ensure_frame(frame)
        l, t, r, b = rect
        points = [(l + (r - l) * x // 8, t + (b - t) * y // 8) for x in (1, 4, 7) for y in (1, 4, 7)]
        if not all(self.hit(point, frame.hwnd) for point in points):
            raise CursorError("task_window_covered")
        with self._physical_dpi_scope():
            image = ImageGrab.grab(bbox=rect, all_screens=True)
        try:
            self.ensure_frame(frame)
            if image.size != (r - l, b - t):
                raise CursorError("capture_geometry_mismatch")
        except Exception:
            image.close()
            raise
        return image

    def capture(self, frame: Foreground, rect: Rect):
        l, t, r, b = rect
        if not (inside((l, t), frame.rect) and inside((r - 1, b - 1), frame.rect) and l < r and t < b):
            raise CursorError("capture_geometry_mismatch")
        size = (r - l, b - t)
        if size[0] * size[1] > 9_000_000:
            raise CursorError("task_window_too_large")
        return self.grab(frame, rect)

    def send_left_click(self):
        send_left_pair(lambda flags, tag: submit_mouse_events(self._api.SendInput, flags, tag))

    def escape_pressed(self):
        return bool(self._api.GetAsyncKeyState(0x1B) & 0x8000)


def encode_capture(image, frame: Foreground, rect: Rect, *, min_short_edge=0):
    from PIL import Image

    size = image.size
    factor = min(960 / max(size), max(1, min_short_edge / min(size)))
    resized_size = tuple(max(1, round(length * factor)) for length in size)
    with image.resize(resized_size, Image.Resampling.LANCZOS) as resized, BytesIO() as output:
        resized.save(output, format="PNG")
        geometry = Geometry(rect[:2], size, (frame.dpi, frame.dpi), (0, 0, *size), resized.size, (0, 0, 0, 0))
        return output.getvalue(), geometry


