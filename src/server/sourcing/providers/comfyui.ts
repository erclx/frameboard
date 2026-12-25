import { runWorkflow, uploadImage } from '../comfyui/client'
import {
  BUNDLED_REFERENCE_WORKFLOW,
  BUNDLED_WORKFLOW,
  fillWorkflow,
} from '../comfyui/workflow'
import type { ImageProvider } from './provider'

/**
 * A ComfyUI server the developer runs, its "key" the address it listens at.
 * It charges nothing and runs the bundled FLUX.2 klein 4B workflow, or its
 * reference form for a picture, unless the request carries the developer's own.
 */
export const comfyui: ImageProvider = {
  name: 'comfyui',
  model: 'flux-2-klein-4b-fp8',
  keyEnv: 'FRAMEBOARD_COMFYUI_URL',
  sizeFor: (asked) => asked,
  priceFor: () => 0,
  async generate({ prompt, size, key, seed, workflow, picture }, send) {
    const bundled = picture ? BUNDLED_REFERENCE_WORKFLOW : BUNDLED_WORKFLOW
    const graph = fillWorkflow(workflow?.graph ?? bundled, {
      prompt,
      ...size,
      seed,
      ...(picture && { image: await uploadImage(key, picture, send) }),
    })
    return runWorkflow(key, graph, send)
  },
}
