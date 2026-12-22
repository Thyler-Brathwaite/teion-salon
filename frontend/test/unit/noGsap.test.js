import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('package.json no longer depends on gsap (F2: gallery is CSS)', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('gsap')
})
