"""Small JSON files for local state that must survive restarts (read state, push subscriptions).

Single process, single user: a lock per process and atomic replace on write are enough.
"""

import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Any

from .config import get_settings

_lock = threading.Lock()


def state_dir() -> Path:
    configured = get_settings().state_dir
    path = Path(configured) if configured else Path(__file__).resolve().parent.parent / ".state"
    path.mkdir(parents=True, exist_ok=True)
    return path


def load(name: str, default: Any) -> Any:
    try:
        with open(state_dir() / f"{name}.json", encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(name: str, value: Any) -> None:
    directory = state_dir()
    with _lock:
        fd, tmp = tempfile.mkstemp(dir=directory, prefix=f".{name}.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(value, f)
            os.chmod(tmp, 0o600)
            os.replace(tmp, directory / f"{name}.json")
        except BaseException:
            os.unlink(tmp)
            raise
