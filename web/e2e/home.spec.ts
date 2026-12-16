import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test('home page loads', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/.+/)
})

test('reduced motion reaches the page', async ({ page }) => {
  await page.goto('/')
  const isReduced = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  expect(isReduced).toBe(true)
})

// jsdom covers the relabel, so this is the one place both buttons ship on one built page.
test('the footer theme button switches the page and the nav label follows', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  const nav = page.getByRole('navigation', { name: 'Main' })

  await footer.getByRole('button', { name: 'Switch to dark theme' }).click()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(
    nav.getByRole('button', { name: 'Switch to light theme' }),
  ).toBeVisible()
})

test.describe('hero picture', () => {
  const heroPicture = (page: Page) =>
    expect.poll(() =>
      page
        .locator('#hero img')
        // Chromium reports an empty currentSrc while a swapped picture loads, so this polls past it.
        .evaluate((img: HTMLImageElement) =>
          img.currentSrc.replace(location.origin, ''),
        ),
    )

  test('a dark reader with motion gets the dark loop', async ({ page }) => {
    await page.emulateMedia({
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    })

    await page.goto('/')

    await heroPicture(page).toBe('/hero-loop-dark.webp')
  })

  test('a light reader with motion gets the light loop', async ({ page }) => {
    await page.emulateMedia({
      colorScheme: 'light',
      reducedMotion: 'no-preference',
    })

    await page.goto('/')

    await heroPicture(page).toBe('/hero-loop.webp')
  })

  test('a dark reduced-motion reader gets the dark still', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await page.goto('/')

    await heroPicture(page).toBe('/hero-still-dark.png')
  })

  test('a light reduced-motion reader gets the light still', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await page.goto('/')

    await heroPicture(page).toBe('/hero-still.png')
  })

  // jsdom selects no source, so only a browser shows a matching source beating the pause.
  test('pause holds a dark reader on the dark still and play brings the loop back', async ({
    page,
  }) => {
    await page.emulateMedia({
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    })
    await page.goto('/')
    await heroPicture(page).toBe('/hero-loop-dark.webp')

    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await heroPicture(page).toBe('/hero-still-dark.png')

    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await heroPicture(page).toBe('/hero-loop-dark.webp')
  })
})

test.describe('themes clips', () => {
  // jsdom has no IntersectionObserver or playback, so only a browser shows the real observer leaving every clip still.
  test('a reduced-motion reader sees no clip play as the section scrolls into view', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Play clips' })).toBeVisible()
    await expect(page.locator('#themes video')).toHaveCount(6)

    await page.locator('#themes ul').scrollIntoViewIfNeeded()
    // Two frames let the observer deliver its entries for the clips now in view.
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )

    const playing = await page
      .locator('#themes video')
      .evaluateAll((videos: HTMLVideoElement[]) =>
        videos.filter((video) => !video.paused).map((video) => video.src),
      )
    expect(playing).toEqual([])
  })
})

test.describe('desktop app installers', () => {
  // Typed out rather than built from links.ts, since each must match the name a release uploads.
  const LATEST = 'https://github.com/erclx/frameboard/releases/latest/download/'
  const INSTALLERS = [
    ['Download .exe for Windows', 'Frameboard-win-x64.exe'],
    ['Apple silicon for macOS', 'Frameboard-mac-arm64.dmg'],
    ['Intel for macOS', 'Frameboard-mac-x64.dmg'],
    ['AppImage for Linux', 'Frameboard-linux-x86_64.AppImage'],
    ['.deb for Linux', 'Frameboard-linux-amd64.deb'],
  ] as const

  test('the hero button lands on the list clear of the bar, and Tab moves on from there', async ({
    page,
  }) => {
    await page.goto('/')
    const list = page.locator('[data-installers]')

    await page
      .locator('#hero')
      .getByRole('link', { name: 'Download the app' })
      .click()

    await expect(list).toBeInViewport({ ratio: 1 })
    const [listBox, barBox] = await Promise.all([
      list.boundingBox(),
      page.locator('[data-bar]').boundingBox(),
    ])
    if (!listBox || !barBox) throw new Error('the list or the bar has no box')
    expect(listBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height)

    await page.keyboard.press('Tab')
    await expect(
      list.getByRole('link', { name: 'Download .exe for Windows' }),
    ).toBeFocused()
  })

  test('the hero button reaches the list with scripts off', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    })
    const page = await context.newPage()
    await page.goto('/')

    await page
      .locator('#hero')
      .getByRole('link', { name: 'Download the app' })
      .click()

    await expect(page.locator('[data-installers]')).toBeInViewport({ ratio: 1 })
    await context.close()
  })

  for (const [name, file] of INSTALLERS) {
    test(`${name} links the latest release's file`, async ({ page }) => {
      await page.goto('/')

      await expect(
        page.locator('#close').getByRole('link', { name, exact: true }),
      ).toHaveAttribute('href', `${LATEST}${file}`)
    })
  }
})

test.describe('address', () => {
  test('the canonical and Open Graph address name the .com site', async ({
    page,
  }) => {
    await page.goto('/')
    const head = page.locator('head')

    await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://frameboard.erclx.com/',
    )
    await expect(head.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://frameboard.erclx.com/',
    )
    await expect(head.locator('meta[property="og:site_name"]')).toHaveAttribute(
      'content',
      'frameboard.erclx.com',
    )
  })
})

// Only a browser runs the head script before first paint, so the stored
// choice beating the system theme is checked here and not in jsdom.
test.describe('stored theme', () => {
  test('a stored light choice paints light on a dark system', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.addInitScript(() => localStorage.setItem('theme', 'light'))

    await page.goto('/')

    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    )
  })

  test('a stored dark choice paints dark on a light system', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'))

    await page.goto('/')

    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      'rgb(31, 31, 31)',
    )
  })

  test('a stored dark choice on a light system gets the dark hero loop', async ({
    page,
  }) => {
    await page.emulateMedia({
      colorScheme: 'light',
      reducedMotion: 'no-preference',
    })
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'))

    await page.goto('/')

    await expect
      .poll(() =>
        page
          .locator('#hero img')
          .evaluate((img: HTMLImageElement) =>
            img.currentSrc.replace(location.origin, ''),
          ),
      )
      .toBe('/hero-loop-dark.webp')
  })
})

test.describe('social card meta', () => {
  test('the dark card a switch would publish answers as a 1200 × 630 PNG', async ({
    request,
  }) => {
    const response = await request.get('/og-image-dark.png')
    const png = await response.body()

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('image/png')
    expect({
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
    }).toEqual({ width: 1200, height: 630 })
  })

  test('og:image is absolute and answers with a PNG at its declared size', async ({
    page,
    request,
  }) => {
    await page.goto('/')
    const head = page.locator('head')
    const [image, width, height] = await Promise.all([
      head.locator('meta[property="og:image"]').getAttribute('content'),
      head.locator('meta[property="og:image:width"]').getAttribute('content'),
      head.locator('meta[property="og:image:height"]').getAttribute('content'),
    ])
    expect(image).toBeTruthy()
    const imageUrl = new URL(image ?? '')

    // The absolute URL names the deployed origin, so fetch its path from the server under test.
    const response = await request.get(imageUrl.pathname)
    const png = await response.body()

    expect(imageUrl.protocol).toMatch(/^https?:$/)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('image/png')
    // A PNG's IHDR chunk carries width and height as big-endian integers at bytes 16 and 20.
    expect({
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
    }).toEqual({
      width: 1200,
      height: 630,
    })
    expect({ width: Number(width), height: Number(height) }).toEqual({
      width: 1200,
      height: 630,
    })
  })

  test('the card carries alt text and asks for the large twitter card', async ({
    page,
  }) => {
    await page.goto('/')
    const head = page.locator('head')

    await expect(head.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      'content',
      /\S/,
    )
    await expect(head.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    )
  })
})
