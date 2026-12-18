"""Optional Prompt Studio bridge. No weights are copied or registered as library LoRAs.

Installed as backend/lora_studio_bridge.py in Prompt Studio. Registration accepts
a short-lived capability issued by LoRA Studio, never a caller-supplied file path.
"""
import asyncio
from collections import OrderedDict
import errno
import hashlib
import ipaddress
import json
import math
from pathlib import Path
import re
import socket
import struct
import sys
import threading
import urllib.parse
import urllib.error
import urllib.request
import uuid

VERSION = 1
# Entries contain identity metadata only. A comparison can have up to 128
# columns. Keep one previous grid for quick retries without growing forever.
REGISTRY_LIMIT = 256
REGISTRY = OrderedDict()
LOCK = threading.RLock()


def _windows_trainer_absent(port):
    """Avoid Windows' slow loopback refusal only when no listener exists."""
    import ctypes

    # GetExtendedTcpTable(TCP_TABLE_OWNER_PID_LISTENER) returns a DWORD
    # count followed by MIB_TCP[6]ROW_OWNER_PID. Read only the network-order
    # local port. An IPv6 dual-stack listener can also serve 127.0.0.1.
    table = ctypes.WinDLL("iphlpapi.dll").GetExtendedTcpTable
    for family, row in ((socket.AF_INET, struct.Struct("!8xH14x")),
                        (socket.AF_INET6, struct.Struct("!20xH34x"))):
        size = ctypes.c_uint32()
        if table(None, ctypes.byref(size), False, family, 3, 0) != 122:  # ERROR_INSUFFICIENT_BUFFER
            return False
        data = ctypes.create_string_buffer(size.value)
        if table(data, ctypes.byref(size), False, family, 3, 0) != 0:
            return False
        count, = struct.unpack_from("<I", data)
        # Windows can reserve extra capacity or return trailing padding.
        if not 4 + count * row.size <= size.value <= len(data):
            return False
        if any(row.unpack_from(data, 4 + i * row.size)[0] == port for i in range(count)):
            return False
    return True


def _trainer_offline(origin):
    if sys.platform != "win32":
        return False
    try:
        return _windows_trainer_absent(urllib.parse.urlsplit(origin).port or 80)
    except (AttributeError, OSError, ValueError, struct.error):
        # If the OS cannot confirm absence, use the normal HTTP check.
        return False


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Bridge redirects are not allowed')


def local_origin(origin):
    parsed = urllib.parse.urlsplit(origin)
    if (parsed.scheme != 'http' or parsed.hostname not in {'127.0.0.1', 'localhost', '::1'}
            or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in {'', '/'}):
        raise ValueError('LoRA Studio must be a local HTTP origin')
    return origin.rstrip('/')


def checkpoint_state(path):
    stat = path.stat()
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns


def register_checkpoint(origin, token):
    origin = local_origin(origin)
    if not isinstance(token, str) or not re.fullmatch(r'[a-f0-9]{64}', token):
        raise ValueError('Invalid checkpoint capability')
    request = urllib.request.Request(origin.rstrip('/') + '/api/comparison-bridge',
        data=json.dumps({'token': token}).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(request, timeout=15) as response:
        data = json.loads(response.read(16385))
    if data.get('app') != 'lora-studio' or data.get('version') != VERSION:
        raise ValueError('Unsupported LoRA Studio bridge')
    digest = data.get('sha256', '')
    if not re.fullmatch(r'[a-f0-9]{64}', digest):
        raise ValueError('Invalid checkpoint digest')
    original = Path(data['path'])
    path = original.resolve(strict=True)
    root = Path(data['root']).resolve(strict=True)
    if (not original.is_absolute() or original != path or root != Path(data['root'])
            or root.parent.name != 'runs' or not re.fullmatch(r'[A-Za-z0-9_-]+', root.name)
            or path.suffix.lower() != '.safetensors'
            or not (path.is_relative_to(root / 'output') or path == root / 'workflow-preview.safetensors')):
        raise ValueError('Checkpoint must belong to a managed training run')
    stat = checkpoint_state(path)
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != digest or stat != checkpoint_state(path):
            raise ValueError('Run checkpoint changed')
    identity = uuid.uuid4().hex
    with LOCK:
        # Reuse the immutable identity so ComfyUI can cache weights between seeds.
        for key, item in list(REGISTRY.items()):
            if item['path'] != path:
                continue
            if item['stat'] == stat and item['digest'] == digest:
                REGISTRY.move_to_end(key)
                return key
            del REGISTRY[key]
        REGISTRY[identity] = {'path': path, 'stat': stat, 'digest': digest}
        while len(REGISTRY) > REGISTRY_LIMIT:
            REGISTRY.popitem(last=False)
    return identity


class LoraStudioCheckpoint:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'model': ('MODEL',), 'checkpoint_id': ('STRING',),
                             'strength': ('FLOAT', {'default': 1.0, 'min': -100, 'max': 100})}}

    RETURN_TYPES = ('MODEL',)
    FUNCTION = 'load'
    CATEGORY = 'Prompt Studio/integrations'

    def load(self, model, checkpoint_id, strength):
        if not math.isfinite(strength) or not -100 <= strength <= 100:
            raise ValueError('Invalid checkpoint strength')
        with LOCK:
            item = REGISTRY.get(checkpoint_id)
            if item:
                REGISTRY.move_to_end(checkpoint_id)
        if not item:
            raise ValueError('Checkpoint registration expired. Retry the comparison in LoRA Studio.')
        stat = checkpoint_state(item['path'])
        if item['stat'] != stat:
            raise ValueError('Run checkpoint changed. Create a new comparison.')
        if strength == 0:
            return (model,)
        import comfy.utils
        import comfy.sd
        if getattr(self, '_identity', None) != checkpoint_id:
            weights = comfy.utils.load_torch_file(str(item['path']), safe_load=True)
            if checkpoint_state(item['path']) != stat:
                raise ValueError('Run checkpoint changed during loading')
            self._weights = weights
            self._identity = checkpoint_id
        patched, _ = comfy.sd.load_lora_for_models(model, None, self._weights, strength, 0)
        return (patched,)


def register(server, classes, names):
    from aiohttp import web
    from . import routes
    from .generation_reservation import GenerationReservation, install_admission

    def release_owned_gpu():
        with routes._GPU_HANDOFF_LOCK:
            if routes._ACTIVE_SHARED_LLM is not None:
                result = routes._release_shared_llm_for_comfy({})
                routes._complete_comfy_handoff(result['handoff_token'])

    def track_token(token, active):
        # Existing restart/shutdown checks must see reservations between cells too.
        with routes._LLM_OPERATION_TOKENS_LOCK:
            if active:
                routes._LLM_OPERATION_TOKENS.add(token)
            else:
                routes._LLM_OPERATION_TOKENS.discard(token)

    reservation = GenerationReservation(routes._LLM_COORDINATOR, routes.CancellationToken,
        lambda: sum((list(q) for q in server.prompt_queue.get_current_queue()), []), release_owned_gpu,
        track_token=track_token)
    admission = install_admission(server, reservation)
    classes['PS_LoraStudioCheckpoint'] = LoraStudioCheckpoint
    names['PS_LoraStudioCheckpoint'] = 'LoRA Studio Comparison Checkpoint'

    def guard(request):
        try:
            local = ipaddress.ip_address(request.remote).is_loopback
        except (ValueError, TypeError):
            local = False
        host = urllib.parse.urlsplit('http://' + request.host).hostname
        if not local or host not in {'127.0.0.1', 'localhost', '::1'}:
            raise web.HTTPForbidden(text='Comparison bridge is local only')
        if request.headers.get('Origin') not in {None, 'http://' + request.host}:
            raise web.HTTPForbidden(text='Cross-origin bridge requests are not allowed')

    @server.routes.get('/promptstudio/lora-studio/capabilities')
    async def capabilities(request):
        guard(request)
        return web.json_response({'version': VERSION, 'node': 'PS_LoraStudioCheckpoint', 'generation_reservation': 1,
                                  'run_checkpoints': 1, 'training_previews': 1, 'training_handoff': 1})

    training_origin = 'http://127.0.0.1:8787'
    last_active_origin = None

    @server.routes.post('/promptstudio/lora-studio/training/connect')
    async def training_connect(request):
        nonlocal training_origin, last_active_origin
        guard(request)
        if request.content_type != 'application/json' or not 0 < (request.content_length or 0) <= 512:
            raise web.HTTPBadRequest()
        try:
            data = await request.json()
            origin = local_origin(data['origin'])
            if data.get('active', True):
                training_origin = last_active_origin = origin
            elif last_active_origin == origin:
                last_active_origin = None
        except (TypeError, KeyError, ValueError):
            raise web.HTTPBadRequest(text='Invalid LoRA Studio origin')
        return web.json_response({'connected': True})

    def training_request(action, payload):
        nonlocal last_active_origin
        origin = training_origin
        # Never cache an idle result or bypass a previously active trainer.
        if (not action and _trainer_offline(origin) and training_origin == origin
                and last_active_origin != origin):
            return {'job': None}, 200
        url = origin + '/api/generation-handoff' + ('/' + action if action else '')
        query = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        try:
            with opener.open(query, timeout=10) as response:
                result = json.loads(response.read(4096))
                if not action:
                    last_active_origin = origin if result.get('job') else None
                return result, 200
        except urllib.error.HTTPError as exc:
            if not action and exc.code == 404:
                return {'error': 'Restart LoRA Studio when its current work finishes to enable generation choices.'}, 409
            try:
                return {'error': json.loads(exc.read(4096))['error']}, exc.code
            except (KeyError, ValueError):
                pass
        except urllib.error.URLError as exc:
            if not action and last_active_origin != origin and getattr(exc.reason, 'errno', None) in {errno.ECONNREFUSED, 10061}:
                return {'job': None}, 200
        return {'error': 'Could not verify LoRA Studio training. Check its connection and retry.'}, 503

    @server.routes.get('/promptstudio/lora-studio/training')
    @server.routes.post('/promptstudio/lora-studio/training/{action}')
    async def training(request):
        action = request.match_info.get('action', '')
        payload = None
        if action:
            guard(request)
            if (action not in {'begin', 'pulse', 'finish'} or request.content_type != 'application/json'
                    or not 0 < (request.content_length or 0) <= 1024):
                raise web.HTTPBadRequest()
            payload = await request.read()
            if action == 'begin':
                try:
                    data = json.loads(payload)
                    if not isinstance(data, dict):
                        raise ValueError()
                    data['endpoint'] = local_origin('http://' + request.host)
                    payload = json.dumps(data).encode()
                except (TypeError, ValueError):
                    raise web.HTTPBadRequest(text='Invalid generation request')
        data, status = await asyncio.to_thread(training_request, action, payload)
        return web.json_response(data, status=status, headers={'Cache-Control': 'no-store'})

    @server.routes.get('/promptstudio/lora-studio/generation')
    async def generation_status(request):
        return web.json_response(reservation.status(), headers={'Cache-Control': 'no-store'})

    @server.routes.post('/promptstudio/lora-studio/generation/{action}')
    async def generation_action(request):
        guard(request)
        try:
            if request.content_type != 'application/json' or not request.content_length or request.content_length > 4096:
                raise ValueError('Use a small JSON reservation request')
            data = await request.json()
            action = request.match_info['action']
            if action == 'begin':
                comparison = data.get('comparison', '')
                if not re.fullmatch(r'[a-f0-9]{32}', str(comparison)):
                    raise ValueError('Invalid comparison identity')
                async with admission:
                    result = reservation.start(comparison)
            elif action == 'unload':
                # Keep generation admission reserved until the trainer can reclaim memory.
                if not reservation.authorized(data.get('token', '')):
                    raise ValueError('Generation reservation expired')
                await asyncio.to_thread(routes._release_comfy_models)
                if not reservation.authorized(data.get('token', '')):
                    raise ValueError('Generation reservation expired during unload')
                result = {'unloaded': True}
            elif action in {'pulse', 'end'}:
                result = reservation.pulse(data.get('token', ''), finish=action=='end')
            else:
                raise ValueError('Unknown reservation action')
            return web.json_response(result)
        except (ValueError, TypeError):
            return web.json_response({'error': 'Generation reservation unavailable or expired; wait for active work to finish and resume.'}, status=409)

    @server.routes.post('/promptstudio/lora-studio/release')
    async def release_route(request):
        guard(request)
        from . import routes

        def release_owned(_data):
            with routes._GPU_HANDOFF_LOCK:
                if routes._ACTIVE_SHARED_LLM is None:
                    # This integration does not select an LLM. Never invent a
                    # default provider and try to unload an unrelated endpoint.
                    return {'handoff_token': routes._reserve_comfy_handoff()}
                return routes._release_shared_llm_for_comfy({})
        try:
            result = await routes._run_llm_request({}, routes.LLM_PRIORITY_STUDIO,
                release_owned, prepare_for_llm=False)
            return web.json_response(result)
        except Exception:
            return web.json_response({'error': 'Prompt Studio could not release its active LLM. Wait for its current work to finish and retry.'}, status=409)

    @server.routes.post('/promptstudio/lora-studio/register')
    async def register_route(request):
        guard(request)
        try:
            if request.content_type != 'application/json' or not request.content_length or request.content_length > 4096:
                raise ValueError('Use a small JSON registration request')
            data = await request.json()
            identity = await asyncio.to_thread(register_checkpoint, data['origin'], data['token'])
            return web.json_response({'checkpoint_id': identity})
        except (ValueError, KeyError, TypeError, OSError):
            return web.json_response({'error': 'Checkpoint registration failed. Check that LoRA Studio is running on this computer and retry.'}, status=400)
