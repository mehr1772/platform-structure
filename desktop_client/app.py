"""Windows Desktop Client for Platform Structure.

Hotkeys:
  - Alt+L: capture active monitor under cursor and send to backend /solve
  - Hold Alt+Z: show answer dot overlay at predicted (x_1000, y_1000)
  - Alt+P: ping backend /health and show status dot
  - Alt+M: quit, clean up temporary/session files, and exit
"""

from __future__ import annotations

import argparse
import base64
import io
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

import mss
import requests
from PIL import Image
from pynput import keyboard, mouse

from key_pool import load_env_file

try:
    import tkinter as tk
except ImportError:
    tk = None  # type: ignore


@dataclass
class AnalysisResult:
    transcribed: str = ""
    subject: str = ""
    reason: str = ""
    answer_label: str = ""
    answer_text: str = ""
    confidence: float = 0.0
    x_1000: int = -1
    y_1000: int = -1


class ScreenCaptureService:
    """Captures the active monitor under the cursor and encodes PNG bytes."""

    def __init__(self) -> None:
        self._mouse = mouse.Controller()

    def capture_active_monitor(self) -> Tuple[bytes, str, int, int, int, int]:
        cx, cy = self._mouse.position
        with mss.mss() as sct:
            monitors = sct.monitors[1:] or [sct.monitors[0]]
            chosen = monitors[0]
            for mon in monitors:
                if (
                    mon["left"] <= cx < mon["left"] + mon["width"]
                    and mon["top"] <= cy < mon["top"] + mon["height"]
                ):
                    chosen = mon
                    break

            shot = sct.grab(chosen)
            img = Image.frombytes("RGB", shot.size, shot.rgb)
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=True)
            return (
                buf.getvalue(),
                "image/png",
                int(chosen["left"]),
                int(chosen["top"]),
                int(chosen["width"]),
                int(chosen["height"]),
            )


class BackendClient:
    """Communicates with the configured Backend Worker (/health, /session, /solve)."""

    def __init__(self, base_url: str, access_token: str = "") -> None:
        self.base_url = base_url.rstrip("/")
        self.access_token = access_token.strip()

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json"}
        if self.access_token and not self.access_token.startswith("<YOUR_"):
            h["Authorization"] = f"Bearer {self.access_token}"
        return h

    def health(self) -> bool:
        try:
            r = requests.get(f"{self.base_url}/health", timeout=5)
            return r.status_code == 200 and r.json().get("ok") is True
        except Exception:
            return False

    def solve_image(self, image_bytes: bytes, mime_type: str = "image/png") -> AnalysisResult:
        payload = {
            "image_base64": base64.b64encode(image_bytes).decode("ascii"),
            "mime_type": mime_type,
            "prompt": "Analyze the screenshot and return the answer and target coordinates.",
        }
        r = requests.post(
            f"{self.base_url}/solve",
            json=payload,
            headers=self._headers(),
            timeout=30,
        )
        r.raise_for_status()
        data = r.json().get("result", {})
        return AnalysisResult(
            transcribed=str(data.get("transcribed", "")),
            subject=str(data.get("subject", "")),
            reason=str(data.get("reason", "")),
            answer_label=str(data.get("answer_label", "")),
            answer_text=str(data.get("answer_text", "")),
            confidence=float(data.get("confidence", 0.0) or 0.0),
            x_1000=int(data.get("x_1000", -1)),
            y_1000=int(data.get("y_1000", -1)),
        )


class DotOverlayController:
    """Thread-safe Tkinter overlay dot controller."""

    def __init__(self) -> None:
        self._cmd_queue: queue.Queue = queue.Queue()
        self._root = None
        self._win = None
        self._canvas = None
        self._label = None

    def start_mainloop(self) -> None:
        if tk is None:
            while True:
                cmd = self._cmd_queue.get()
                if cmd[0] == "quit":
                    break
            return

        self._root = tk.Tk()
        self._root.withdraw()
        self._win = tk.Toplevel(self._root)
        self._win.overrideredirect(True)
        self._win.attributes("-topmost", True)
        try:
            self._win.attributes("-alpha", 0.9)
        except Exception:
            pass
        self._win.configure(bg="#000001")
        try:
            self._win.wm_attributes("-transparentcolor", "#000001")
        except Exception:
            pass

        self._canvas = tk.Canvas(
            self._win, width=28, height=28, bg="#000001", highlightthickness=0
        )
        self._canvas.pack()
        self._win.withdraw()

        self._poll()
        self._root.mainloop()

    def _poll(self) -> None:
        try:
            while True:
                cmd = self._cmd_queue.get_nowait()
                action = cmd[0]
                if action == "show":
                    _, x, y, color, radius = cmd
                    self._draw_dot(x, y, color, radius)
                elif action == "hide":
                    if self._win:
                        self._win.withdraw()
                elif action == "quit":
                    if self._root:
                        self._root.quit()
                        self._root.destroy()
                    return
        except queue.Empty:
            pass
        if self._root:
            self._root.after(20, self._poll)

    def _draw_dot(self, x: int, y: int, color: str, radius: int) -> None:
        if not self._win or not self._canvas:
            return
        size = radius * 2 + 4
        self._canvas.config(width=size, height=size)
        self._canvas.delete("all")
        self._canvas.create_oval(
            2, 2, size - 2, size - 2, fill=color, outline="#ffffff", width=1
        )
        self._win.geometry(f"{size}x{size}+{x - size // 2}+{y - size // 2}")
        self._win.deiconify()

    def show_dot(self, x: int, y: int, color: str = "#3b82f6", radius: int = 7) -> None:
        self._cmd_queue.put(("show", int(x), int(y), color, radius))

    def hide_all(self) -> None:
        self._cmd_queue.put(("hide",))

    def quit(self) -> None:
        self._cmd_queue.put(("quit",))


class HelperApp:
    def __init__(self, cleanup_dir: Optional[str] = None) -> None:
        load_env_file(Path(__file__).resolve().parent / ".env")
        load_env_file(Path(__file__).resolve().parent.parent / ".env")

        base_url = os.environ.get("BACKEND_BASE_URL", "https://platform-backend.mehr1772.workers.dev")
        if "example.invalid" in base_url:
            base_url = "https://platform-backend.mehr1772.workers.dev"
        access_token = os.environ.get("ACCESS_TOKEN", "")

        self.capture = ScreenCaptureService()
        self.client = BackendClient(base_url=base_url, access_token=access_token)
        self.overlay = DotOverlayController()
        self.cleanup_dir = cleanup_dir

        self.pending_coords: Optional[Tuple[int, int]] = None
        self.last_monitor_center: Tuple[int, int] = (200, 200)
        self._alt_pressed = False
        self._z_pressed = False
        self._busy = False
        self._listener: Optional[keyboard.Listener] = None

    def _on_press(self, key: keyboard.Key | keyboard.KeyCode) -> None:
        if key in (keyboard.Key.alt, keyboard.Key.alt_l, keyboard.Key.alt_r):
            self._alt_pressed = True
            return

        if not self._alt_pressed:
            return

        ch = getattr(key, "char", None)
        if not ch:
            return
        ch = ch.lower()

        if ch == "l":
            threading.Thread(target=self.on_alt_l, daemon=True).start()
        elif ch == "z" and not self._z_pressed:
            self._z_pressed = True
            self.on_alt_z_down()
        elif ch == "p":
            threading.Thread(target=self.on_alt_p, daemon=True).start()
        elif ch == "m":
            self.on_alt_m()

    def _on_release(self, key: keyboard.Key | keyboard.KeyCode) -> None:
        if key in (keyboard.Key.alt, keyboard.Key.alt_l, keyboard.Key.alt_r):
            self._alt_pressed = False
            if self._z_pressed:
                self._z_pressed = False
                self.overlay.hide_all()
            return

        ch = getattr(key, "char", None)
        if ch and ch.lower() == "z" and self._z_pressed:
            self._z_pressed = False
            self.overlay.hide_all()

    def on_alt_l(self) -> None:
        if self._busy:
            return
        self._busy = True
        try:
            img_bytes, mime, left, top, width, height = self.capture.capture_active_monitor()
            cx, cy = left + width // 2, top + height // 2
            self.last_monitor_center = (cx, cy)
            self.overlay.show_dot(cx, cy, color="#f59e0b", radius=6)
            res = self.client.solve_image(img_bytes, mime)
            if 0 <= res.x_1000 <= 1000 and 0 <= res.y_1000 <= 1000:
                px = left + int(res.x_1000 * width / 1000)
                py = top + int(res.y_1000 * height / 1000)
                self.pending_coords = (px, py)
            else:
                self.pending_coords = (cx, cy)
            self.overlay.show_dot(cx, cy, color="#22c55e", radius=6)
            time.sleep(0.35)
            self.overlay.hide_all()
        except Exception:
            cx, cy = self.last_monitor_center
            self.overlay.show_dot(cx, cy, color="#ef4444", radius=6)
            time.sleep(0.5)
            self.overlay.hide_all()
        finally:
            self._busy = False

    def on_alt_z_down(self) -> None:
        if self.pending_coords:
            self.overlay.show_dot(
                self.pending_coords[0], self.pending_coords[1], color="#3b82f6", radius=8
            )

    def on_alt_p(self) -> None:
        ok = self.client.health()
        cx, cy = self.last_monitor_center
        self.overlay.show_dot(cx, cy, color="#22c55e" if ok else "#ef4444", radius=7)
        time.sleep(0.45)
        self.overlay.hide_all()

    def on_alt_m(self) -> None:
        if self._listener:
            self._listener.stop()
        self.overlay.quit()
        if self.cleanup_dir and os.path.isdir(self.cleanup_dir):
            if os.name == "nt":
                # Delete temp directory right after Python exits
                cmd = f'ping 127.0.0.1 -n 2 > nul & rmdir /s /q "{self.cleanup_dir}"'
                subprocess.Popen(["cmd", "/c", cmd], creationflags=0x08000000)
            else:
                shutil.rmtree(self.cleanup_dir, ignore_errors=True)

    def run(self) -> None:
        self._listener = keyboard.Listener(
            on_press=self._on_press, on_release=self._on_release
        )
        self._listener.start()
        self.overlay.start_mainloop()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cleanup-dir", default="", help="Temp directory to delete on Alt+M")
    args = parser.parse_args()
    app = HelperApp(cleanup_dir=args.cleanup_dir or None)
    app.run()


if __name__ == "__main__":
    main()
