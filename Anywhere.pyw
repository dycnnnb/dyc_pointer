"""Double-click to open the Anywhere chat in a native Windows window."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "backend"))

from anywhere.desktop_chat import main

if __name__ == "__main__":
    raise SystemExit(main())
