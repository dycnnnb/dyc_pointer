"""Compose the rounded chat window with the Windows desktop backdrop."""

import ctypes
from ctypes import wintypes
import winreg

from .windows_resize import WindowDrag


_PERSONALIZE = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
_TRANSPARENCY = "EnableTransparency"
CORNER_RADIUS = 25


def set_chat_topmost(hwnd, enabled):
    position = ctypes.WinDLL("user32").SetWindowPos
    position.restype = wintypes.BOOL
    position.argtypes = (wintypes.HWND, wintypes.HWND, *([ctypes.c_int] * 4), wintypes.UINT)
    # Changing the window order must not take focus from the search or target app.
    return bool(position(hwnd, -1 if enabled else -2, 0, 0, 0, 0, 0x13))


def enable_system_transparency():
    """Enable the Windows transparency setting for the current user at startup."""
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _PERSONALIZE) as key:
            if winreg.QueryValueEx(key, _TRANSPARENCY) == (1, winreg.REG_DWORD):
                return True
    except FileNotFoundError:
        pass
    except OSError:
        return False

    try:
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, _PERSONALIZE, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, _TRANSPARENCY, 0, winreg.REG_DWORD, 1)
    except OSError:
        return False
    return True


def configure_glass(window):
    from System.Drawing import Color, Size
    from System.Windows.Forms import Screen, SystemInformation

    native = window.native
    hwnd = native.Handle.ToInt64()
    user32 = ctypes.WinDLL("user32")
    gdi32 = ctypes.WinDLL("gdi32")
    dwm = ctypes.WinDLL("dwmapi")

    def bind(dll, name, result, *args):
        fn = getattr(dll, name)
        fn.restype = result
        fn.argtypes = args
        return fn

    rect_for = bind(user32, "GetClientRect", wintypes.BOOL, wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    dpi_for = bind(user32, "GetDpiForWindow", wintypes.UINT, wintypes.HWND)
    set_region = bind(user32, "SetWindowRgn", ctypes.c_int, wintypes.HWND, wintypes.HRGN, wintypes.BOOL)
    rounded_rect = bind(gdi32, "CreateRoundRectRgn", wintypes.HRGN, *([ctypes.c_int] * 6))
    delete = bind(gdi32, "DeleteObject", wintypes.BOOL, wintypes.HGDIOBJ)
    attribute = bind(dwm, "DwmSetWindowAttribute", ctypes.c_long, wintypes.HWND, wintypes.DWORD,
                     ctypes.c_void_p, wintypes.DWORD)

    def set_attribute(key, value):
        data = wintypes.DWORD(value)
        return attribute(hwnd, key, ctypes.byref(data), ctypes.sizeof(data)) == 0

    def round_window(*_event):
        rect = wintypes.RECT()
        if rect_for(hwnd, ctypes.byref(rect)) and rect.right > 0 and rect.bottom > 0:
            diameter = round(2 * CORNER_RADIUS * dpi_scale())
            region = rounded_rect(0, 0, rect.right + 1, rect.bottom + 1, diameter, diameter)
            if region and not set_region(hwnd, region, True):
                delete(region)

    def dpi_scale():
        return (dpi_for(hwnd) or 96) / 96

    scale = dpi_scale()
    work = Screen.FromHandle(native.Handle).WorkingArea
    width = min(work.Width, round(window.initial_width * scale))
    height = min(work.Height, round(window.initial_height * scale))
    native.ClientSize = Size(width, height)
    set_attribute(34, 0xFFFFFFFE)  # No DWM border color.
    round_window()
    native.ClientSizeChanged += round_window
    drag = WindowDrag(native, dpi_scale)
    window._anywhere_drag = drag
    if SystemInformation.HighContrast:
        set_attribute(38, 1)  # No system backdrop.
        return "opaque"

    enable_system_transparency()
    native.webview.DefaultBackgroundColor = Color.Transparent
    # DWM's Acrylic can replace the rounded surface with a solid rectangle.
    set_attribute(38, 1)
    native.BackColor = Color.FromArgb(233, 242, 251)
    from .windows_frost import DesktopFrost, GLASS_OPACITY

    frost = DesktopFrost(native, dpi_scale, drag)
    native.Opacity = GLASS_OPACITY if frost.active else 0.76
    if frost.active:
        drag.on_finished = frost.schedule
    return "frosted" if frost.active else "clear"
