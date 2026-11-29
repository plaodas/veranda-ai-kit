"""Use Chromium in an isolated developer QA profile via local CDP.

Requires websocket-client in the developer QA environment only.
"""

from contextlib import closing, contextmanager
import itertools
import json
import subprocess
import time
from urllib.request import urlopen

from websocket import create_connection


def wait_for(check, seconds=15):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        try:
            result = check()
            if result:
                return result
        except (FileNotFoundError, OSError, ValueError):
            pass
        time.sleep(0.05)
    raise TimeoutError("The browser did not complete the expected operation.")


@contextmanager
def browser_page(browser, url, root, extra_flags=(), on_event=None):
    profile = root / "profile"
    process = subprocess.Popen([
        str(browser), f"--user-data-dir={profile}", "--headless=new", "--disable-gpu",
        "--no-first-run", "--disable-background-networking", "--disable-component-update",
        "--disable-extensions", "--no-default-browser-check", "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0", *extra_flags, url,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        port = wait_for(lambda: int((profile / "DevToolsActivePort").read_text().splitlines()[0]))
        def find_page():
            with urlopen(f"http://127.0.0.1:{port}/json/list", timeout=5) as response:
                pages = json.load(response)
            return next((item for item in pages if item["type"] == "page" and item["url"] == url), None)

        target = wait_for(find_page)
        with closing(create_connection(target["webSocketDebuggerUrl"], timeout=40, suppress_origin=True)) as cdp:
            serial = itertools.count(1)

            def command(method, params=None):
                identifier = next(serial)
                cdp.send(json.dumps({"id": identifier, "method": method, "params": params or {}}))
                while True:
                    event = json.loads(cdp.recv())
                    if event.get("id") != identifier:
                        if on_event:
                            on_event(event)
                        continue
                    if "error" in event:
                        raise RuntimeError(event["error"])
                    return event["result"]

            def js(code):
                expression = f"""(async () => {{
                    const control = id => document.getElementById(id);
                    const until = async check => {{
                        const deadline = performance.now() + 30000;
                        while (performance.now() < deadline) {{
                            if (check()) return;
                            await new Promise(resolve => setTimeout(resolve, 10));
                        }}
                        throw new Error(control('status')?.textContent || 'UI is unavailable');
                    }};
                    {code}
                }})()"""
                result = command("Runtime.evaluate", {"expression": expression,
                                 "awaitPromise": True, "returnByValue": True})
                if "exceptionDetails" in result:
                    raise RuntimeError(result["result"].get("description", str(result["exceptionDetails"])))
                return result["result"].get("value")

            yield command, js
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
