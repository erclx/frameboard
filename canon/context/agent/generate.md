---
title: Generate
description: Local generation on a ComfyUI server the developer starts, being the client, the bundled workflows, image doctor, and turning a picture into a 3D model
---

# Generate

## Overview

Owns generating on the developer's own machine, being the ComfyUI client, the bundled image and model workflows, the `image doctor` reading of the GPU and server, and the plan and run that turn a picture into a 3D model. The verbs, the hosted providers, and the save that lands a result are in `canon/context/agent/sourcing.md`.

## Layout

### `src/server/sourcing/generate-model.ts`

Owns planning and running a model generation, apart from `generate.ts` because a model runs on the developer's own server alone and takes a picture rather than a prompt. It refuses `no-provider` while `FRAMEBOARD_COMFYUI_URL` is unset.

### `src/server/sourcing/picture.ts`

Owns reading the picture a generation starts from, apart from both generate paths because an image and a model each take one.

- It reads the picture from here, the project, or its `assets/`, and checks its bytes are a picture
- It carries a project asset's own license forward, and a generated picture's from its own source, so a credit owed survives a second generation

### `src/server/sourcing/doctor.ts`

Owns `image doctor`'s reading, the GPU through `nvidia-smi` and ComfyUI's version and the bundled workflows' files, each tagged with its verb.

- It builds setup steps it prints and never runs
- Its start command passes `--reserve-vram` at a tenth of the card, since Frameboard never starts the server and a run is capped at 90 percent

### `src/server/sourcing/comfyui/`

Owns talking to a ComfyUI server the developer starts, apart from the providers because 3D generation reuses it.

- `client.ts` posts `/prompt`, polls `/history/<id>`, and reads the first saved image, or the first GLB under a node's `3d` output, from `/view`
- It uploads a picture to `/upload/image` and posts `/free`, under any path the address carries
- An upload never overwrites, so a run fills the name the server answered rather than the one sent
- A run waits up to `RUN_TIMEOUT_MS`, since a first call loads the model for 20 seconds or more

### `src/server/sourcing/comfyui/workflow.ts`

Owns the workflows a run sends, filling their inputs from placeholders.

- It fills `{{prompt}}`, `{{image}}`, `{{width}}`, `{{height}}`, and `{{seed}}`, a lone number placeholder as a number
- It refuses `usage` for an image workflow with no `{{prompt}}`, a model one with no `{{image}}`, and an image one whose `{{image}}` and `--image` do not match
- `flux2-klein.json` beside it is the bundled FLUX.2 klein 4B workflow an image run takes without `--workflow`
- `flux2-klein-reference.json` is the same graph with a picture as its reference, which `--image` runs, and a test holds both to the image files `doctor.ts` lists
- `pixal3d.json` is the bundled Pixal3D workflow a model run takes, at 100,000 triangles and 2048 px textures, its four sampler seeds all `{{seed}}`
