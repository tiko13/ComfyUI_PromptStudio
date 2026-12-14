"""Keep the optional trainer check fast without assuming a slow trainer is idle."""
import ctypes
import errno
import socket
import struct
from types import SimpleNamespace
import unittest
from unittest import mock
import urllib.error

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import backend
from backend import lora_studio_bridge as bridge


class TrainerListenerTests(unittest.TestCase):
    def test_windows_listener_tables_include_dual_stack_and_custom_ports(self):
        # Model the Windows DWORD count, MIB_TCP[6]ROW_OWNER_PID layout,
        # trailing padding and spare allocation on all CI platforms.
        listeners = {socket.AF_INET: [80, 9876], socket.AF_INET6: [8888]}

        def read_table(buffer, size, ordered, family, kind, reserved):
            self.assertEqual(kind, 3)
            stride, offset = (24, 8) if family == socket.AF_INET else (56, 20)
            ports = listeners[family]
            length = 4 + len(ports) * stride + 8
            ctypes.cast(size, ctypes.POINTER(ctypes.c_uint32))[0] = length if buffer else length + 128
            if buffer is None:
                return 122
            struct.pack_into('<I', buffer, 0, len(ports))
            for i, port in enumerate(ports):
                struct.pack_into('!H', buffer, 4 + stride * i + offset, port)
            return 0

        dll = SimpleNamespace(GetExtendedTcpTable=read_table)
        with mock.patch.object(ctypes, 'WinDLL', return_value=dll, create=True):
            self.assertTrue(bridge._windows_trainer_absent(8787))
            self.assertFalse(bridge._windows_trainer_absent(9876))
            self.assertFalse(bridge._windows_trainer_absent(8888))
            listeners[socket.AF_INET].append(8787)
            self.assertFalse(bridge._windows_trainer_absent(8787))
            dll.GetExtendedTcpTable = lambda *args: 5  # access denied
            self.assertFalse(bridge._windows_trainer_absent(8787))

    def test_unknown_or_unsupported_listener_state_falls_back_to_http(self):
        with mock.patch.object(bridge, 'sys', SimpleNamespace(platform='linux')), \
                mock.patch.object(bridge, '_windows_trainer_absent') as lookup:
            self.assertFalse(bridge._trainer_offline('http://127.0.0.1:8787'))
            lookup.assert_not_called()
        with mock.patch.object(bridge, 'sys', SimpleNamespace(platform='win32')), \
                mock.patch.object(bridge, '_windows_trainer_absent', side_effect=OSError):
            self.assertFalse(bridge._trainer_offline('http://127.0.0.1:8787'))


class TrainingBridgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_confirmed_idle_skips_http_and_active_failures_stay_blocked(self):
        app = web.Application()
        server = SimpleNamespace(app=app, routes=web.RouteTableDef())
        with mock.patch.object(backend, 'routes', mock.Mock(), create=True):
            bridge.register(server, {}, {})
        app.add_routes(server.routes)
        path = '/promptstudio/lora-studio/training'
        async with TestClient(TestServer(app)) as client:
            with mock.patch.object(bridge, '_trainer_offline', return_value=True) as offline, \
                    mock.patch.object(bridge.urllib.request, 'build_opener') as opener:
                self.assertEqual(await (await client.get(path)).json(), {'job': None})
                opener.assert_not_called()
                offline.return_value = False
                request = opener.return_value.open
                request.return_value.__enter__.return_value.read.return_value = b'{"job":"running"}'
                self.assertEqual(await (await client.get(path)).json(), {'job': 'running'})
                offline.return_value = True
                request.side_effect = urllib.error.URLError(ConnectionRefusedError(errno.ECONNREFUSED, 'offline'))
                self.assertEqual((await client.get(path)).status, 503)
                self.assertEqual((await client.post(path + '/pulse', json={'ticket': 'test'})).status, 503)
                self.assertEqual(request.call_count, 3)
