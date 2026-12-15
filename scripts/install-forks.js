// Installs Core, the wallet base, the policies and the buyer module the way a third party would: from the tarballs of `npm pack`, not from their source. The EVM and Safe wallets come from npm.
// Tarballs go to .pack/ (ignored by git) and are installed with --no-save, so package.json keeps no path of this machine.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const demoDir = fileURLToPath(new URL('..', import.meta.url))
const packDir = join(demoDir, '.pack')
const sources = ['wdk', 'wdk-wallet', 'wdk-policies', 'wdk-protocol-x402-evm'].map((name) => resolve(demoDir, '..', name))
const FROM_NPM = ['@tetherto/wdk-wallet-evm@1.0.0-beta.29', '@tetherto/wdk-wallet-evm-erc-4337@1.0.0-beta.30']

// npm sets npm_execpath when it runs a script; going through node avoids spawning npm.cmd on Windows.
if (!process.env.npm_execpath) throw new Error('Run it with "npm run install:forks"')
const npm = (args, options = {}) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: demoDir, encoding: 'utf8', ...options })

rmSync(packDir, { recursive: true, force: true })
mkdirSync(packDir)

const tarballs = sources.map((source) => {
  const [{ filename }] = JSON.parse(npm(['pack', source, '--pack-destination', packDir, '--json'], { stdio: ['ignore', 'pipe', 'inherit'] }))
  return join(packDir, filename)
})

// One install for everything: a later install of fewer packages would remove the rest.
npm(['install', '--no-save', ...tarballs, ...FROM_NPM], { stdio: 'inherit' })
console.log(`Installed ${tarballs.length} tarballs and ${FROM_NPM.join(', ')}`)
