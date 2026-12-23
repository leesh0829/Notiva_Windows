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

    def start(self):
        process = subprocess.Popen([sys.executable, str(self.code / 'backend_launcher.py')], env=self.env,
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(lambda: process.poll() is None and (process.stdin.close(), process.wait(timeout=10)))
        self.wait_for(lambda: self.ready.exists() or process.poll() is not None)
        self.assertIsNone(process.poll())
        self.assertEqual(self.ready.read_text(), str(process.pid))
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
        script = ("import os,subprocess,sys,time; "
                  "from pathlib import Path; "
                  "child=subprocess.Popen([sys.executable,sys.argv[1]],stdin=subprocess.PIPE); "
                  "trigger=Path(sys.argv[2]); "
                  "exec('while not trigger.exists(): time.sleep(.025)'); os._exit(0)")
        parent = subprocess.Popen([sys.executable, '-c', script, str(self.code / 'backend_launcher.py'), str(trigger)],
            env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            self.wait_for(self.ready.exists)
            with concurrent.futures.ThreadPoolExecutor() as pool:
                request = pool.submit(lambda: urllib.request.urlopen(f'http://127.0.0.1:{self.port}/', timeout=8).read())
                self.wait_for(lambda: (self.root / 'began').exists())
                trigger.touch()
                self.assertEqual(parent.wait(timeout=8), 0)
                self.assertEqual(request.result(timeout=8), b'done')
            self.wait_for(lambda: not self.ready.exists())
            self.assertEqual((self.root / 'finished').read_text(), 'flushed')
        finally:
            trigger.touch()
            parent.wait(timeout=10)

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
