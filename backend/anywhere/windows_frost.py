"""Render a local desktop blur without continuously repainting the chat."""

import ctypes
from ctypes import wintypes
import sys
from time import monotonic

from PIL import Image, ImageFilter


_INTERVAL_MS = 100
_SETTLE_SECONDS = 0.18
_EXCLUDE_FROM_CAPTURE = 0x11
GLASS_OPACITY = 0.86


def frost_image(image, scale, bounds):
    factor = max(2, round(scale * 2))
    size = tuple(max(1, round(length / factor)) for length in image.size)
    crop = tuple(round(value / factor) for value in bounds)
    with image.resize(size, Image.Resampling.BOX) as small:
        with small.filter(ImageFilter.GaussianBlur(14 * scale / factor)) as blurred:
            with blurred.crop(crop) as pane:
                with Image.new("RGB", pane.size, "#edf3fa") as tint:
                    return Image.blend(pane, tint, 0.21)


class DesktopFrost:
    def __init__(self, form, scale, drag):
        from System.Windows.Forms import ImageLayout, Timer

        self._form = form
        self._get_scale = scale
        self._drag = drag
        self._source = None
        self._frame = None
        self._pixels = None
        self._refresh_at = None
        self._foreground = None
        self._timer = Timer()
        self._timer.Interval = _INTERVAL_MS
        self._hwnd = form.Handle.ToInt64()
        user32 = ctypes.WinDLL("user32")
        self._get_foreground = user32.GetForegroundWindow
        self._get_foreground.restype = wintypes.HWND
        self._get_foreground.argtypes = []
        self._affinity = user32.SetWindowDisplayAffinity
        self._affinity.argtypes = [wintypes.HWND, wintypes.DWORD]
        self._affinity.restype = wintypes.BOOL
        self.active = (sys.getwindowsversion().build >= 19041
                       and self._affinity(self._hwnd, _EXCLUDE_FROM_CAPTURE)
                       and self._affinity(self._hwnd, 0))
        if self.active:
            self._timer.Tick += self._tick
            form.BackgroundImageLayout = ImageLayout.Stretch
            form.LocationChanged += self.schedule
            form.ClientSizeChanged += self.schedule
            form.VisibleChanged += self.schedule
            form.FormClosed += self._close
            form.Shown += self._shown
        else:
            self._timer.Dispose()

    def _shown(self, *_event):
        self.schedule()
        self._timer.Start()

    def schedule(self, *_event):
        self._refresh_at = monotonic() + _SETTLE_SECONDS

    def _tick(self, *_event):
        foreground = self._get_foreground()
        if foreground != self._foreground:
            self._foreground = foreground
            self.schedule()
        if self._refresh_at is not None and not self._drag.dragging and monotonic() >= self._refresh_at:
            self._refresh_at = None
            self._draw()

    def _capture(self, x, y, width, height):
        from System.Drawing import Bitmap, Graphics, Rectangle
        from System.Drawing.Imaging import ImageLockMode, PixelFormat

        if self._source is None or self._source.Width != width or self._source.Height != height:
            if self._source is not None:
                self._source.Dispose()
            self._source = Bitmap(width, height, PixelFormat.Format32bppRgb)
        bitmap = self._source

        if not self._affinity(self._hwnd, _EXCLUDE_FROM_CAPTURE):
            raise OSError("Cannot exclude the chat from its own backdrop")
        try:
            graphics = Graphics.FromImage(bitmap)
            try:
                graphics.CopyFromScreen(x, y, 0, 0, bitmap.Size)
            finally:
                graphics.Dispose()
        finally:
            self._affinity(self._hwnd, 0)

        data = bitmap.LockBits(Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, bitmap.PixelFormat)
        try:
            raw = ctypes.string_at(data.Scan0.ToInt64(), data.Stride * height)
            return Image.frombytes("RGB", (width, height), raw, "raw", "BGRX", data.Stride, 1)
        finally:
            bitmap.UnlockBits(data)

    def _draw(self, *_event):
        from System.Drawing import Bitmap, Point, Rectangle
        from System.Drawing.Imaging import ImageLockMode, PixelFormat
        from System.Windows.Forms import FormWindowState, SystemInformation

        form = self._form
        if not form.Visible or form.WindowState == FormWindowState.Minimized:
            return
        if SystemInformation.HighContrast:
            self._set_frame(None)
            form.Opacity = 1.0
            return
        area = SystemInformation.VirtualScreen
        origin = form.PointToScreen(Point.Empty)
        width, height = form.ClientSize.Width, form.ClientSize.Height
        scale = self._get_scale()
        margin = round(32 * scale)
        left, top = max(area.Left, origin.X - margin), max(area.Top, origin.Y - margin)
        right = min(area.Right, origin.X + width + margin)
        bottom = min(area.Bottom, origin.Y + height + margin)
        if right <= left or bottom <= top:
            return

        x, y = origin.X - left, origin.Y - top
        try:
            with self._capture(left, top, right-left, bottom-top) as capture:
                with frost_image(capture, scale, (x, y, x+width, y+height)) as glass:
                    pixels = (glass.size, glass.tobytes("raw", "BGRX"))
                    if pixels == self._pixels:
                        return
                    frame = Bitmap(glass.width, glass.height, PixelFormat.Format32bppRgb)
                    try:
                        data = frame.LockBits(Rectangle(0, 0, glass.width, glass.height),
                                              ImageLockMode.WriteOnly, frame.PixelFormat)
                        try:
                            ctypes.memmove(data.Scan0.ToInt64(), pixels[1], len(pixels[1]))
                        finally:
                            frame.UnlockBits(data)
                    except Exception:
                        frame.Dispose()
                        raise
            self._set_frame(frame, pixels)
            if form.Opacity != GLASS_OPACITY:
                form.Opacity = GLASS_OPACITY
        except Exception:
            # Keep the last good frame when a transient capture failure occurs.
            return

    def _set_frame(self, frame, pixels=None):
        if frame is self._frame:
            return
        previous, self._frame = self._frame, frame
        self._pixels = pixels
        self._form.BackgroundImage = frame
        if previous is not None:
            previous.Dispose()

    def _close(self, *_event):
        self._timer.Stop()
        self._timer.Dispose()
        if self._source is not None:
            self._source.Dispose()
        if self._frame is not None:
            self._frame.Dispose()
