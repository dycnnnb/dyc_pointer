"""Continue an approved Edge task with verified browser chrome and real keyboard input."""

import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .cursor import CursorError
from .foreground import normalized_name
from .windows_search import UP, _uia, literal_keys


def _ctrl(key):
    return ((0x11, 0, 0), (key, 0, 0), (key, 0, UP), (0x11, 0, UP))


def _search_text(value):
    return value[2:] if value is not None and value.startswith("? ") else value


def _matches_search_url(address, term):
    try:
        value = urlsplit(address if "://" in address else "https://" + address)
        if (value.scheme not in ("https", "http") or not value.hostname or value.username is not None
                or value.path.rstrip("/") not in ("", "/search", "/s", "/html", "/lite")):
            return False
        fields = parse_qs(value.query, max_num_fields=64)
    except ValueError:
        return False
    expected = normalized_name(term)
    return any(len(fields.get(key, ())) == 1 and normalized_name(fields[key][0]) == expected
               for key in ("q", "p", "wd", "query"))


class EdgeSearch:
    def __init__(self, desktop):
        self.desktop = desktop
        self._executables = {
            Path(directory) / "Microsoft/Edge/Application/msedge.exe"
            for variable in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432")
            if (directory := os.environ.get(variable))
        }

    def opened_frame(self, search_frame):
        hwnd = self.desktop.foreground()
        if not hwnd or hwnd in (search_frame.hwnd, self.desktop.chat_hwnd):
            return None
        current = self.desktop.frame()
        if current.hwnd == hwnd and self.desktop._process_image(current.process) in self._executables:
            return current
        return None

    def _ensure_window(self, frame):
        # Keyboard input needs stable ownership, not an unchanged browser size during startup.
        current = self.desktop.frame()
        if (current.hwnd, current.process, current.thread) != (frame.hwnd, frame.process, frame.thread):
            raise CursorError("edge_window_changed")

    def _root(self, frame):
        self._ensure_window(frame)
        AE, _, _ = _uia()
        from System import IntPtr

        root = AE.FromHandle(IntPtr(frame.hwnd))
        if root.Current.ProcessId != frame.process or root.Current.ClassName != "Chrome_WidgetWin_1":
            raise CursorError("edge_window_changed")
        return root

    def selected_tab(self, frame):
        AE, _, _ = _uia()
        from System.Windows.Automation import PropertyCondition, SelectionItemPattern, TreeScope

        root = self._root(frame)
        tabs = root.FindAll(TreeScope.Descendants, PropertyCondition(AE.ClassNameProperty, "EdgeTab"))
        selected = [tuple(tab.GetRuntimeId()) for tab in tabs if tab.Current.ProcessId == frame.process
                    and tab.GetCurrentPattern(SelectionItemPattern.Pattern).Current.IsSelected]
        self._ensure_window(frame)
        return selected[0] if len(selected) == 1 else None

    def _require_tab(self, frame, tab):
        if self.selected_tab(frame) != tab:
            raise CursorError("edge_tab_changed")

    def new_tab(self, frame, previous):
        self._require_tab(frame, previous)
        self.desktop._check_input()
        self.desktop._send_keys(_ctrl(0x54))  # Ctrl+T

    def focus_search(self, frame, tab):
        self._require_tab(frame, tab)
        self.desktop._check_input()
        self.desktop._send_keys(_ctrl(0x45))  # Ctrl+E enters search mode instead of general URL navigation.

    def address(self, frame, tab, *, focused):
        self._require_tab(frame, tab)
        AE, types, value = _uia()
        from System.Windows.Automation import PropertyCondition, TreeScope, TreeWalker

        if focused:
            item = AE.FocusedElement
        else:
            item = self._root(frame).FindFirst(TreeScope.Descendants,
                                               PropertyCondition(AE.ClassNameProperty, "OmniboxViewViews"))
        if item is None:
            return None
        props = item.Current
        if (props.ProcessId != frame.process or props.ClassName != "OmniboxViewViews"
                or props.ControlType != types.Edit or props.IsPassword or not props.IsEnabled or props.IsOffscreen):
            return None
        parent = TreeWalker.RawViewWalker.GetParent(item)
        if parent is None or parent.Current.ClassName != "LocationBarView":
            return None
        text = str(item.GetCurrentPattern(value.Pattern).Current.Value)
        self._ensure_window(frame)
        return text

    def type_search(self, frame, tab, term):
        before = self.address(frame, tab, focused=True)
        if before not in ("", "?", "? "):
            raise CursorError("edge_search_field_not_ready")
        self.desktop._check_input()
        self._ensure_window(frame)
        self.desktop._send_keys(literal_keys(" " + term if before == "?" else term))

    def search_text_verified(self, frame, tab, term):
        return _search_text(self.address(frame, tab, focused=True)) == term

    def submit(self, frame, tab, term):
        if not self.search_text_verified(frame, tab, term):
            raise CursorError("edge_search_text_not_verified")
        self.desktop._check_input()
        self._ensure_window(frame)
        self.desktop._send_keys(((0x0D, 0, 0), (0x0D, 0, UP)))

    def results_visible(self, frame, tab, term):
        address = self.address(frame, tab, focused=False)
        if not address or not _matches_search_url(address, term):
            return False
        AE, types, _ = _uia()
        from System.Windows.Automation import PropertyCondition, TreeScope

        root = self._root(frame)
        documents = root.FindAll(TreeScope.Descendants, PropertyCondition(AE.ControlTypeProperty, types.Document))
        expected = normalized_name(term)
        loaded = any(not document.Current.IsOffscreen and expected in normalized_name(str(document.Current.Name))
                     for document in documents)
        return loaded and self.selected_tab(frame) == tab
