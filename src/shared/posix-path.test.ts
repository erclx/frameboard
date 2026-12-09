import { describe, expect, it } from 'vitest'

import { toPosix } from './posix-path'

describe('toPosix', () => {
  it('turns a Windows relative path into forward slashes', () => {
    expect(toPosix('home\\hero.html', '\\')).toBe('home/hero.html')
  })

  it('keeps the drive letter of an absolute Windows path', () => {
    expect(toPosix('C:\\boards\\app\\home', '\\')).toBe('C:/boards/app/home')
  })

  it('leaves a path already in posix form alone on Windows', () => {
    expect(toPosix('home/hero.html', '\\')).toBe('home/hero.html')
  })

  it('leaves a backslash alone on posix, where it is part of a name', () => {
    expect(toPosix('odd\\name.html', '/')).toBe('odd\\name.html')
  })

  it('reads the platform separator when none is passed', () => {
    expect(toPosix('home/hero.html')).toBe('home/hero.html')
  })
})
