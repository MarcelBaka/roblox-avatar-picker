"""Wersja okienkowa: ten sam backend i interfejs we własnym oknie zamiast w przeglądarce.

Budowanie .exe opisuje README.
"""

import ctypes
import msvcrt
import socket
import threading
import time

import uvicorn
import webview

import app as backend

TITLE = "Roblox Avatar Picker"


def lock_single_instance():
    """Dwa okna nadpisywałyby sobie nawzajem listę postaci, więc pozwalamy na jedno."""
    lock = open(backend.USER_DIR / "app.lock", "w")
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        text = "Aplikacja jest już otwarta.\nThe app is already open."
        ctypes.windll.user32.MessageBoxW(None, text, TITLE, 0x40)
        raise SystemExit from None
    return lock


def open_socket() -> socket.socket:
    """Port 8000, a gdy jest zajęty, dowolny wolny."""
    for port in (backend.PORT, 0):
        sock = socket.socket()
        try:
            sock.bind(("127.0.0.1", port))
            return sock
        except OSError:
            sock.close()
    raise RuntimeError("Brak wolnego portu")


def main() -> None:
    lock = lock_single_instance()
    sock = open_socket()
    # Bez konsoli nie ma dokąd pisać logów, stąd log_config=None.
    server = uvicorn.Server(uvicorn.Config(backend.app, log_config=None))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    while thread.is_alive() and not server.started:
        time.sleep(0.02)

    webview.settings["ALLOW_DOWNLOADS"] = True  # eksport Characters.luau
    webview.create_window(
        TITLE,
        f"http://127.0.0.1:{sock.getsockname()[1]}",
        width=1280,
        height=800,
        min_size=(760, 600),
    )
    # private_mode=False: okno pamięta język i ostatnią grupę.
    webview.start(private_mode=False, storage_path=str(backend.USER_DIR / "webview"))

    server.should_exit = True
    thread.join(5)
    lock.close()


if __name__ == "__main__":
    main()
