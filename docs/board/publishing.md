---
title: Publishing
description: Writing projects as a static view-only copy, deploying it to Cloudflare Pages, and keeping a private copy behind Cloudflare Access
---

# Publishing

`frameboard publish` writes your board as one folder of plain files for a static host. The copy opens as the view-only board, with home, pan, zoom, pages, and Play, and nothing in it can write.

## What a host needs

Cloudflare Pages meets both needs, and a host lacking either breaks the copy.

- The folder serves at the site's root, since the client, `snapshot.json`, and every frame load from root paths, so a project path such as a GitHub Pages project site loads none of them
- Any path with no file falls back to `index.html`, so a reload or a shared link to `/p/<project>/<page>` opens the board rather than a 404. A plain file server opens pages only by clicking from home.

## Writing the copy

```bash
frameboard publish --out site
frameboard publish --out site --project studio --project pitch
frameboard publish --out site --group Clients --project pitch
```

- With no `--project` or `--group`, the whole board is published, less any empty folder. Repeat `--project` to publish only the projects you name.
- `--group <name>` publishes every project home shows in that folder, matching the name in any case and leaving out archived projects. Repeat it for several folders.
- `--group` and `--project` add up to one set, and a project both name is published once
- A folder the board lacks, or one holding no project to publish, exits 3 with `group-not-found`, listing the folders the board holds, and writes nothing
- The folder holds the built board client, a `snapshot.json` of the projects, every frame as the board serves it, each project's page files and `assets/`, the faces, and home's thumbnails
- The copy carries no address file, key, or token, and its banner reads Published copy. View only.
- Thumbnails need the capture browser `frameboard capture` uses. A machine without it publishes placeholders and a warning.

### A folder already holding files

`publish` refuses a folder that holds anything, exiting 4 with `out-not-empty`. Pass `--clean` to replace what a publish writes there, which keeps any other file you placed beside it, such as a host's config.

### Warnings

The verb warns and still writes the copy.

- `file-too-large` names a file past 25 MiB, the most a Cloudflare Pages file holds
- `too-many-files` fires past 20,000 files, the most a free Pages site holds
- `import-dropped` names a token sheet `@import` that resolves to no file, such as a bare package name a bundler reads, and the frames render on the rest of the sheet
- A sheet's relative import of a file outside the copy is inlined into the sheet
- `thumbnails-skipped` and `thumbnail-failed` leave a card on its placeholder

## Deploying the copy

Deploy the folder to Cloudflare Pages straight from your machine with Wrangler.

```bash
npx wrangler pages deploy site
```

- Or commit the folder to a branch a Pages project builds from, with no build command and the folder as its output
- The copy writes no `404.html`, so Pages answers every board route, such as `/p/studio/home`, with the client's `index.html`
- Each `wrangler pages deploy` makes a new deployment, and a preview branch gives a copy its own address

## Keeping a copy private

Frameboard builds no login. Put Cloudflare Access in front of the Pages project, which its free plan allows, and only the people you name can open the copy.
