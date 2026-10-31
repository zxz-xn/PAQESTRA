# Security Policy

## Supported versions

Security fixes are provided for the latest 1.x release line. Older releases are
not maintained.

| Version | Supported | Notes |
| --- | --- | --- |
| 1.0.x | :white_check_mark: | Current stable line (Windows x64) |
| < 1.0 | :x: | Pre-release builds, do not use |

Pacesync currently ships only for Windows 10/11 x64. There is no signing
certificate for v1.0; verify downloads against the published `sha256.txt` and
the digest shown on the GitHub Release page.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Preferred channel: GitHub **private vulnerability reporting / Security
Advisories** on the project repository
(`Security` tab → `Report a vulnerability`).

Fallback: e-mail **security@pacesync.dev**.

For a valid report, please include:

- Pacesync version and Windows version (`winver`).
- iOS version and device model, if the issue involves a device.
- Reproduction steps, expected vs. actual behavior.
- Relevant log excerpts from the Logs page export — **review them before sending**:
  UDIDs are redacted to the last 4 characters (`***abcd`), but file paths, IP
  addresses and map API keys may still appear in your local copy.
- Any proof-of-concept code or payload description. Do not attach secrets, Apple
  DDI files, or third-party proprietary binaries.

If you are unsure whether a finding is in scope, report it privately anyway.

## What we will do

| Stage | Target |
| --- | --- |
| Acknowledge the report | within 3 business days |
| Initial assessment and severity | within 7 business days |
| Fix or documented mitigation for high/critical issues | within 30 days |
| Public disclosure (coordinated) | after a fix is released, credit given if desired |

We will keep you informed at each stage and will credit reporters in the release
notes unless you prefer to stay anonymous. Please allow us a reasonable window
to ship a fix before any public disclosure.

## Scope

In scope:

- The Electron main process, preload bridge and renderer of Pacesync.
- The Python sidecar (`sidecar/`): JSON-RPC handling, path/argument validation,
  route engine, log redaction, data directory handling.
- The build and release pipeline: GitHub Actions workflows, PyInstaller
  packaging, electron-builder configuration, checksum generation.
- Dependency vulnerabilities that are exploitable through Pacesync's code paths.

Out of scope:

- Apple's iOS, iTunes / Apple Mobile Device Service, Developer Disk Images,
  tunneld or other Apple software and services.
- Issues that require a jailbroken device, physical access with an already
  compromised OS, or attacker-controlled `%LOCALAPPDATA%`.
- Social engineering, spam, or reports about the project's stated purpose
  (location simulation is the intended function; misuse is covered by
  [DISCLAIMER.md](DISCLAIMER.md)).
- Missing hardening measures that have no demonstrated impact (e.g. absent
  binary signature, which is documented).
- The optional map tile providers and GitHub update check, except where
  Pacesync's own code handles their responses unsafely.

## Security design notes

Pacesync is a local desktop tool. It does not expose a network service: the
Electron main process talks to the Python sidecar over **stdio JSON-RPC only** —
no local TCP port is opened. The renderer runs with `contextIsolation: true`,
`nodeIntegration: false` and `sandbox: true`, receives a narrow whitelisted
preload API, and is protected by a strict CSP. All IPC/RPC input is validated;
logs and diagnostics are redacted (UDID → last 4 characters). Details are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#9-security-model).

## Contact placeholders

`security@pacesync.dev` and `conduct@pacesync.dev` are **placeholder addresses**
used by the pre-1.0 repository. They must be replaced with monitored real
addresses before the public release is published. Until then, the GitHub private
reporting channel above is the authoritative contact method.

## Safe harbor

We will not pursue legal action against researchers who:

- act in good faith and follow this policy;
- only test against their own installation and devices;
- avoid privacy violations, data destruction and service disruption;
- give us reasonable time to fix the issue before disclosure.

This policy does not authorize testing against third-party systems, Apple
services, or devices you do not own.
