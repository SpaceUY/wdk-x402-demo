import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const SCRIPT = fileURLToPath(new URL('./check-single-wallet.js', import.meta.url))
const WALLET = '@tetherto/wdk-wallet'

let projectDir
beforeEach(() => { projectDir = mkdtempSync(join(tmpdir(), 'single-wallet-')) })
afterEach(() => { rmSync(projectDir, { recursive: true, force: true }) })

const install = (dir, name, version, dependencies) => {
  mkdirSync(join(dir, 'node_modules', name), { recursive: true })
  writeFileSync(join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version, dependencies }))
}

// A project that depends on the wallet and on a package that depends on it too.
function createProject ({ secondCopy }) {
  writeFileSync(join(projectDir, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { [WALLET]: '1.0.0-beta.28', core: '1.0.0' } }))
  install(projectDir, WALLET, '1.0.0-beta.28')
  install(projectDir, 'core', '1.0.0', { [WALLET]: secondCopy ? '1.0.0-beta.27' : '1.0.0-beta.28' })
  if (secondCopy) install(join(projectDir, 'node_modules', 'core'), WALLET, '1.0.0-beta.27')
}

const check = () => run(process.execPath, [SCRIPT, projectDir], { env: process.env })

describe('check-single-wallet.js', () => {
  it('passes when the wallet is installed once, even if several packages use it', async () => {
    createProject({ secondCopy: false })

    const { stdout } = await check()

    expect(stdout).toContain('One copy of @tetherto/wdk-wallet')
    expect(stdout).toContain('1.0.0-beta.28')
  })

  it('fails and lists both copies when a second one is installed', async () => {
    createProject({ secondCopy: true })

    const error = await check().then(() => null, (failure) => failure)

    expect(error.code).toBe(1)
    expect(error.stderr).toContain('found 2')
    expect(error.stderr).toContain('1.0.0-beta.27')
    expect(error.stderr).toContain('1.0.0-beta.28')
  })
})

// pnpm layout: the packages live in node_modules/.pnpm/<id>/node_modules, and node_modules/<name> and the dependencies of each package are links to them.
function createPnpmProject ({ coreUsesSecondWallet }) {
  const store = join(projectDir, 'node_modules', '.pnpm')
  const place = (id, name, version) => {
    const dir = join(store, id, 'node_modules', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }))
    return dir
  }
  const link = (target, path) => {
    mkdirSync(join(path, '..'), { recursive: true })
    symlinkSync(target, path, 'junction')
  }
  const wallet = place('wallet@28', WALLET, '1.0.0-beta.28')
  const secondWallet = place('wallet@27', WALLET, '1.0.0-beta.27')
  const core = place('core@1', 'core', '1.0.0')
  link(coreUsesSecondWallet ? secondWallet : wallet, join(store, 'core@1', 'node_modules', WALLET))
  link(wallet, join(projectDir, 'node_modules', WALLET))
  link(core, join(projectDir, 'node_modules', 'core'))
  place('wallet@old', WALLET, '0.0.1')
}

describe('check-single-wallet.js with the pnpm layout', () => {
  it('counts one copy when the wallet is linked from several places, and ignores a leftover nothing reaches', async () => {
    createPnpmProject({ coreUsesSecondWallet: false })

    const { stdout } = await check()

    expect(stdout).toContain('One copy of @tetherto/wdk-wallet')
    expect(stdout).toContain('1.0.0-beta.28')
    expect(stdout).not.toContain('0.0.1')
  })

  it('fails when a package links to a second copy of the wallet', async () => {
    createPnpmProject({ coreUsesSecondWallet: true })

    const error = await check().then(() => null, (failure) => failure)

    expect(error.code).toBe(1)
    expect(error.stderr).toContain('found 2')
    expect(error.stderr).toContain('1.0.0-beta.27')
  })
})
