import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

// The values the picked design settles. Each width carries the gaps below the
// hero, the walkthrough, and the gallery, the bar's height, and where the
// walkthrough pins, or null where its block is taller than the window.
const WIDTHS = [
  { width: 1440, height: 900, gaps: [128, 240, 262], bar: 64, pin: 105 },
  { width: 834, height: 800, gaps: [96, 176, 230], bar: 64, pin: null },
  { width: 390, height: 844, gaps: [80, 144, 164], bar: 56, pin: 81 },
] as const

// The box each section's content fills, top to bottom, so the space between
// one box's bottom and the next one's top is the section gap.
const SECTION_CONTENT = [
  '#hero > .wrap',
  '#walkthrough [data-track]',
  '#themes > .wrap',
  '#close > .wrap',
]

// Both sides of each breakpoint, and the wide screens the photos hold on.
const PHOTO_WIDTHS = [
  320, 390, 639, 640, 768, 1023, 1024, 1150, 1280, 1499, 1500, 1920, 2560, 3440,
]

// Read off the photos, each as a share of the photo's drawn width: the roof
// down from its top edge, and the horizon up from its bottom edge.
const ROOF = 0.2097
const HORIZON = 0.326

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).boundingBox()
  if (!found) throw new Error(`${selector} has no box`)
  return found
}

async function scrollTrackToPin(page: Page): Promise<void> {
  await page.evaluate(() => {
    const track = document.querySelector('[data-track]')
    if (!track) throw new Error('no walkthrough track')
    const top = track.getBoundingClientRect().top + window.scrollY
    window.scrollTo(0, top + 600)
  })
}

for (const size of WIDTHS) {
  test.describe(`landing at ${size.width} wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } })

    test('sections sit the settled gap apart', async ({ page }) => {
      await page.goto('/')
      const boxes = await Promise.all(
        SECTION_CONTENT.map((selector) => box(page, selector)),
      )
      expect(boxes).toHaveLength(SECTION_CONTENT.length)

      const gaps = boxes
        .slice(1)
        .map((next, index) =>
          Math.round(next.y - (boxes[index].y + boxes[index].height)),
        )

      expect(gaps).toEqual(size.gaps)
    })

    test('the bar stays fixed at its height while the page scrolls', async ({
      page,
    }) => {
      await page.goto('/')
      await page.evaluate(() => window.scrollTo(0, 2000))
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(2000)

      const bar = await box(page, '[data-bar]')

      expect({ y: bar.y, height: bar.height }).toEqual({
        y: 0,
        height: size.bar,
      })
      await expect(page.locator('[data-bar]')).toHaveAttribute(
        'data-scrolled',
        '',
      )
    })

    test('the hero sets its two actions side by side, or stacks them on a phone', async ({
      page,
    }) => {
      await page.goto('/')
      const command = await box(page, '#hero [data-copy]')
      const download = await box(page, '#hero a[href="#close"]')

      const isStacked = download.y >= command.y + command.height

      expect(isStacked).toBe(size.width < 640)
    })

    test('the close sets the three systems side by side', async ({ page }) => {
      await page.goto('/')
      const systems = page.locator('[data-installers] > li')
      await expect(systems).toHaveCount(3)

      const lefts = await systems.evaluateAll((items) =>
        items.map((item) => Math.round(item.getBoundingClientRect().left)),
      )

      expect(new Set(lefts).size).toBe(3)
    })

    if (size.pin === null) {
      test('the walkthrough stays in the flow where it cannot pin', async ({
        page,
      }) => {
        await page.goto('/')
        await scrollTrackToPin(page)

        await expect(page.locator('[data-pinned]')).not.toHaveAttribute(
          'data-pin',
        )
      })
    } else {
      const pin = size.pin
      test('the walkthrough pins at the bar plus a quarter of the free space', async ({
        page,
      }) => {
        await page.goto('/')
        await expect(page.locator('[data-pinned]')).toHaveAttribute(
          'data-pin',
          '',
        )
        await scrollTrackToPin(page)

        await expect
          .poll(async () => Math.round((await box(page, '[data-pinned]')).y))
          .toBe(pin)
      })
    }

    test('a focused step scrolls clear of the bar', async ({ page }) => {
      await page.goto('/')
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      const first = page.locator('[data-walk] li button').first()

      await first.focus()

      await expect
        .poll(async () => (await first.boundingBox())?.y ?? -1)
        .toBeGreaterThanOrEqual(size.bar)
    })
  })
}

for (const width of PHOTO_WIDTHS) {
  test.describe(`the photos at ${width} wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('the page never scrolls sideways', async ({ page }) => {
      await page.goto('/')

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )

      expect(overflow).toBe(0)
    })

    test('the roof stays under the actions and the horizon under the closing text', async ({
      page,
    }) => {
      await page.goto('/')
      const [house, film, sea, need] = await Promise.all([
        box(page, '.sky img'),
        box(page, '[data-play]'),
        box(page, '.shore img'),
        box(page, '#close > .wrap'),
      ])

      const roof = house.y + house.width * ROOF
      const horizon = sea.y + sea.height - sea.width * HORIZON

      expect(roof).toBeGreaterThan(film.y + film.height)
      expect(horizon).toBeGreaterThan(need.y + need.height)
    })

    test('both photos reach both edges of the window', async ({ page }) => {
      await page.goto('/')

      for (const photo of await Promise.all([
        box(page, '.sky img'),
        box(page, '.shore img'),
      ])) {
        expect(photo.x).toBeLessThanOrEqual(0)
        expect(photo.x + photo.width).toBeGreaterThanOrEqual(width)
      }
    })
  })
}
