"""Real single-process Uvicorn/pipe tests; synthetic data, no APIs or credentials."""
import concurrent.futures
import importlib.util
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

LAUNCHER = Path(__file__).resolve().parents[1] / 'backend_launcher.py'
APP = '''import asyncio
from pathlib import Path
async def app(scope, receive, send):
    if scope['type'] == 'lifespan':
        while True:
            message = await receive()
            if message['type'] == 'lifespan.startup':
                await send({'type': 'lifespan.startup.complete'})
            elif message['type'] == 'lifespan.shutdown':
                await send({'type': 'lifespan.shutdown.complete'}); return
    else:
        Path('began').write_text('yes')
        await asyncio.sleep(0.7)
        Path('finished').write_text('flushed')
        await send({'type': 'http.response.start', 'status': 200, 'headers': []})
        await send({'type': 'http.response.body', 'body': b'done'})
'''

class OwnedFixtureProcess:
    """Observe only the fixture-reported child, captured while its parent is alive.

    Ready-file removal precedes interpreter teardown. A process handle/pidfd proves
    termination before Windows is asked to remove that process's working directory.
    """
    def __init__(self, pid):
        self.pid = pid
        self.handle = None
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes
            self.ctypes = ctypes
            self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            self.kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            self.kernel.OpenProcess.restype = wintypes.HANDLE
            self.kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            self.kernel.WaitForSingleObject.restype = wintypes.DWORD
            self.kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
            self.kernel.GetExitCodeProcess.restype = wintypes.BOOL
            self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
            self.kernel.CloseHandle.restype = wintypes.BOOL
            self.handle = self.kernel.OpenProcess(0x00100000 | 0x1000, False, pid)
            if not self.handle:
                raise ctypes.WinError(ctypes.get_last_error())
        elif sys.platform == "linux":
            self.handle = os.pidfd_open(pid)
        else:
            raise RuntimeError("Fixture process observation requires Windows or Linux")

    def is_alive(self):
        if sys.platform == "win32":
            result = self.kernel.WaitForSingleObject(self.handle, 0)
            if result == 0x102:
                return True
            if result == 0:
                return False
            raise self.ctypes.WinError(self.ctypes.get_last_error())
        import select
        return not select.select([self.handle], [], [], 0)[0]

    def wait(self, timeout):
        if sys.platform == "win32":
            from ctypes import wintypes
            result = self.kernel.WaitForSingleObject(self.handle, int(timeout * 1000))
            if result == 0x102:
                raise TimeoutError(f"Owned fixture child {self.pid} did not terminate")
            if result != 0:
                raise self.ctypes.WinError(self.ctypes.get_last_error())
            code = wintypes.DWORD()
            if not self.kernel.GetExitCodeProcess(self.handle, self.ctypes.byref(code)):
                raise self.ctypes.WinError(self.ctypes.get_last_error())
            if code.value != 0:
                raise AssertionError(f"Owned fixture child exited unsuccessfully: {code.value}")
        else:
            import select
            if not select.select([self.handle], [], [], timeout)[0]:
                raise TimeoutError(f"Owned fixture child {self.pid} did not terminate")

    def close(self):
        if self.handle is None:
            return
        handle, self.handle = self.handle, None
        if sys.platform == "win32":
            if not self.kernel.CloseHandle(handle):
                raise self.ctypes.WinError(self.ctypes.get_last_error())
        else:
            os.close(handle)


class LifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.code = self.root / 'versions' / '0.1.1'
        self.code.mkdir(parents=True)
        backend = self.code / 'backend' / 'app'
        backend.mkdir(parents=True)
        (backend / '__init__.py').touch()
        (backend / 'main.py').write_text(APP)
        shutil.copyfile(LAUNCHER, self.code / 'backend_launcher.py')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); self.port = sock.getsockname()[1]
        self.config = self.root / 'backend.runtime.json'
        self.config.write_text(json.dumps({'port': self.port, 'task_always_eager': True}))
        self.before = self.config.read_bytes()
        self.ready = self.root / 'ready'
        self.env = dict(os.environ, RUNTIME_CONFIG_PATH=str(self.config), NOTIVA_MANAGED_READY=str(self.ready))

    def wait_for(self, predicate, seconds=10):
        deadline = time.monotonic() + seconds
        while not predicate():
            if time.monotonic() >= deadline: self.fail('deadline exceeded')
            time.sleep(.025)

    def wait_for_ready(self, pid, is_alive):
        observed_ready = None
        def matching_live_pid():
            nonlocal observed_ready
            self.assertTrue(is_alive(), "Owned backend/parent exited before publishing readiness")
            try:
                marker = self.ready.read_text()
            except (FileNotFoundError, PermissionError):
                return False
            # Creation/truncation precedes the write; existence or empty/partial
            # contents do not establish readiness for this exact live child.
            if marker != str(pid):
                return False
            self.assertTrue(is_alive(), "Owned backend/parent exited while publishing readiness")
            observed_ready = marker
            return True
        self.wait_for(matching_live_pid)
        self.assertTrue(is_alive())
        self.assertEqual(observed_ready, str(pid))

    def start(self):
        process = subprocess.Popen([sys.executable, str(self.code / 'backend_launcher.py')], env=self.env,
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(lambda: process.poll() is None and (process.stdin.close(), process.wait(timeout=10)))
        self.wait_for_ready(process.pid, lambda: process.poll() is None)
        self.assertIsNone(process.poll())
        return process

    def test_eof_drains_active_write_without_nested_process_and_preserves_stable_data(self):
        process = self.start()
        with concurrent.futures.ThreadPoolExecutor() as pool:
            request = pool.submit(lambda: urllib.request.urlopen(f'http://127.0.0.1:{self.port}/', timeout=8).read())
            self.wait_for(lambda: (self.root / 'began').exists())
            process.stdin.close()
            # A bounded preparation deadline must refuse installation while this child drains.
            with self.assertRaises(subprocess.TimeoutExpired): process.wait(timeout=.1)
            self.assertEqual(request.result(timeout=8), b'done')
        self.assertEqual(process.wait(timeout=8), 0)
        self.assertEqual((self.root / 'finished').read_text(), 'flushed')
        self.assertFalse((self.code / 'runtime-data').exists())
        self.assertTrue((self.root / 'runtime-data/storage').is_dir())
        self.assertEqual(self.config.read_bytes(), self.before)
        # Once the exact owned process exited, the same config/code can be restarted safely.
        restarted = self.start(); restarted.stdin.close()
        self.assertEqual(restarted.wait(timeout=8), 0)

    def test_parent_exit_closes_owned_pipe_and_active_write_finishes(self):
        trigger = self.root / 'parent-exit'
        child_pid = self.root / 'fixture-child-pid'
        owned = None
        script = ("import os,subprocess,sys,time; "
                  "from pathlib import Path; "
                  "child=subprocess.Popen([sys.executable,sys.argv[1]],stdin=subprocess.PIPE); "
                  "publication=Path(sys.argv[3]); temporary=publication.with_suffix('.tmp'); "
                  "temporary.write_text(str(child.pid)); temporary.replace(publication); "
                  "trigger=Path(sys.argv[2]); "
                  "exec('while not trigger.exists(): time.sleep(.025)'); os._exit(0)")
        parent = subprocess.Popen([sys.executable, '-c', script, str(self.code / 'backend_launcher.py'), str(trigger), str(child_pid)],
            env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            pid = None
            def child_identity_published():
                nonlocal pid
                self.assertIsNone(parent.poll(), "Fixture parent exited before publishing child identity")
                try:
                    published = child_pid.read_text()
                except (FileNotFoundError, PermissionError):
                    return False
                # The parent renames only a fully written PID into this path.
                self.assertTrue(published.isdecimal() and int(published) > 0)
                pid = int(published)
                return True
            self.wait_for(child_identity_published)
            owned = OwnedFixtureProcess(pid)
            # Capture the exact process before readiness can fail, so finally
            # always waits/closes it even on timeout, permission errors or exit.
            self.wait_for_ready(pid, lambda: parent.poll() is None and owned.is_alive())
            with concurrent.futures.ThreadPoolExecutor() as pool:
                request = pool.submit(lambda: urllib.request.urlopen(f'http://127.0.0.1:{self.port}/', timeout=8).read())
                self.wait_for(lambda: (self.root / 'began').exists())
                trigger.touch()
                self.assertEqual(parent.wait(timeout=8), 0)
                self.assertEqual(request.result(timeout=8), b'done')
            self.wait_for(lambda: not self.ready.exists())
            self.assertEqual((self.root / 'finished').read_text(), 'flushed')
            owned.wait(timeout=10)
            with socket.socket() as probe:
                probe.settimeout(1)
                self.assertNotEqual(probe.connect_ex(('127.0.0.1', self.port)), 0)
        finally:
            trigger.touch()
            try:
                parent.wait(timeout=10)
                if owned is not None:
                    owned.wait(timeout=10)
            finally:
                if owned is not None:
                    owned.close()

    def test_external_listener_is_not_terminated(self):
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', self.port)); listener.listen()
            process = subprocess.Popen([sys.executable, str(self.code / 'backend_launcher.py')], env=self.env,
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            process.stdin.close()
            self.assertNotEqual(process.wait(timeout=10), 0)
            self.assertEqual(listener.getsockname()[1], self.port)
            self.assertFalse(self.ready.exists())

    def test_non_eager_workers_refused_in_managed_mode(self):
        self.config.write_text(json.dumps({'port': self.port, 'task_always_eager': False}))
        process = subprocess.run([sys.executable, str(self.code / 'backend_launcher.py')], env=self.env,
            input=b'', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
        self.assertNotEqual(process.returncode, 0)
        self.assertFalse(self.ready.exists())

if __name__ == '__main__': unittest.main()
