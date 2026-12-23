"""把 VM 上最新一份每日備份抓一份到公司電腦（MTG-03，決策紀錄 D-8）。

VM 每天 02:30 備份到自己的 ~/backups/（backup-db.sh），VM 整台壞掉會一起沒有，所以這裡再存一份。
由本機 Windows 工作排程器「GamaMeetingBackupPull」每 2 小時呼叫；當天那份抓到之後就不再連線。
排程跑的是 ~/.gama-meeting-backup/pull-backup.py，repo 這份是原始碼，改了要另外複製過去才會生效。

- 一次只開一條 ssh（短時間連太多條會被擋，見 README「VM 現況」），失敗不在程式裡重試，等下一次排程。
- 連不到（人不在公司、VM 拒絕連線）只寫紀錄；超過 STALE_DAYS 天沒有新的一份才推 Telegram，一天最多一則。
- 核對過才算數：指紋跟 VM 上的一致、是 pg_dump 檔、讀得到筆數。沒過就丟掉，舊的一份都不動。
- 留最新 KEEP 份。備份含會議標題與人名，資料夾只給本人與系統管理員讀，不放 OneDrive、不進 repo。

用法：python pull-backup.py [--dest 資料夾] [--force] [--no-notify] [--log 檔案]
還原做法見專案 CLAUDE.md「地端自架 Supabase 與每日備份」。
"""
import argparse
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from datetime import datetime

VM = "gama@10.10.2.96"
SSH_KEY = os.path.expanduser("~/.ssh/id_ed25519_gama_vm")
DEST = os.path.expanduser("~/Backups/gama-meeting-room")
KEEP = 30
STALE_DAYS = 5
CHAT_ID = "916446324"
NAME = re.compile(r"^\d{8}-\d{6}$")
# 指紋走 stderr、檔案走 stdout，同一條連線就能核對
REMOTE = ('set -e; cd ~/backups; d=$(ls -d 2*-* | sort | tail -1); test -n "$d"; '
          'sha256sum "$d"/* >&2; tar -cf - "$d"')


class Unreachable(Exception):
    """連不到 VM：預期會發生，不算錯。"""


def when(name):
    return datetime.strptime(name, "%Y%m%d-%H%M%S")


def saved(dest):
    if not os.path.isdir(dest):
        return []
    return sorted(n for n in os.listdir(dest) if NAME.match(n) and os.path.isdir(os.path.join(dest, n)))


def fetch():
    cmd = ["ssh", "-i", SSH_KEY, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=10", VM, REMOTE]
    try:
        r = subprocess.run(cmd, capture_output=True, stdin=subprocess.DEVNULL, timeout=120,
                           creationflags=subprocess.CREATE_NO_WINDOW)
    except subprocess.TimeoutExpired:
        raise Unreachable("超過 120 秒沒有完成")
    err = r.stderr.decode("utf-8", "replace")
    if r.returncode == 255:   # ssh 自己的錯（連不到、被拒、金鑰不對），不是遠端指令失敗
        raise Unreachable(err.strip().splitlines()[-1] if err.strip() else "ssh 255")
    if r.returncode != 0:
        raise RuntimeError(f"VM 上的指令失敗（{r.returncode}）：{err.strip()[-300:]}")
    return r.stdout, {path: digest for digest, path in re.findall(r"^([0-9a-f]{64}) [ *](\S+)$", err, re.M)}


def unpack(raw, sums):
    """核對指紋與內容，回傳 (備份名稱, {檔名: 內容}, 筆數)。"""
    files, name = {}, None
    with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
        for m in tar:
            if m.isdir():
                continue
            parts = m.name.split("/")
            if not m.isfile() or len(parts) != 2 or not NAME.match(parts[0]) or not re.match(r"^[\w.-]+$", parts[1]):
                raise RuntimeError(f"備份裡有預期外的項目：{m.name}")
            name = parts[0]
            data = tar.extractfile(m).read()
            if sums.get(m.name) != hashlib.sha256(data).hexdigest():
                raise RuntimeError(f"指紋不符：{m.name}")
            files[parts[1]] = data
    if len(files) != len(sums):
        raise RuntimeError(f"檔案數不符：VM {len(sums)} 個、收到 {len(files)} 個")
    dumps = [n for n in files if n.endswith(".dump")]
    if not dumps or any(not files[n].startswith(b"PGDMP") for n in dumps):
        raise RuntimeError("沒有備份檔，或備份檔格式不對")
    count = re.search(r"^## 總筆數.*\r?\n(\d+)", files.get("verify.txt", b"").decode("utf-8"), re.M)
    if not count:
        raise RuntimeError("verify.txt 讀不到總筆數")
    return name, files, int(count[1])


def lock_down(path):
    """只留本人、SYSTEM、Administrators；用 SID，不在公司網域時帳號名稱解不開。"""
    system32 = os.path.join(os.environ["SystemRoot"], "System32")   # 寫全路徑：Git Bash 裡有另一支 whoami
    who = subprocess.run([os.path.join(system32, "whoami.exe"), "/user", "/fo", "csv", "/nh"], capture_output=True, check=True,
                         creationflags=subprocess.CREATE_NO_WINDOW).stdout
    sid = re.search(rb"S-1-[\d-]+", who)[0].decode()
    subprocess.run([os.path.join(system32, "icacls.exe"), path, "/inheritance:r", "/grant:r", f"*{sid}:(OI)(CI)F",
                    "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"],
                   capture_output=True, check=True, creationflags=subprocess.CREATE_NO_WINDOW)


def store(dest, name, files):
    tmp = os.path.join(dest, f".tmp-{name}")
    shutil.rmtree(tmp, ignore_errors=True)
    os.mkdir(tmp)
    for n, data in files.items():
        with open(os.path.join(tmp, n), "wb") as f:
            f.write(data)
    os.rename(tmp, os.path.join(dest, name))
    for old in saved(dest)[:-KEEP]:
        shutil.rmtree(os.path.join(dest, old))
        print(f"刪除舊備份：{old}")


def notify(dest, text):
    """一天最多一則。"""
    mark, today = os.path.join(dest, ".last-notify"), f"{datetime.now():%Y-%m-%d}"
    if os.path.exists(mark):
        with open(mark) as f:
            if f.read().strip() == today:
                return
    try:
        with open(os.path.expanduser("~/.claude/secrets/telegram.md"), encoding="utf-8") as f:
            line = next(x for x in f if "Gama_PM_Bot" in x)
        token = re.search(r"\d{6,}:[A-Za-z0-9_-]{20,}", line)[0]
        req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage",
                                     data=json.dumps({"chat_id": CHAT_ID, "text": text}).encode(),
                                     headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=20).close()
    except Exception as e:   # 例外訊息可能帶網址（含 token），只印類型
        print(f"通知沒送出：{type(e).__name__}")
        return
    with open(mark, "w") as f:
        f.write(today)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dest", default=DEST)
    ap.add_argument("--force", action="store_true", help="今天那份已經有了也重抓")
    ap.add_argument("--no-notify", action="store_true")
    ap.add_argument("--log", help="輸出附加寫到這個檔；pythonw 無視窗執行時用")
    a = ap.parse_args()
    if a.log:
        sys.stdout = sys.stderr = open(a.log, "a", encoding="utf-8", buffering=1)
    else:
        sys.stdout.reconfigure(encoding="utf-8")
    now = datetime.now()
    print(f"[{now:%Y-%m-%d %H:%M}] ", end="")
    if not os.path.isdir(a.dest):
        os.makedirs(a.dest)
        try:
            lock_down(a.dest)
        except Exception:
            os.rmdir(a.dest)   # 留著的話，下次會當成已經設好權限
            raise
    have = saved(a.dest)
    if have and when(have[-1]).date() == now.date() and not a.force:
        print(f"今天那份已經有了：{have[-1]}")
        return 0

    problem, code = None, 0
    try:
        name, files, count = unpack(*fetch())
        if name in have:
            print(f"VM 上最新的還是 {name}，已經有了")
        else:
            store(a.dest, name, files)
            print(f"成功：{name}（{count} 筆，{sum(map(len, files.values())) // 1024} KB）")
    except Unreachable as e:
        print(f"連不到 VM，下次再試：{e}")
    except Exception as e:
        problem, code = f"抓到的備份有問題，沒有存：{e}", 1
        print(problem)

    have = saved(a.dest)
    if not problem:
        # 從來沒成功過就從資料夾建立那天算起
        last = when(have[-1]) if have else datetime.fromtimestamp(os.path.getctime(a.dest))
        if (now - last).days >= STALE_DAYS:
            problem = f"已經 {(now - last).days} 天沒有新的備份（最後一份：{have[-1] if have else '沒有'}）"
            print(problem)
    if problem and not a.no_notify:
        notify(a.dest, f"會議室備份：{problem}。紀錄在 {os.path.expanduser('~/.gama-meeting-backup/pull.log')}")
    return code


if __name__ == "__main__":
    sys.exit(main())
