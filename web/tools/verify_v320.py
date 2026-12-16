"""Run after a /schedule/ production build. Uses a disposable local database."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

import uvicorn
from fastapi import FastAPI

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "backend"))


def run(tmp):
    os.environ.update(
        DATA_DIR=tmp, DATABASE_URL="sqlite:///" + (Path(tmp) / "db.sqlite").as_posix(),
        ENABLE_SCHEDULER="false", SYNC_ON_STARTUP="false", WEB_DIST=str(root / "web/dist"),
        ENABLE_ACCOUNTS="true", TJU_MODE="disabled", MS_CLIENT_ID="", DEMO_MODE="false",
    )
    from app import accounts, db
    from app.main import app

    db.init_db()
    with db.session_scope() as session:
        accounts.create_user(session, "localtest", "local-fixture-only")
    outer = FastAPI()
    outer.mount("/schedule", app)
    server = uvicorn.Server(uvicorn.Config(outer, host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        while thread.is_alive() and not server.started:
            time.sleep(0.05)
        port = server.servers[0].sockets[0].getsockname()[1]
        subprocess.run(["node", str(root / "web/tools/verify-v320.mjs"), str(port)], check=True)
    finally:
        server.should_exit = True
        thread.join(timeout=8)
        db.reset_engine()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(directory)
