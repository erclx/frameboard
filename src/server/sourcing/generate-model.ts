import { basename } from 'node:path'

import { FrameboardError } from '@/shared/errors'

import { runModelWorkflow, uploadImage } from './comfyui/client'
import { BUNDLED_MODEL_WORKFLOW, fillWorkflow } from './comfyui/workflow'
import type { Environment } from './generate'
import type { Picture } from './picture'
import type { NamedWorkflow } from './providers/provider'

/** The environment variable naming the ComfyUI server a model is made on. */
export const COMFYUI_URL_ENV = 'FRAMEBOARD_COMFYUI_URL'

/** The model the bundled workflow runs, named by its file as the image provider names FLUX.2 klein. */
export const BUNDLED_MODEL = 'pixal3d-int8-convrot'

/** A model generation decided, making no request. */
export interface ModelGenerationPlan {
  server: string
  /** The bundled model, or the workflow file's name when one is run. */
  model: string
  picture: Picture
  /** Drawn per call, so ComfyUI never answers a cached model for a repeated picture. */
  seed: number
  workflow?: NamedWorkflow
}

/**
 * The server, model, and seed a generation runs with, making no request.
 * Refuses `no-provider` naming `FRAMEBOARD_COMFYUI_URL` while it is unset or
 * empty, since a model runs on the developer's own server alone.
 */
export function planModelGeneration(
  request: { picture: Picture; workflow?: NamedWorkflow },
  env: Environment,
  random: () => number = Math.random,
): ModelGenerationPlan {
  const server = env[COMFYUI_URL_ENV]?.trim()
  if (server === undefined || server === '') {
    throw new FrameboardError(
      'no-provider',
      `No ComfyUI server is set. Set ${COMFYUI_URL_ENV} in the environment, and run frameboard image doctor for the files Pixal3D needs.`,
      { keys: [COMFYUI_URL_ENV] },
    )
  }
  return {
    server,
    model: request.workflow ? basename(request.workflow.name) : BUNDLED_MODEL,
    picture: request.picture,
    seed: Math.floor(random() * Number.MAX_SAFE_INTEGER),
    ...(request.workflow && { workflow: request.workflow }),
  }
}

/**
 * Uploads the picture, runs the workflow on it, and answers the GLB's bytes,
 * the one point a generation reaches the server. Refuses `provider-failed`
 * on any failure the client reports.
 */
export async function generateModel(
  plan: ModelGenerationPlan,
  send: typeof fetch,
): Promise<Uint8Array> {
  const image = await uploadImage(
    plan.server,
    { name: plan.picture.name, bytes: plan.picture.bytes },
    send,
  )
  const graph = fillWorkflow(plan.workflow?.graph ?? BUNDLED_MODEL_WORKFLOW, {
    image,
    seed: plan.seed,
  })
  return runModelWorkflow(plan.server, graph, send)
}
