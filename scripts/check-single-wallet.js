// Fails when @tetherto/wdk-wallet is installed more than once. Core finds the X402Protocol base class with instanceof,
// so a second copy breaks the protocol lookup without any error.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = '@tetherto/wdk-wallet'
const projectDir = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)))

// Walks the packages the project can reach, following the links of node_modules, so it reads the pnpm layout
// (the dependencies of a package are its siblings in node_modules/.pnpm/<id>/node_modules) and the npm one alike.
// Leftovers that nothing reaches, such as a package that `pnpm add` leaves in .pnpm, do not count.
// A copy is a distinct real path: the same package reached from several places counts once.
const copies = new Map()
const seen = new Set()

const packagesIn = (nodeModules) => readdirSync(nodeModules).flatMap((entry) => {
  if (entry.startsWith('.')) return []
  if (entry.startsWith('@')) return readdirSync(join(nodeModules, entry)).map((name) => join(nodeModules, entry, name))
  return [join(nodeModules, entry)]
})

const visit = (nodeModules) => {
  for (const packageDir of packagesIn(nodeModules)) {
    const real = realpathSync(packageDir)
    if (seen.has(real)) continue
    seen.add(real)
    const name = basename(dirname(real)).startsWith('@') ? `${basename(dirname(real))}/${basename(real)}` : basename(real)
    if (name === NAME) copies.set(real, JSON.parse(readFileSync(join(real, 'package.json'), 'utf8')).version)
    const siblings = dirname(name.includes('/') ? dirname(real) : real)
    for (const next of [join(real, 'node_modules'), siblings]) if (basename(next) === 'node_modules' && existsSync(next)) visit(next)
  }
}

const root = join(projectDir, 'node_modules')
if (!existsSync(root)) throw new Error(`No node_modules in ${projectDir}: install the dependencies first`)
visit(root)

const list = [...copies].map(([path, version]) => `  ${version} at ${relative(projectDir, path) || '.'}`).join('\n')
if (copies.size !== 1) {
  console.error(`${NAME} must be installed once, found ${copies.size}:\n${list}`)
  process.exit(1)
}
console.log(`One copy of ${NAME}:\n${list}`)
