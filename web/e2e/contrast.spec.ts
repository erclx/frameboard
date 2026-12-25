import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

/** The text that sits on a photo, which axe reports as undecided rather than failing. */
const OVER_PHOTOS = [
  '[data-bar] a',
  '#hero h1',
  '#hero .lead span',
  '#hero a[href="#close"]',
  '#hero [data-play]',
  '#hero > .wrap > p',
  '#close h2',
  '#close h3',
  '#close .lead',
  '#close li a',
  '#close p a',
  '#close p:last-child',
]

const HIDDEN_WORDS = `
  #hero *, #close *, [data-bar] * {
    color: transparent !important;
    text-decoration-color: transparent !important;
  }
  [data-bar] img, #hero svg, #close svg { visibility: hidden !important; }`

/**
 * The lowest contrast any part of the ground behind an element's words gives
 * them. The words are hidden, the ground is shot, and each 4 px square of it is
 * averaged, since a star or a speck of grain narrower than a stroke hides none.
 */
async function lowestContrast(page: Page, element: Locator): Promise<number> {
  await element.scrollIntoViewIfNeeded()
  const { color, clip } = await element.evaluate((node) => {
    const words = document.createRange()
    words.selectNodeContents(node)
    const { x, y, width, height } = words.getBoundingClientRect()
    return {
      color: getComputedStyle(node).color,
      clip: { x, y, width, height },
    }
  })
  const shot = await page.screenshot({
    clip,
    style: HIDDEN_WORDS,
  })
  return page.evaluate(
    async ({ png, color }) => {
      const luminance = (rgb: ArrayLike<number>): number => {
        const [r, g, b] = [rgb[0], rgb[1], rgb[2]].map((channel) => {
          const share = channel / 255
          return share <= 0.04045
            ? share / 12.92
            : ((share + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = new OffscreenCanvas(
        Math.ceil(image.width / 4),
        Math.ceil(image.height / 4),
      )
      const paint = canvas.getContext('2d')
      if (!paint) throw new Error('no canvas to read the photo with')
      paint.imageSmoothingQuality = 'high'
      paint.drawImage(image, 0, 0, canvas.width, canvas.height)
      const { data } = paint.getImageData(0, 0, canvas.width, canvas.height)
      const text = luminance(color.match(/[\d.]+/g)?.map(Number) ?? [])
      let lowest = 21
      for (let i = 0; i < data.length; i += 4) {
        const ground = luminance(data.subarray(i, i + 3))
        const [light, dark] = text > ground ? [text, ground] : [ground, text]
        lowest = Math.min(lowest, (light + 0.05) / (dark + 0.05))
      }
      return lowest
    },
    { png: shot.toString('base64'), color },
  )
}

// Contrast is computed from the colors the browser actually paints, so this
// is the one layer that sees a token, an opacity, and the theme together.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`every text color reads 4.5:1 in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/')
    // Both wait on scripts: the copy button unhides and the inactive steps dim.
    await expect(
      page.getByRole('button', { name: 'Copy the command' }).last(),
    ).toBeVisible()
    await expect(page.locator('[data-walk][data-ready]')).toHaveCount(1)

    const results = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze()

    expect(results.violations).toEqual([])
  })

  for (const width of [390, 640, 768, 1024, 1280, 2560]) {
    test(`text over a photo reads 4.5:1 in ${colorScheme} at ${width} wide`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme })
      await page.goto('/')
      await page.locator('.shore img').scrollIntoViewIfNeeded()
      await page.waitForLoadState('networkidle')

      const read: Record<string, number> = {}
      for (const selector of OVER_PHOTOS) {
        const elements = await page.locator(selector).all()
        expect(elements.length, selector).toBeGreaterThan(0)
        for (const [index, element] of elements.entries()) {
          read[`${selector} ${index}`] = await lowestContrast(page, element)
        }
      }

      // Hovering changes the fill under the words, so it is measured apart.
      const download = page.locator('#hero a[href="#close"]')
      await download.hover()
      read['Download the app, hovered'] = await lowestContrast(page, download)

      const tooLow = Object.entries(read).filter(([, ratio]) => ratio < 4.5)
      expect(tooLow).toEqual([])
    })
  }
}
