---
description: Apply canon's Electron checklist to the desktop app files its paths miss
paths:
  - 'desktop/src/**'
---

# Desktop Electron standards

## Main-process files

- Apply `.claude/rules/canon/framework/electron.md` to every file under `desktop/src/`, since its paths reach `main.ts` and miss `index.ts`, where the window, navigation guard, and updater live.
