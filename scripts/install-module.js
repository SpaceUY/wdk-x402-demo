// Installs the buyer module the way a third party would: from the tarball of `npm pack`, not from its source.
// The tarball goes to .pack/ (ignored by git) and is installed with --no-save, so package.json keeps no path of this machine.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const demoDir = fileURLToPath(new URL('..', import.meta.url))
const moduleDir = resolve(demoDir, '..', 'wdk-protocol-x402-evm')
const packDir = join(demoDir, '.pack')

// npm sets npm_execpath when it runs a script; going through node avoids spawning npm.cmd on Windows.
if (!process.env.npm_execpath) throw new Error('Run it with "npm run install:module"')
const npm = (args, options = {}) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: demoDir, encoding: 'utf8', ...options })

rmSync(packDir, { recursive: true, force: true })
mkdirSync(packDir)

const [{ filename }] = JSON.parse(npm(['pack', moduleDir, '--pack-destination', packDir, '--json'], { stdio: ['ignore', 'pipe', 'inherit'] }))
npm(['install', '--no-save', join(packDir, filename)], { stdio: 'inherit' })
console.log(`Installed ${filename} from ${moduleDir}`)
