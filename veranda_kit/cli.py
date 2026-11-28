"""Run the same experiments through the browser or a terminal."""

import argparse
import json
import os
import sys
from pathlib import Path

from filelock import FileLock, Timeout

from .library import Library
from .web import serve


def location():
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "Veranda AI Kit"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Veranda AI Kit"
    return Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "veranda-ai-kit"


def cli(argv=None):
    parser = argparse.ArgumentParser(description="Veranda AI — Research Kit No.000")
    parser.add_argument("--data", type=Path, default=location(), help="ローカルの保存先")
    commands = parser.add_subparsers(dest="command")
    ui = commands.add_parser("ui")
    ui.add_argument("--port", type=int, default=0)
    ui.add_argument("--no-browser", action="store_true")
    new = commands.add_parser("new")
    new.add_argument("--name", default="")
    new.add_argument("--text", type=Path)
    new.add_argument("--source")
    new.add_argument("--validation", type=Path)
    new.add_argument("--validation-source")
    new.add_argument("--config", type=Path)
    commands.add_parser("list")
    for command in ("train", "show", "export"):
        sub = commands.add_parser(command)
        sub.add_argument("id")
        if command == "export":
            sub.add_argument("--include-generated-text", action="store_true")
    args = parser.parse_args(argv)
    args.data.mkdir(parents=True, exist_ok=True)
    with FileLock(args.data / ".app.lock", timeout=0):
        lib = Library(args.data)
        if args.command in (None, "ui"):
            serve(lib, getattr(args, "port", 0), not getattr(args, "no_browser", False))
            return
        if args.command == "new":
            body = {"name": args.name}
            if args.text:
                body["text"] = args.text.read_text(encoding="utf-8-sig")
            if args.source:
                body["source"] = args.source
            if args.validation:
                body["validation_text"] = args.validation.read_text(encoding="utf-8-sig")
            if args.validation_source:
                body["validation_source"] = args.validation_source
            if args.config:
                body["config"] = json.loads(args.config.read_text(encoding="utf-8"))
            print(lib.create(body))
            return
        if args.command == "train":
            lib.start(args.id)
            try:
                lib.wait()
            except KeyboardInterrupt:
                lib.stop(args.id)
                lib.wait()
            result = lib.detail(args.id)
            print(result["reason"])
            return int(result["state"] == "failed")
        if args.command == "show":
            value = lib.detail(args.id)
        elif args.command == "export":
            value = lib.export(args.id, args.include_generated_text)
        else:
            value = lib.list()
        print(json.dumps(value, ensure_ascii=False, indent=2))


def main():
    try:
        return cli()
    except Timeout:
        print("実験データはすでに開かれています。現在のベランダで操作してください。", file=sys.stderr)
        return 1
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
