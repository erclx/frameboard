import { describe, expect, it } from 'vitest'

import {
  comfyModelServer,
  FAKE_GLB,
  PNG_BYTES,
} from '../../../test/support/comfyui'
import { generateModel, planModelGeneration } from './generate-model'

const env = { FRAMEBOARD_COMFYUI_URL: 'http://127.0.0.1:8188' }

const picture = {
  bytes: PNG_BYTES,
  name: 'axe.png',
  source: { path: 'axe.png', inAssets: false, license: null },
}

describe('planModelGeneration', () => {
  it('refuses no-provider naming FRAMEBOARD_COMFYUI_URL while it is unset', () => {
    expect(() =>
      planModelGeneration({ picture }, { FRAMEBOARD_COMFYUI_URL: ' ' }),
    ).toThrow(
      expect.objectContaining({
        code: 'no-provider',
        details: { keys: ['FRAMEBOARD_COMFYUI_URL'] },
      }),
    )
  })

  it('names the workflow file as the model when one is run', () => {
    const plan = planModelGeneration(
      {
        picture,
        workflow: { name: 'flows/trellis2.json', graph: {} },
      },
      env,
    )

    expect(plan.model).toBe('trellis2.json')
  })
})

describe('generateModel', () => {
  it('uploads the picture, runs the bundled workflow on the stored name, and answers the GLB', async () => {
    const { send, asked, prompts } = comfyModelServer({
      stored: 'axe (1).png',
    })
    const plan = planModelGeneration({ picture }, env, () => 0.5)

    const glb = await generateModel(plan, send)

    expect(glb).toEqual(FAKE_GLB)
    expect(asked).toEqual([
      'POST /upload/image',
      'POST /prompt',
      'GET /history/p1',
      'GET /view',
    ])
    const sent = JSON.stringify(prompts[0])
    expect(sent).toContain('"image":"axe (1).png"')
    expect(sent).not.toContain('{{')
  })

  it('refuses provider-failed naming the node a run failed in', async () => {
    const { send } = comfyModelServer({
      history: {
        status: {
          status_str: 'error',
          completed: false,
          messages: [
            [
              'execution_error',
              {
                node_id: '319',
                node_type: 'UNETLoader',
                exception_message: 'pixal3d_int8_convrot.safetensors not found',
              },
            ],
          ],
        },
        outputs: {},
      },
    })
    const plan = planModelGeneration({ picture }, env)

    await expect(generateModel(plan, send)).rejects.toMatchObject({
      code: 'provider-failed',
      details: { provider: 'comfyui', node: '319' },
    })
  })
})
