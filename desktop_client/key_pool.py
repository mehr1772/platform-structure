"""API Key Pool with round-robin selection and automatic failover."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable, List, Optional, TypeVar

T = TypeVar("T")


def load_env_file(env_path: Optional[Path] = None) -> None:
    """Load key=value pairs from .env into os.environ if not already set."""
    path = env_path or Path(__file__).resolve().parent.parent / ".env"
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


class ApiKeyPool:
    def __init__(self, raw_keys: str = "") -> None:
        self.keys: List[str] = [k.strip() for k in raw_keys.split(",") if k.strip()]
        self._index: int = 0

    @classmethod
    def from_env(cls, env_var: str = "API_KEYS") -> "ApiKeyPool":
        load_env_file()
        return cls(os.environ.get(env_var, ""))

    def __len__(self) -> int:
        return len(self.keys)

    def next_key(self) -> str:
        if not self.keys:
            raise RuntimeError("No API keys configured in API_KEYS.")
        key = self.keys[self._index % len(self.keys)]
        self._index = (self._index + 1) % len(self.keys)
        return key

    def with_failover(self, fn: Callable[[str], T]) -> T:
        if not self.keys:
            raise RuntimeError("No API keys configured in API_KEYS.")
        last_err: Optional[Exception] = None
        for _ in range(len(self.keys)):
            key = self.next_key()
            try:
                return fn(key)
            except Exception as exc:
                last_err = exc
        assert last_err is not None
        raise last_err
