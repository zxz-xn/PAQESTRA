<!--
  PAQESTRA pull request template.
  Keep the PR focused; one logical change per PR.
-->

## What changed

<!-- Describe the change and the user-visible effect. -->

## Why

<!-- Link the issue this fixes: Closes #123. Explain the motivation. -->

## How

<!-- Brief implementation notes. Cross-boundary changes: mention the RPC/docs updates. -->

## How tested

- [ ] `npm run check` (lint, typecheck, Vitest, pytest) passes locally
- [ ] Added/updated unit tests for the new logic
- [ ] `npm run build` (or `npm run build:sidecar` + `build:app`) succeeds
- [ ] UI change: checked light/dark theme and English/Chinese text
- [ ] Documentation updated in the same PR (README/docs/RPC/CHANGELOG as needed)

## Real-device verification

<!--
  Required for device/location/tunnel changes. State exactly what was tested;
  leave untested rows as "not tested" — do not claim unverified results.
-->

- iOS 16 device (legacy channel):
  - [ ] DDI mount
  - [ ] location.set / location.clear
  - [ ] route simulation + stop clears
  - [ ] unplug during run
- iOS 17/18 device (DVT channel):
  - [ ] developer mode + RSD tunnel up
  - [ ] location.set / location.clear
  - [ ] route simulation + stop clears
  - [ ] unplug during run
- Other / not applicable:

## Risk and rollout

<!-- Breaking RPC/type changes? Migration notes? Anything reviewers should watch? -->

## Checklist

- [ ] The change is licensed under GPL-3.0-or-later and contains no code/assets from
      closed-source software or decompiled artifacts
- [ ] No secrets, Apple DDI files, build outputs or `node_modules` are committed
- [ ] Third-party dependencies added? Updated `THIRD_PARTY_LICENSES.md`
- [ ] I have read [CONTRIBUTING.md](../CONTRIBUTING.md) and follow the Code of Conduct
