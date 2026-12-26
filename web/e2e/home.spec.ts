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

test.describe('pictures by theme', () => {
  // Each dark file is named dark or dusk, and each light one light or day.
  async function picturesShown(page: Page): Promise<string[]> {
    return page.locator('picture img').evaluateAll((images) =>
      images.map((image) => {
        if (!(image instanceof HTMLImageElement)) return 'not an image'
        image.loading = 'eager'
        const file = image.currentSrc.split('/').at(-1) ?? ''
        if (/^(.*-)?(dark|dusk)\./.test(file)) return 'dark'
        if (/^(.*-)?(light|day)\./.test(file)) return 'light'
        return file
      }),
    )
  }

  const PICTURES = 15
  const CASES = [
    { name: 'a light system', system: 'light', stored: null, shows: 'light' },
    { name: 'a dark system', system: 'dark', stored: null, shows: 'dark' },
    {
      name: 'a stored dark choice on a light system',
      system: 'light',
      stored: 'dark',
      shows: 'dark',
    },
    {
      name: 'a stored light choice on a dark system',
      system: 'dark',
      stored: 'light',
      shows: 'light',
    },
  ] as const

  for (const { name, system, stored, shows } of CASES) {
    test(`${name} gets every photo and still in ${shows}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: system })
      await page.addInitScript((theme) => {
        if (theme) localStorage.setItem('theme', theme)
      }, stored)

      await page.goto('/')

      await expect
        .poll(() => picturesShown(page))
        .toEqual(Array.from({ length: PICTURES }, () => shows))
    })
  }

  test('a dark reader downloads no light picture', async ({ page }) => {
    const light: string[] = []
    page.on('request', (request) => {
      const file = request.url().split('/').at(-1) ?? ''
      if (/^(.*-)?(light|day)\..*webp$/.test(file)) light.push(file)
    })
    await page.emulateMedia({ colorScheme: 'dark' })

    await page.goto('/', { waitUntil: 'networkidle' })

    expect(light).toEqual([])
  })
})

test.describe('the film', () => {
  test('opens at 16:9 with Close above it, and Escape brings the picture back', async ({
    page,
  }) => {
    // Tall enough for the film, Close, and the bar at once.
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')
    const picture = page.locator('#hero [data-film] img')
    await expect(picture).toBeVisible()

    await page.getByRole('link', { name: 'Watch the film' }).first().click()

    const film = page.locator('#hero video')
    const close = page.getByRole('button', { name: 'Close' })
    await expect(film).toBeInViewport({ ratio: 1 })
    await expect(close).toBeInViewport({ ratio: 1 })
    const [filmBox, closeBox, barBox] = await Promise.all([
      film.boundingBox(),
      close.boundingBox(),
      page.locator('[data-bar]').boundingBox(),
    ])
    if (!filmBox || !closeBox || !barBox) throw new Error('no box to measure')
    expect(filmBox.width / filmBox.height).toBeCloseTo(16 / 9, 2)
    expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(filmBox.y)
    expect(closeBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height)

    await page.keyboard.press('Escape')

    await expect(film).toHaveCount(0)
    await expect(picture).toBeVisible()
  })
})

test.describe('the command', () => {
  test('a press on its words copies it', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/')

    await page.locator('#hero [data-copy] code').click()

    await expect(
      page.locator('#hero').getByRole('button', { name: 'Copied' }),
    ).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'npx frameboard serve',
    )
  })

  // Only a real pointer drags out a selection, which a copy must not clear.
  test('a drag across its words selects them and copies nothing', async ({
    page,
  }) => {
    await page.goto('/')
    const box = await page.locator('#hero [data-copy] code').boundingBox()
    if (!box) throw new Error('the command has no box')
    const y = box.y + box.height / 2

    await page.mouse.move(box.x + 1, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, y, { steps: 5 })
    await page.mouse.up()

    expect(
      await page.evaluate(() => window.getSelection()?.toString()),
    ).toMatch(/^npx \w+/)
    await expect(page.locator('#hero [data-copy]')).toHaveAttribute(
      'data-state',
      'ready',
    )
  })

  test('a press on words already selected copies them', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/')
    const words = page.locator('#hero [data-copy] code')
    await words.evaluate((node) =>
      window.getSelection()?.selectAllChildren(node),
    )

    await words.click()

    await expect(
      page.locator('#hero').getByRole('button', { name: 'Copied' }),
    ).toBeVisible()
  })
})

test('the download section links the changelog under the version it serves', async ({
  page,
}) => {
  await page.goto('/')

  // The number drops when GitHub refuses the build's read.
  await expect(
    page
      .locator('#close')
      .getByRole('link', { name: /^(Version \d+\.\d+\.\d+|Changelog)$/ }),
  ).toHaveAttribute(
    'href',
    'https://github.com/erclx/frameboard/blob/main/CHANGELOG.md',
  )
})

test('with scripts off the page shows its content and no dead control', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  })
  const page = await context.newPage()

  await page.goto('/')

  await expect(page.locator('#hero [data-film] img')).toBeVisible()
  await expect(page.locator('#walkthrough li p:visible')).toHaveCount(6)
  await expect(page.locator('[data-installers] a:visible')).toHaveCount(5)
  await expect(page.locator('button:enabled:visible')).toHaveCount(0)
  await context.close()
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

  // Only a browser fetches a clip, so what each theme downloads is checked here.
  async function clipsAskedFor(page: Page): Promise<Set<string>> {
    const files = new Set<string>()
    await page.route('**/themes/*.mp4', async (route) => {
      files.add(route.request().url().split('/').at(-1) ?? '')
      await route.continue()
    })
    return files
  }

  test('a dark reader gets the dark clips alone, and a switch swaps them', async ({
    page,
  }) => {
    const asked = await clipsAskedFor(page)
    await page.emulateMedia({
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    })
    await page.goto('/')
    await expect(page.locator('#themes button:visible')).toHaveCount(7)

    await page.locator('#themes ul').scrollIntoViewIfNeeded()

    await expect.poll(() => asked.size).toBeGreaterThan(0)
    expect([...asked].filter((file) => !file.endsWith('-dark.mp4'))).toEqual([])

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('button', { name: 'Switch to light theme' })
      .click()

    await expect
      .poll(() => [...asked].some((file) => !file.endsWith('-dark.mp4')))
      .toBe(true)
  })

  test('a light reader downloads no dark clip', async ({ page }) => {
    const asked = await clipsAskedFor(page)
    await page.emulateMedia({
      colorScheme: 'light',
      reducedMotion: 'no-preference',
    })
    await page.goto('/')

    await page.locator('#themes ul').scrollIntoViewIfNeeded()

    await expect.poll(() => asked.size).toBeGreaterThan(0)
    expect([...asked].filter((file) => file.endsWith('-dark.mp4'))).toEqual([])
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
      'rgb(13, 13, 14)',
    )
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
