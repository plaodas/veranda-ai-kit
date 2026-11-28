"""Windowed launcher for an OS-specific desktop package."""

import threading
import webbrowser
from tkinter import StringVar, Tk, messagebox, ttk

from filelock import FileLock, Timeout

from .cli import location
from .library import Library
from .web import Server


def main():
    window = Tk()
    window.title("Veranda AI")
    panel = ttk.Frame(window, padding=24)
    panel.grid(sticky="nsew")
    status = StringVar(value="ベランダを準備しています。")
    ttk.Label(panel, text="ヨハケン研究キット No.000").grid(sticky="w", pady=(0, 12))
    ttk.Label(panel, textvariable=status, wraplength=360).grid(sticky="w", pady=(0, 12))
    destination = location()
    lock = None
    server = None

    try:
        destination.mkdir(parents=True, exist_ok=True)
        lock = FileLock(destination / ".app.lock", timeout=0)
        lock.acquire()
        library = Library(destination)
        server = Server(library)
        listener = threading.Thread(target=server.serve_forever)
        listener.start()
    except (OSError, Timeout, ValueError) as error:
        if lock:
            lock.release()
        messagebox.showerror("ベランダを開けませんでした",
                             f"別のベランダが開いていないか、保存先に書き込めるかを確認してください。\n{error}")
        window.destroy()
        return 1

    def open_browser():
        status.set(f"ブラウザで開いています。\n{server.url}")
        threading.Thread(target=webbrowser.open, args=(server.url,), daemon=True).start()

    def stop():
        with library.guard:
            if library.active:
                library.stop(library.active["run_id"])
                status.set("学習を停止し、完了した更新を保存しています。")
            else:
                status.set(f"学習は実行されていません。\n{server.url}")

    def close():
        for button in buttons:
            button.configure(state="disabled")
        stop()
        status.set("保存して終了しています。")

        def wait_for_save():
            server.shutdown()
            library.shutdown()
            listener.join()

        shutdown = threading.Thread(target=wait_for_save)
        shutdown.start()

        def finish():
            if shutdown.is_alive():
                window.after(100, finish)
                return
            server.server_close()
            lock.release()
            window.destroy()

        finish()

    actions = ttk.Frame(panel)
    actions.grid(sticky="w")
    buttons = [
        ttk.Button(actions, text=label, command=command)
        for label, command in (("ブラウザで開く", open_browser), ("栽培を停止", stop), ("終了", close))
    ]
    for index, button in enumerate(buttons):
        button.grid(row=0, column=index, padx=(0, 8))
    window.protocol("WM_DELETE_WINDOW", lambda: close() if not buttons[-1].instate(["disabled"]) else None)
    window.after_idle(open_browser)
    window.mainloop()
    return 0
