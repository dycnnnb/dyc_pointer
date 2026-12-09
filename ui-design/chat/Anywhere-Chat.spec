from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files


chat = Path(SPECPATH)
root = chat.parents[1]
ui = [(str(chat / name), "ui-design/chat") for name in ("index.html", "chat.css", "chat.js")]
ui.append((str(chat / "assets"), "ui-design/chat/assets"))

a = Analysis(
    [str(root / "Anywhere.pyw")],
    pathex=[str(root / "backend")],
    datas=ui + collect_data_files("webview") + collect_data_files("winrt", includes=["**/_table.pywinrt"]),
    hiddenimports=["webview.platforms.winforms", "webview.platforms.edgechromium", "clr", "winrt.windows.foundation.collections"],
    excludes=["numpy", "PyQt5", "PyQt6", "PySide2", "PySide6"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, a.binaries, a.datas, [], name="Anywhere-Chat", console=False)
