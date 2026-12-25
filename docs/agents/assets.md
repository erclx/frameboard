---
title: Assets
description: Finding or generating an image, a 3D model, or a font from the CLI, each saved into a project with its license
---

# Assets

The `image`, `model`, and `font` commands put a picture, a 3D model, or a font into a project's `assets/`, each with a license record beside it. The rest of the commands are in [Commands](commands.md).

## Images

The `image` commands put a picture into a project's `assets/` with a `<file>.license.json` beside it, which records where it came from.

- `image find "<query>"` searches Openverse for public domain images with no key and writes nothing, and `--credited` adds images that ask only for credit
- `--save <id>` saves one result, and `--name <stem>` names the file, which otherwise takes the query

Generating makes an image nobody licensed, on the developer's own server or key.

- `image generate "<prompt>"` runs on the first ready provider and spends on its key at once, so `--dry-run` answers the provider and price first
- A ComfyUI server at `FRAMEBOARD_COMFYUI_URL` goes first and charges nothing, running FLUX.2 klein 4B or the workflow `--workflow <file>` names
- `--image <picture>` starts from a picture on that server alone, such as the same house at night, and the license file names it and carries its license forward
- `image free` unloads that server's model once a batch of runs ends
- `image doctor` reports the GPU, the ComfyUI server's version and the files each bundled workflow lacks, and which keys are set, printing setup steps and installing nothing

## Models

`model find "<query>"` searches Poly Haven's public domain 3D models with no key and writes nothing, listing them with Poly Haven named as their source.

- `--save <number-or-id>` saves one as a single `.glb` with its license file beside it, and `--name <stem>` names the file
- `--size <size>` picks the texture size, `1k` by default, and a size the model lacks is refused with the sizes it has

`model generate <picture>` makes a textured `.glb` from one picture on the ComfyUI server at `FRAMEBOARD_COMFYUI_URL`, charging nothing.

- It runs Pixal3D at web size, about 17 MB, or the workflow `--workflow <file>` names, and takes about a minute with no progress line
- The license file names the picture and carries a project asset's own license forward, and `--dry-run` answers without calling the server
- The server keeps the model loaded between runs, so `image free` unloads it once a batch ends

## Fonts

`font find [query]` searches Fontsource with no key and writes nothing, by family name or by a category `--category <category>` names. It lists only families under OFL-1.1, Apache-2.0, or UFL-1.0.

- `--save <number-or-id>` installs one into `assets/fonts/<id>/`, its files as served beside the source's `LICENSE.txt` and a license record, and refuses a family the project holds
- A variable family keeps every weight, and a static one keeps 400 and 700, or the weights `--weights 300,700` names
- A frame then names the family, as `font-family: 'Playfair Display'`, with no link of its own, on the board, in a capture, and on the phone link
- `font list` answers each installed font with its license and the frames drawing text in it
- `font remove <id>` deletes the folder and names the frames left falling back, which `capture` refuses as `font-missing`
