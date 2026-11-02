"""iOS device discovery, preparation and status.

Responsibilities
----------------
* Poll usbmux every 1.5 s, diff by UDID and emit ``device.added`` /
  ``device.removed``.
* Read lockdown values to build :class:`DeviceInfo` and :class:`DeviceStatus`.
* Prepare a device for location simulation: pair/trust, verify Developer Mode,
  mount the Developer Disk Image and probe the location channel
  (``legacy`` for iOS 16 and below, ``dvt`` for iOS 17 and later).
* Establish the iOS 17+ RSD tunnel with the no-root userspace backend
  (``pymobiledevice3.remote.userspace_tunnel.UserspaceRsdTunnel``, iOS 17.4+).
  On Windows, iOS 17.0-17.3 needs a running ``tunneld``; if none is reachable
  PAQESTRA reports ``E_TUNNEL_NOT_SUPPORTED`` instead of trying to elevate.
* Keep the prepared resources alive so a simulation can reuse one connection,
  and release them on disconnect / device removal / shutdown.

The pymobiledevice3 dependency is isolated behind :class:`DeviceBackend`; unit
tests replace it with an in-memory fake, so nothing here requires a real
iPhone.
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import platform
import plistlib
import shutil
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final

from .errors import AppError
from .location import (
    DvtLocationChannel,
    LegacyLocationChannel,
    translate_location_error,
)
from .logging_setup import SECRETS, get_logger
from .models import (
    DeviceInfo,
    DeviceModel,
    DeviceStatus,
    TunnelStatus,
    parse_ios_major,
    parse_ios_version,
)

logger = get_logger("devices")

#: Poll cadence required by docs/RPC.md.
DEVICE_POLL_INTERVAL_S: Final = 1.5

#: Developer Mode arrived with iOS 16.
DEVELOPER_MODE_MIN_MAJOR: Final = 16
MIN_SUPPORTED_IOS_MAJOR: Final = 16
#: Apple renamed the 2026 release to iOS 26 (skipping 19-25). Versions above 18
#: keep using the iOS 17+ DVT/RSD path, so the upper bound only guards against
#: unknown future releases.
MAX_SUPPORTED_IOS_MAJOR: Final = 26
#: First iOS version whose RSD tunnel can be built without root or tunneld.
USERSPACE_TUNNEL_MIN_MINOR: Final = 4

#: How long a user-facing connect waits for the on-device Trust dialog.
PAIR_TIMEOUT_S: Final = 120.0

#: Bound on a single lockdown query so a wedged device cannot stall the poll loop.
LOCKDOWN_QUERY_TIMEOUT_S: Final = 8.0

#: Data directory sub-paths used for DDI caching.
DDI_DIR_NAME: Final = "ddi"
DDI_CLASSIC_SUBDIR: Final = "xcode"
DDI_PERSONALIZED_SUBDIR: Final = "personalized"

LEGACY_IMAGE_TYPE: Final = "Developer"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def ios_supported(version: str | None) -> bool:
    major = parse_ios_major(version)
    return major is not None and MIN_SUPPORTED_IOS_MAJOR <= major <= MAX_SUPPORTED_IOS_MAJOR


def needs_tunnel(version: str | None) -> bool:
    major = parse_ios_major(version)
    return major is not None and major >= 17


def needs_tunneld(version: str | None) -> bool:
    """iOS 17.0-17.3 has no CoreDeviceProxy, so userspace tunnels cannot work."""
    parsed = parse_ios_version(version)
    if parsed is None:
        return False
    major, minor = parsed
    return major == 17 and minor < USERSPACE_TUNNEL_MIN_MINOR


def is_windows() -> bool:
    return platform.system() == "Windows"


def _connection_name(connection_type: str | None) -> str:
    text = str(connection_type or "").strip().lower()
    return "network" if text.startswith("net") else "usb"


def _read_attr(obj: Any, name: str, default: Any = None) -> Any:
    try:
        value = getattr(obj, name)
    except Exception:
        return default
    if value is None:
        return default
    if callable(value):
        return default
    return value


async def _call(callback: Callable[[Any], Any] | None, value: Any) -> None:
    """Invoke a sync-or-async event callback, swallowing callback failures."""
    if callback is None:
        return
    try:
        result = callback(value)
        if inspect.isawaitable(result):
            await result
    except Exception:  # pragma: no cover - event delivery must not break the manager
        logger.warning("event callback %r failed", callback, exc_info=True)


# ---------------------------------------------------------------------------
# Backend abstraction
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class TunnelHandle:
    """A connected RSD transport plus its teardown callback."""

    rsd: Any
    port: int | None
    close: Callable[[], Any]
    userspace: bool = False


@dataclass(slots=True)
class ConnectedDevice:
    """Resources kept alive between ``device.connect`` and ``device.disconnect``."""

    udid: str
    info: DeviceInfo
    version: str
    lockdown: Any = None
    rsd: Any = None
    tunnel: TunnelHandle | None = None
    dvt_provider: Any = None
    channel: Any = None
    channel_kind: str = "unavailable"
    status: DeviceStatus | None = None
    extra: dict[str, Any] = field(default_factory=dict)


class DeviceBackend:
    """Low-level pymobiledevice3 operations, isolated for testing."""

    async def list_mux_devices(self) -> list[Any]:
        raise NotImplementedError

    async def open_lockdown(
        self,
        udid: str,
        *,
        autopair: bool,
        pair_timeout: float | None = None,
        local_hostname: str | None = None,
    ) -> Any:
        raise NotImplementedError

    async def close_lockdown(self, lockdown: Any) -> None:
        raise NotImplementedError

    async def is_ddi_mounted(self, provider: Any, version: str) -> bool:
        raise NotImplementedError

    async def mount_ddi(self, provider: Any, version: str, ddi_dir: Path) -> None:
        raise NotImplementedError

    async def open_tunnel(self, udid: str, version: str) -> TunnelHandle:
        raise NotImplementedError

    async def close_tunnel(self, handle: TunnelHandle) -> None:
        raise NotImplementedError

    async def open_dvt(self, rsd: Any) -> Any:
        raise NotImplementedError

    async def close_dvt(self, provider: Any) -> None:
        raise NotImplementedError

    async def open_legacy_channel(self, lockdown: Any) -> Any:
        raise NotImplementedError

    async def open_dvt_channel(self, provider: Any) -> Any:
        raise NotImplementedError

    async def close_channel(self, channel: Any) -> None:
        raise NotImplementedError

    def classify_service_error(self, exc: BaseException) -> AppError:
        return AppError("E_SERVICE_UNAVAILABLE", detail=f"{exc.__class__.__name__}: {exc}")

    async def forget_local_pair_record(self, udid: str) -> bool:
        """Remove a stale pymobiledevice3 pairing record for one device.

        The default implementation does nothing; the real backend deletes the
        cached plist so a broken record cannot block a new Trust prompt.
        """
        del udid
        return False


class Pymobiledevice3Backend(DeviceBackend):
    """Real backend built on pymobiledevice3 11.49.0 public APIs."""

    async def list_mux_devices(self) -> list[Any]:
        try:
            from pymobiledevice3 import usbmux

            return list(await usbmux.list_devices())
        except Exception as exc:
            raise self.classify_service_error(exc) from exc

    async def open_lockdown(
        self,
        udid: str,
        *,
        autopair: bool,
        pair_timeout: float | None = None,
        local_hostname: str | None = None,
    ) -> Any:
        try:
            from pymobiledevice3.lockdown import create_using_usbmux

            return await create_using_usbmux(
                serial=udid,
                autopair=autopair,
                pair_timeout=pair_timeout,
                local_hostname=local_hostname,
            )
        except Exception as exc:
            raise self._classify_lockdown_error(exc) from exc

    async def close_lockdown(self, lockdown: Any) -> None:
        with contextlib.suppress(Exception):
            await lockdown.close()

    async def forget_local_pair_record(self, udid: str) -> bool:
        try:
            from pymobiledevice3.pair_records import create_pairing_records_cache_folder
            from pymobiledevice3.safe_paths import device_file_path

            folder = create_pairing_records_cache_folder(None)
            path = device_file_path(folder, udid, ".plist")
            if path.is_file():
                path.unlink()
                logger.info("removed stale local pairing record for %s", SECRETS.redact(udid))
                return True
        except Exception as exc:
            logger.debug("could not remove local pairing record: %r", exc)
        return False

    async def is_ddi_mounted(self, provider: Any, version: str) -> bool:
        try:
            from pymobiledevice3.services.mobile_image_mounter import (
                MobileImageMounterService,
                image_type_for_device,
            )

            image_type = image_type_for_device(provider)
            async with MobileImageMounterService(provider) as mounter:
                return bool(await mounter.is_image_mounted(image_type))
        except Exception as exc:
            self._raise_ddi_error(exc)
            return False  # pragma: no cover - _raise_ddi_error always raises

    async def mount_ddi(self, provider: Any, version: str, ddi_dir: Path) -> None:
        try:
            from pymobiledevice3.services.mobile_image_mounter import (
                AlreadyMountedError,
                PersonalizedImageMounter,
                auto_mount_developer,
                uses_personalized_image,
            )
        except Exception as exc:  # pragma: no cover - missing dependency
            raise AppError("E_DDI_UNAVAILABLE", detail=str(exc)) from exc
        ddi_dir.mkdir(parents=True, exist_ok=True)
        try:
            if not uses_personalized_image(provider):
                await auto_mount_developer(
                    provider,
                    xcode=str(ddi_dir / DDI_CLASSIC_SUBDIR),
                    version=_major_minor(version),
                )
                return
            image, build_manifest, trust_cache = await self._personalized_ddi_cache(ddi_dir)
            async with PersonalizedImageMounter(provider) as mounter:
                if await mounter.is_image_mounted(PersonalizedImageMounter.IMAGE_TYPE):
                    return
                await mounter.mount(image, build_manifest, trust_cache)
        except AlreadyMountedError:
            return
        except Exception as exc:
            self._raise_ddi_error(exc)

    async def _personalized_ddi_cache(self, ddi_dir: Path) -> tuple[Path, Path, Path]:
        """Mirror pymobiledevice3's personalized DDI download into our data dir."""
        from pymobiledevice3.services.mobile_image_mounter import (
            LATEST_DDI_BUILD_ID,
            fetch_personalized_ddi,
        )

        target = ddi_dir / DDI_PERSONALIZED_SUBDIR
        target.mkdir(parents=True, exist_ok=True)
        image = target / "Image.dmg"
        build_manifest = target / "BuildManifest.plist"
        trust_cache = target / "Image.trustcache"
        valid = image.is_file() and build_manifest.is_file() and trust_cache.is_file()
        if valid:
            try:
                metadata = plistlib.loads(build_manifest.read_bytes())
                valid = metadata.get("ProductBuildVersion") == LATEST_DDI_BUILD_ID
            except Exception:
                valid = False
        if not valid:
            library_image, library_manifest, library_trust_cache = await asyncio.to_thread(
                fetch_personalized_ddi
            )
            for source, destination in (
                (library_image, image),
                (library_manifest, build_manifest),
                (library_trust_cache, trust_cache),
            ):
                temporary = destination.with_name(destination.name + ".tmp")
                shutil.copyfile(source, temporary)
                temporary.replace(destination)
        return image, build_manifest, trust_cache

    async def open_tunnel(self, udid: str, version: str) -> TunnelHandle:
        if is_windows() and needs_tunneld(version):
            return await self._open_tunneld(udid)
        try:
            from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel

            # 17.4+ exposes CoreDeviceProxy, so the RemotePairing-over-bonjour
            # fallback would only add delay. 17.0-17.3 on non-Windows still needs it.
            fallback = not needs_tunneld(version)
            tunnel = UserspaceRsdTunnel(
                serial=udid,
                autopair=False,
                remotepairing_fallback=fallback,
            )
            rsd = await tunnel.aopen()
        except Exception as exc:
            raise self._classify_tunnel_error(exc, version) from exc
        return TunnelHandle(
            rsd=rsd,
            port=_rsd_port(rsd),
            close=tunnel.aclose,
            userspace=True,
        )

    async def _open_tunneld(self, udid: str) -> TunnelHandle:
        try:
            from pymobiledevice3.tunneld.api import get_tunneld_device_by_udid
        except Exception as exc:  # pragma: no cover - missing dependency
            raise AppError("E_TUNNEL_NOT_SUPPORTED", detail=str(exc)) from exc
        try:
            rsd = await get_tunneld_device_by_udid(udid)
        except Exception as exc:
            if exc.__class__.__name__ in ("TunneldConnectionError", "ConnectionError", "OSError"):
                raise AppError(
                    "E_TUNNEL_NOT_SUPPORTED",
                    message="iOS 17.0-17.3 on Windows requires tunneld",
                    detail=(
                        "No tunneld instance is reachable on 127.0.0.1:49151 and this iOS version "
                        f"has no userspace tunnel support ({exc.__class__.__name__}: {exc})"
                    ),
                ) from exc
            raise self._classify_tunnel_error(exc, "") from exc
        if rsd is None:
            raise AppError(
                "E_TUNNEL_FAILED",
                message="tunneld is running but has no tunnel for this device",
                detail=f"tunneld serves no tunnel for {SECRETS.redact(udid)}",
            )
        return TunnelHandle(rsd=rsd, port=_rsd_port(rsd), close=rsd.close, userspace=False)

    async def close_tunnel(self, handle: TunnelHandle) -> None:
        try:
            result = handle.close()
            if inspect.isawaitable(result):
                await result
        except Exception:
            pass

    async def open_dvt(self, rsd: Any) -> Any:
        try:
            from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider

            provider = DvtProvider(rsd)
            await provider.connect()
            return provider
        except Exception as exc:
            raise translate_location_error(exc, context="opening DVT provider") from exc

    async def close_dvt(self, provider: Any) -> None:
        with contextlib.suppress(Exception):
            await provider.close()

    async def open_legacy_channel(self, lockdown: Any) -> Any:
        try:
            from pymobiledevice3.services.simulate_location import DtSimulateLocation
        except Exception:  # pragma: no cover - missing dependency
            DtSimulateLocation = None
        service_name = DtSimulateLocation.SERVICE_NAME if DtSimulateLocation else None
        channel = LegacyLocationChannel(lockdown, service_name=service_name)
        await channel.open()
        return channel

    async def open_dvt_channel(self, provider: Any) -> Any:
        channel = DvtLocationChannel(provider)
        await channel.open()
        return channel

    async def close_channel(self, channel: Any) -> None:
        with contextlib.suppress(Exception):
            await channel.close()

    # -- error mapping -----------------------------------------------------

    def classify_service_error(self, exc: BaseException) -> AppError:
        if isinstance(exc, AppError):
            return exc
        name = exc.__class__.__name__
        if name in ("DeviceNotFoundError", "NoDeviceConnectedError"):
            return AppError("E_DEVICE_NOT_FOUND", detail=f"{name}: {exc}", retriable=True)
        if name in (
            "ConnectionFailedToUsbmuxdError",
            "ConnectionFailedError",
            "MuxException",
            "MuxVersionError",
            "OSError",
            "FileNotFoundError",
            "ConnectionRefusedError",
        ):
            return AppError("E_SERVICE_UNAVAILABLE", detail=f"{name}: {exc}")
        return AppError("E_SERVICE_UNAVAILABLE", detail=f"{name}: {exc}")

    def _classify_lockdown_error(self, exc: BaseException) -> AppError:
        if isinstance(exc, AppError):
            return exc
        name = exc.__class__.__name__
        if name in (
            "NotPairedError",
            "PairingError",
            "PairingDialogResponsePendingError",
            "UserDeniedPairingError",
            "FatalPairingError",
            "InvalidHostIDError",
        ):
            return AppError("E_DEVICE_NOT_TRUSTED", detail=f"{name}: {exc}", retriable=True)
        if name in ("ConnectionFailedToUsbmuxdError", "MuxException", "OSError"):
            return AppError("E_SERVICE_UNAVAILABLE", detail=f"{name}: {exc}")
        if name in ("ConnectionTerminatedError", "ConnectionError", "DeviceNotFoundError"):
            return AppError("E_DEVICE_NOT_FOUND", detail=f"{name}: {exc}", retriable=True)
        return AppError("E_DEVICE_NOT_FOUND", detail=f"{name}: {exc}", retriable=True)

    def _raise_ddi_error(self, exc: BaseException) -> None:
        if isinstance(exc, AppError):
            raise exc
        name = exc.__class__.__name__
        if name == "DeveloperModeIsNotEnabledError":
            raise AppError("E_DEVELOPER_MODE_DISABLED", detail=f"{name}: {exc}") from exc
        if name in (
            "DeveloperDiskImageNotFoundError",
            "MissingManifestError",
            "NoSuchBuildIdentityError",
            "AlreadyMountedError",
        ):
            raise AppError("E_DDI_UNAVAILABLE", detail=f"{name}: {exc}") from exc
        if name in ("NotPairedError",):
            raise AppError("E_DEVICE_NOT_TRUSTED", detail=f"{name}: {exc}", retriable=True) from exc
        if name in (
            "ConnectionTerminatedError",
            "ConnectionError",
            "ConnectionResetError",
            "MuxException",
            "DeviceNotFoundError",
        ):
            raise AppError("E_DEVICE_DISCONNECTED", detail=f"{name}: {exc}") from exc
        module = exc.__class__.__module__
        if module.startswith("requests") or name in ("URLError", "HTTPError", "TimeoutError"):
            raise AppError(
                "E_DDI_UNAVAILABLE",
                detail=f"could not download the Developer Disk Image: {name}: {exc}",
            ) from exc
        raise AppError("E_DDI_MOUNT_FAILED", detail=f"{name}: {exc}") from exc

    def _classify_tunnel_error(self, exc: BaseException, version: str) -> AppError:
        if isinstance(exc, AppError):
            return exc
        name = exc.__class__.__name__
        if name in ("UserspaceTunnelUnavailableError", "TunneldConnectionError"):
            return AppError("E_TUNNEL_NOT_SUPPORTED", detail=f"{name}: {exc}")
        if name in ("AccessDeniedError", "PermissionError"):
            return AppError("E_TUNNEL_NOT_SUPPORTED", detail=f"{name}: {exc}")
        if name in ("NotPairedError",):
            return AppError("E_DEVICE_NOT_TRUSTED", detail=f"{name}: {exc}", retriable=True)
        if name in (
            "ConnectionTerminatedError",
            "ConnectionError",
            "ConnectionResetError",
            "MuxException",
            "DeviceNotFoundError",
        ):
            return AppError("E_DEVICE_DISCONNECTED", detail=f"{name}: {exc}", retriable=True)
        if name in ("TimeoutError", "CancelledError"):
            return AppError("E_TIMEOUT", detail=f"{name}: {exc}", retriable=True)
        return AppError(
            "E_TUNNEL_FAILED",
            detail=f"{name}: {exc} (iOS {version or 'unknown'})",
            retriable=True,
        )


def _rsd_port(rsd: Any) -> int | None:
    service = getattr(rsd, "service", None)
    address = getattr(service, "address", None)
    if isinstance(address, tuple) and len(address) >= 2:
        try:
            return int(address[1])
        except (TypeError, ValueError):
            return None
    return None


def _major_minor(version: str) -> str:
    parsed = parse_ios_version(version)
    if parsed is None:
        return version
    return f"{parsed[0]}.{parsed[1]}"


# ---------------------------------------------------------------------------
# Device manager
# ---------------------------------------------------------------------------


class DeviceManager:
    """Discovery, preparation and channel lifecycle for connected iOS devices."""

    def __init__(
        self,
        backend: DeviceBackend,
        data_dir: Path,
        *,
        poll_interval_s: float = DEVICE_POLL_INTERVAL_S,
        on_device_added: Callable[[DeviceInfo], Any] | None = None,
        on_device_removed: Callable[[str], Any] | None = None,
        on_status: Callable[[DeviceStatus], Any] | None = None,
        on_tunnel: Callable[[TunnelStatus], Any] | None = None,
        on_error: Callable[[AppError], Any] | None = None,
    ) -> None:
        self._backend = backend
        self.data_dir = Path(data_dir)
        self.ddi_dir = self.data_dir / DDI_DIR_NAME
        self.poll_interval_s = poll_interval_s
        self.on_device_added = on_device_added
        self.on_device_removed = on_device_removed
        self.on_status = on_status
        self.on_tunnel = on_tunnel
        self.on_error = on_error
        self._sessions: dict[str, ConnectedDevice] = {}
        self._info_cache: dict[str, DeviceInfo] = {}
        self._known: dict[str, DeviceInfo] = {}
        self._connect_locks: dict[str, asyncio.Lock] = {}
        self._monitor_task: asyncio.Task[None] | None = None
        self._monitoring = False
        self._closed = False

    # -- discovery ---------------------------------------------------------

    async def list_devices(self) -> tuple[list[DeviceInfo], bool, str]:
        """Return ``(devices, service_available, service_detail)``."""
        try:
            mux_devices = await self._backend.list_mux_devices()
        except Exception as exc:
            error = self._backend.classify_service_error(exc)
            logger.warning("usbmux is unavailable: %s", error.detail or error.message)
            return [], False, f"{error.message}. {error.hint}"
        devices: list[DeviceInfo] = []
        for mux_device in mux_devices:
            udid = str(getattr(mux_device, "serial", "") or "")
            if not udid:
                continue
            connection = _connection_name(getattr(mux_device, "connection_type", "USB"))
            info = self._info_cache.get(udid)
            if info is None or info.connection != connection:
                info = await self._query_info(udid, connection)
                self._info_cache[udid] = info
            SECRETS.register(udid)
            devices.append(info)
        devices.sort(key=lambda item: item.udid)
        return devices, True, "usbmux is available"

    async def _query_info(self, udid: str, connection: str) -> DeviceInfo:
        lockdown: Any = None
        try:
            lockdown = await asyncio.wait_for(
                self._backend.open_lockdown(udid, autopair=False),
                timeout=LOCKDOWN_QUERY_TIMEOUT_S,
            )
            all_values = _read_attr(lockdown, "all_values", {}) or {}
            product_type = str(
                _read_attr(lockdown, "product_type", None) or all_values.get("ProductType") or ""
            )
            device_name = str(all_values.get("DeviceName") or "")
            display_name = _read_attr(lockdown, "display_name", None)
            ios_version = str(
                _read_attr(lockdown, "product_version", None)
                or all_values.get("ProductVersion")
                or ""
            )
            return DeviceInfo(
                udid=udid,
                name=str(display_name or device_name or ""),
                model=DeviceModel(
                    identifier=product_type,
                    name=str(display_name or device_name or product_type or "iOS Device"),
                    product_type=product_type,
                ),
                ios_version=ios_version,
                connection=connection,
            )
        except Exception as exc:
            logger.debug("lockdown query failed for %s: %r", SECRETS.redact(udid), exc)
            return DeviceInfo(
                udid=udid,
                name="",
                model=DeviceModel(identifier="", name="iOS Device", product_type=""),
                ios_version="",
                connection=connection,
            )
        finally:
            if lockdown is not None:
                await self._backend.close_lockdown(lockdown)

    async def _require_device(self, udid: str) -> DeviceInfo:
        cached = self._info_cache.get(udid)
        if cached is not None:
            return cached
        devices, available, detail = await self.list_devices()
        if not available:
            raise AppError("E_SERVICE_UNAVAILABLE", detail=detail)
        for info in devices:
            if info.udid == udid:
                return info
        raise AppError(
            "E_DEVICE_NOT_FOUND",
            message="The requested device is not connected",
            detail=f"no device with UDID {SECRETS.redact(udid)} is visible over usbmux",
        )

    def _lock_for(self, udid: str) -> asyncio.Lock:
        lock = self._connect_locks.get(udid)
        if lock is None:
            lock = asyncio.Lock()
            self._connect_locks[udid] = lock
        return lock

    async def run_monitor(self) -> None:
        """Poll usbmux until the manager shuts down; emit add/remove events."""
        self._monitoring = True
        while self._monitoring:
            try:
                devices, available, _detail = await self.list_devices()
                if available:
                    await self._apply_diff(devices)
            except asyncio.CancelledError:
                raise
            except Exception:  # pragma: no cover - defensive
                logger.warning("device poll failed", exc_info=True)
            await asyncio.sleep(self.poll_interval_s)

    def start_monitor(self) -> None:
        if self._monitor_task is None or self._monitor_task.done():
            self._monitor_task = asyncio.create_task(
                self.run_monitor(), name="paqestra-device-poll"
            )

    async def stop_monitor(self) -> None:
        self._monitoring = False
        task, self._monitor_task = self._monitor_task, None
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

    async def _apply_diff(self, devices: list[DeviceInfo]) -> None:
        current = {info.udid: info for info in devices}
        added = [info for udid, info in current.items() if udid not in self._known]
        removed = [udid for udid in self._known if udid not in current]
        self._known = current
        for info in added:
            logger.info("device added: %s", SECRETS.redact(info.udid))
            await _call(self.on_device_added, info)
        for udid in removed:
            logger.info("device removed: %s", SECRETS.redact(udid))
            session = self._sessions.get(udid)
            if session is not None:
                # Let the service stop the simulation while the channel is still open.
                await _call(self.on_device_removed, udid)
                await self._close_session(session)
                status = DeviceStatus(
                    udid=udid,
                    connected=False,
                    trusted=None,
                    developer_mode=None,
                    ddi_mounted=None,
                    tunnel="idle",
                    location_channel="unavailable",
                    message="Device disconnected",
                )
                await _call(self.on_status, status)
            else:
                await _call(self.on_device_removed, udid)

    # -- status ------------------------------------------------------------

    async def get_status(self, udid: str) -> DeviceStatus:
        session = self._sessions.get(udid)
        if session is not None and session.status is not None:
            return session.status
        info = await self._require_device(udid)
        lockdown: Any = None
        try:
            lockdown = await self._backend.open_lockdown(udid, autopair=False)
            trusted = await self._validate_pairing(lockdown)
            version = str(_read_attr(lockdown, "product_version", "") or info.ios_version)
            major = parse_ios_major(version)
            developer_mode = await self._developer_mode(lockdown, major)
            # No session means the device is reachable and trusted but has not
            # been prepared yet: the tunnel/DDI/DVT channel only exist after an
            # explicit Connect. Reporting connected=True here made the UI show a
            # green "Connected" card with an unavailable location channel.
            ddi_mounted = None
            if trusted and major is not None and major <= 16:
                with contextlib.suppress(Exception):
                    ddi_mounted = await self._backend.is_ddi_mounted(lockdown, version)
            return DeviceStatus(
                udid=udid,
                connected=False,
                trusted=trusted,
                developer_mode=developer_mode,
                ddi_mounted=ddi_mounted,
                tunnel="idle",
                location_channel="unavailable",
                message=self._status_message(version, trusted, developer_mode),
            )
        finally:
            if lockdown is not None:
                await self._backend.close_lockdown(lockdown)

    async def _validate_pairing(self, lockdown: Any) -> bool:
        paired = bool(_read_attr(lockdown, "paired", False))
        if paired:
            return True
        try:
            return bool(await lockdown.validate_pairing())
        except Exception:
            return False

    async def _developer_mode(self, lockdown: Any, major: int | None) -> bool | None:
        if major is None or major < DEVELOPER_MODE_MIN_MAJOR:
            return None
        try:
            return bool(await lockdown.get_developer_mode_status())
        except Exception:
            return None

    @staticmethod
    def _status_message(version: str, trusted: bool, developer_mode: bool | None) -> str:
        if not trusted:
            return "Device is not trusted; unlock it and tap Trust"
        if developer_mode is False:
            return "Developer Mode is disabled"
        return f"Ready to connect (iOS {version or 'unknown'})"

    # -- connect / disconnect ---------------------------------------------

    async def connect(self, udid: str) -> DeviceStatus:
        async with self._lock_for(udid):
            session = self._sessions.get(udid)
            if session is not None and session.status is not None:
                return session.status
            info = await self._require_device(udid)
            lockdown: Any = None
            tunnel: TunnelHandle | None = None
            dvt_provider: Any = None
            channel: Any = None
            channel_kind = "unavailable"
            version = ""
            developer_mode: bool | None = None
            ddi_mounted: bool | None = None
            try:
                try:
                    lockdown = await self._open_paired_lockdown(udid)
                except AppError:
                    raise
                except Exception as exc:
                    raise self._backend.classify_service_error(exc) from exc
                trusted = await self._validate_pairing(lockdown)
                if not trusted:
                    raise AppError(
                        "E_DEVICE_NOT_TRUSTED",
                        message="Device is not trusted",
                        detail=(
                            "the on-device Trust dialog was not accepted; unlock the iPhone "
                            "and tap Trust"
                        ),
                    )
                version = str(_read_attr(lockdown, "product_version", "") or "")
                major = parse_ios_major(version)
                if major is None or not ios_supported(version):
                    raise AppError(
                        "E_IOS_UNSUPPORTED",
                        message=f"iOS {version or 'unknown'} is not supported",
                        detail=(
                            f"PAQESTRA supports iOS {MIN_SUPPORTED_IOS_MAJOR} through "
                            f"{MAX_SUPPORTED_IOS_MAJOR}; reported version: {version!r}"
                        ),
                    )
                developer_mode = await self._developer_mode(lockdown, major)
                if developer_mode is False:
                    raise AppError(
                        "E_DEVELOPER_MODE_DISABLED",
                        detail=f"DeveloperModeStatus is disabled on iOS {version}",
                    )
                if major <= 16:
                    ddi_mounted = await self._ensure_ddi(lockdown, version)
                    channel = await self._open_channel("legacy", lockdown)
                    channel_kind = "legacy"
                else:
                    await self._emit_tunnel(
                        TunnelStatus(
                            udid=udid,
                            status="starting",
                            detail=f"Establishing RSD tunnel for iOS {version}",
                            port=None,
                        )
                    )
                    try:
                        tunnel = await self._backend.open_tunnel(udid, version)
                    except AppError as exc:
                        await self._emit_tunnel(
                            TunnelStatus(
                                udid=udid,
                                status="failed",
                                detail=exc.detail or exc.message,
                                port=None,
                            )
                        )
                        raise
                    rsd = tunnel.rsd
                    await self._emit_tunnel(
                        TunnelStatus(
                            udid=udid,
                            status="up",
                            detail="RSD tunnel established",
                            port=tunnel.port,
                        )
                    )
                    rsd_version = str(_read_attr(rsd, "product_version", version) or version)
                    try:
                        ddi_mounted = await self._ensure_ddi(rsd, rsd_version)
                        dvt_provider = await self._backend.open_dvt(rsd)
                        channel = await self._open_channel("dvt", dvt_provider)
                    except AppError:
                        await self._emit_tunnel(
                            TunnelStatus(
                                udid=udid,
                                status="failed",
                                detail=(
                                    "RSD tunnel is up but the developer services are unavailable "
                                    "(Developer Disk Image or DVT channel)"
                                ),
                                port=tunnel.port,
                            )
                        )
                        raise
                    channel_kind = "dvt"
                status = DeviceStatus(
                    udid=udid,
                    connected=True,
                    trusted=True,
                    developer_mode=developer_mode,
                    ddi_mounted=ddi_mounted,
                    tunnel="up" if tunnel is not None else "idle",
                    location_channel=channel_kind,
                    message=f"Connected over {info.connection} (iOS {version})",
                )
                connected = ConnectedDevice(
                    udid=udid,
                    info=info,
                    version=version,
                    lockdown=lockdown,
                    rsd=tunnel.rsd if tunnel is not None else None,
                    tunnel=tunnel,
                    dvt_provider=dvt_provider,
                    channel=channel,
                    channel_kind=channel_kind,
                    status=status,
                )
                self._sessions[udid] = connected
                refreshed = await self._refresh_info(lockdown, udid, info.connection)
                if refreshed is not None:
                    connected.info = refreshed
                    self._info_cache[udid] = refreshed
                await _call(self.on_status, status)
                return status
            except BaseException:
                await self._release(
                    channel=channel,
                    dvt_provider=dvt_provider,
                    tunnel=tunnel,
                    lockdown=lockdown,
                )
                raise

    async def _open_paired_lockdown(self, udid: str) -> Any:
        """Open lockdownd and make sure this host is actually paired.

        Two failure modes are common on Windows and neither requires the user to
        reset the phone:

        * a stale local pair record was cached by an older run/tool, or
        * the device still knows the host ID generated from the computer name but
          a different host certificate, so no Trust prompt is shown.

        In both cases the local record is dropped and one retry is made with a
        fresh, unique HostID so iOS presents the Trust dialog again.
        """
        try:
            lockdown = await self._backend.open_lockdown(
                udid, autopair=True, pair_timeout=PAIR_TIMEOUT_S
            )
            if await self._validate_pairing(lockdown):
                return lockdown
            await self._backend.close_lockdown(lockdown)
        except AppError as exc:
            if exc.code != "E_DEVICE_NOT_TRUSTED":
                raise
        except Exception as exc:
            raise self._backend.classify_service_error(exc) from exc

        removed = await self._backend.forget_local_pair_record(udid)
        logger.info("pairing retry after clearing local record (removed=%s)", removed)
        return await self._backend.open_lockdown(
            udid,
            autopair=True,
            pair_timeout=PAIR_TIMEOUT_S,
            local_hostname=f"paqestra-{uuid.uuid4().hex[:12]}",
        )

    async def _ensure_ddi(self, provider: Any, version: str) -> bool | None:
        try:
            if await self._backend.is_ddi_mounted(provider, version):
                logger.info("Developer Disk Image already mounted for iOS %s", version)
                return True
        except Exception as exc:
            logger.debug("DDI mount state is unknown: %r", exc)
        try:
            await self._backend.mount_ddi(provider, version, self.ddi_dir)
        except AppError:
            raise
        except Exception as exc:
            raise AppError("E_DDI_MOUNT_FAILED", detail=f"{exc.__class__.__name__}: {exc}") from exc
        try:
            return bool(await self._backend.is_ddi_mounted(provider, version))
        except Exception:
            return None

    async def _open_channel(self, kind: str, provider: Any) -> Any:
        try:
            if kind == "legacy":
                return await self._backend.open_legacy_channel(provider)
            return await self._backend.open_dvt_channel(provider)
        except AppError:
            raise
        except Exception as exc:
            raise translate_location_error(exc, context=f"opening {kind} location channel") from exc

    async def _refresh_info(self, lockdown: Any, udid: str, connection: str) -> DeviceInfo | None:
        all_values = _read_attr(lockdown, "all_values", {}) or {}
        product_type = str(
            _read_attr(lockdown, "product_type", None) or all_values.get("ProductType") or ""
        )
        device_name = str(all_values.get("DeviceName") or "")
        display_name = _read_attr(lockdown, "display_name", None)
        ios_version = str(_read_attr(lockdown, "product_version", "") or "")
        if not (product_type or device_name or ios_version):
            return None
        return DeviceInfo(
            udid=udid,
            name=str(display_name or device_name or ""),
            model=DeviceModel(
                identifier=product_type,
                name=str(display_name or device_name or product_type or "iOS Device"),
                product_type=product_type,
            ),
            ios_version=ios_version,
            connection=connection,
        )

    async def disconnect(self, udid: str) -> None:
        session = self._sessions.pop(udid, None)
        if session is None:
            return
        await self._close_session(session)
        status = DeviceStatus(
            udid=udid,
            connected=False,
            trusted=None,
            developer_mode=None,
            ddi_mounted=None,
            tunnel="idle",
            location_channel="unavailable",
            message="Device handle released",
        )
        await _call(self.on_status, status)

    async def _close_session(self, session: ConnectedDevice) -> None:
        self._sessions.pop(session.udid, None)
        await self._release(
            channel=session.channel,
            dvt_provider=session.dvt_provider,
            tunnel=session.tunnel,
            lockdown=session.lockdown,
        )
        session.channel = None
        session.dvt_provider = None
        session.tunnel = None
        session.lockdown = None

    async def _release(
        self,
        *,
        channel: Any = None,
        dvt_provider: Any = None,
        tunnel: TunnelHandle | None = None,
        lockdown: Any = None,
    ) -> None:
        if channel is not None:
            await self._backend.close_channel(channel)
        if dvt_provider is not None:
            await self._backend.close_dvt(dvt_provider)
        if tunnel is not None:
            await self._backend.close_tunnel(tunnel)
        if lockdown is not None:
            await self._backend.close_lockdown(lockdown)

    async def _emit_tunnel(self, status: TunnelStatus) -> None:
        await _call(self.on_tunnel, status)

    # -- location channel access ------------------------------------------

    async def resolve_session(self, udid: str | None = None) -> ConnectedDevice:
        """Return a prepared device session, connecting it when necessary."""
        if udid is not None:
            session = self._sessions.get(udid)
            if session is not None and session.channel is not None:
                return session
            await self.connect(udid)
            session = self._sessions.get(udid)
            if session is None or session.channel is None:
                raise AppError(
                    "E_LOCATION_SERVICE_UNAVAILABLE",
                    detail=f"no location channel for {SECRETS.redact(udid)}",
                )
            return session
        if self._sessions:
            # Same time only one simulation; use the prepared device.
            return next(iter(self._sessions.values()))
        devices, available, detail = await self.list_devices()
        if not available:
            raise AppError("E_SERVICE_UNAVAILABLE", detail=detail)
        if not devices:
            raise AppError(
                "E_DEVICE_NOT_FOUND",
                message="No iOS device is connected",
                detail="connect an iPhone over USB, unlock it and retry",
            )
        if len(devices) > 1:
            raise AppError(
                "E_INVALID_PARAMS",
                message="Multiple iOS devices are connected",
                detail="specify udid to choose the device to simulate on",
            )
        await self.connect(devices[0].udid)
        session = self._sessions.get(devices[0].udid)
        if session is None or session.channel is None:
            raise AppError("E_LOCATION_SERVICE_UNAVAILABLE")
        return session

    async def get_location_channel(self, udid: str | None = None) -> Any:
        session = await self.resolve_session(udid)
        if session.channel is None:
            raise AppError("E_LOCATION_SERVICE_UNAVAILABLE")
        return session.channel

    def prepared_udids(self) -> list[str]:
        return list(self._sessions)

    async def clear_location(self, udid: str | None = None) -> bool:
        """Best-effort clear on an already prepared device; no auto-connect."""
        session: ConnectedDevice | None
        if udid is not None:
            session = self._sessions.get(udid)
        else:
            session = next(iter(self._sessions.values()), None)
        if session is None or session.channel is None:
            return False
        try:
            await session.channel.clear()
            return True
        except Exception as exc:
            logger.warning("best-effort location clear failed: %r", exc)
            return False

    async def probe_location_channel(self, udid: str | None) -> tuple[str, str]:
        """Diagnostics probe: ``(status, detail)`` with status ok/warn/error/skipped."""
        try:
            if udid is None:
                devices, available, detail = await self.list_devices()
                if not available:
                    return "error", detail
                if not devices:
                    return "skipped", "no device is connected"
                if len(devices) > 1:
                    return "skipped", "multiple devices are connected; select one"
                udid = devices[0].udid
            session = self._sessions.get(udid)
            if session is not None and session.channel is not None:
                return "ok", f"{session.channel_kind} location channel is open"
            info = await self._require_device(udid)
            lockdown: Any = None
            try:
                lockdown = await self._backend.open_lockdown(udid, autopair=False)
                if not await self._validate_pairing(lockdown):
                    return "skipped", "device is not trusted"
                version = str(_read_attr(lockdown, "product_version", "") or info.ios_version)
                major = parse_ios_major(version)
                if major is not None and major >= 17:
                    return (
                        "skipped",
                        "iOS 17+ needs an RSD tunnel; connect the device first to test the DVT "
                        "location service",
                    )
                try:
                    mounted = await self._backend.is_ddi_mounted(lockdown, version)
                except Exception:
                    mounted = False
                if not mounted:
                    return "warn", "Developer Disk Image is not mounted yet"
                channel = await self._backend.open_legacy_channel(lockdown)
                await self._backend.close_channel(channel)
                return "ok", "com.apple.dt.simulatelocation is reachable"
            finally:
                if lockdown is not None:
                    await self._backend.close_lockdown(lockdown)
        except AppError as exc:
            return "error", exc.detail or exc.message
        except Exception as exc:  # pragma: no cover - defensive
            return "error", f"{exc.__class__.__name__}: {exc}"

    async def check_service(self) -> tuple[bool, str]:
        try:
            await self._backend.list_mux_devices()
            return True, "usbmux is available"
        except Exception as exc:
            error = self._backend.classify_service_error(exc)
            return False, f"{error.message}. {error.hint}"

    # -- shutdown ----------------------------------------------------------

    async def shutdown(self) -> None:
        if self._closed:
            return
        self._closed = True
        await self.stop_monitor()
        sessions = list(self._sessions.values())
        self._sessions.clear()
        for session in sessions:
            await self._close_session(session)


__all__ = [
    "DDI_DIR_NAME",
    "DEVICE_POLL_INTERVAL_S",
    "DeviceBackend",
    "DeviceManager",
    "Pymobiledevice3Backend",
    "TunnelHandle",
    "ios_supported",
    "is_windows",
    "needs_tunnel",
    "needs_tunneld",
    "parse_ios_major",
    "parse_ios_version",
]
