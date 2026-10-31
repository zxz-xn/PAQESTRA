"""PAQESTRA Python sidecar.

The sidecar is a stdio JSON-RPC 2.0 service that owns every interaction with
iOS devices: device discovery through usbmux, lockdown queries, Developer Disk
Image mounting, RSD tunnels for iOS 17+, and location simulation. The Electron
main process spawns it and talks to it over ``stdin``/``stdout`` only; no local
TCP port is ever opened.

The wire contract is specified in ``docs/RPC.md`` at the repository root. The
TypeScript mirror lives in ``app/src/shared/{types,errors,rpc}.ts`` and the
Python mirror in :mod:`paqestra_sidecar.models` / :mod:`paqestra_sidecar.errors`.
"""

from __future__ import annotations

__version__ = "1.0.0"

#: Version of the JSON-RPC contract implemented by this sidecar. Mirrors
#: ``IPC_PROTOCOL_VERSION`` in ``app/src/shared/types.ts``.
PROTOCOL_VERSION = 1

__all__ = ["PROTOCOL_VERSION", "__version__"]
