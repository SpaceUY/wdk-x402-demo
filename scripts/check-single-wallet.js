// Fails when @tetherto/wdk-wallet is installed more than once. Core finds the X402Protocol base class with instanceof,
// so a second copy breaks the protocol lookup without any error.
import { execFileSync } from 'node:child_process'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = '@tetherto/wdk-wallet'
const projectDir = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)))

// npm sets npm_execpath when it runs a script; going through node avoids spawning npm.cmd on Windows.
if (!process.env.npm_execpath) throw new Error('Run it with "npm run check:single-wallet"')

// npm ls exits with 1 for problems that do not matter here (--no-save packages show up as extraneous), so its output is read anyway.
let output
try {
  output = execFileSync(process.execPath, [process.env.npm_execpath, 'ls', NAME, '--all', '--json', '--long'], { cwd: projectDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
} catch (error) {
  output = error.stdout
}

// A deduped copy shows under every package that uses it, but always with the same path.
const copies = new Map()
const collect = (node) => {
  for (const [name, dependency] of Object.entries(node.dependencies ?? {})) {
    if (name === NAME && dependency.path) copies.set(dependency.path, dependency.version)
    collect(dependency)
  }
}
collect(JSON.parse(output))

const list = [...copies].map(([path, version]) => `  ${version} at ${relative(projectDir, path) || '.'}`).join('\n')
if (copies.size !== 1) {
  console.error(`${NAME} must be installed once, found ${copies.size}:\n${list}`)
  process.exit(1)
}
console.log(`One copy of ${NAME}:\n${list}`)
