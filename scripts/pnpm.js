// Shared by install-module.js and install-forks.js: pack the sibling repos into .pack/ and install their tarballs without saving them.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const demoDir = fileURLToPath(new URL('..', import.meta.url))
export const packDir = join(demoDir, '.pack')

// pnpm sets npm_execpath when it runs a script; calling it directly avoids resolving pnpm.cmd on Windows.
const pnpmPath = process.env.npm_execpath
if (!pnpmPath?.includes('pnpm')) throw new Error('Run it with "pnpm run <script>"')
const pnpm = (args, options = {}) => /\.[cm]?js$/.test(pnpmPath)
  ? execFileSync(process.execPath, [pnpmPath, ...args], { encoding: 'utf8', ...options })
  : execFileSync(pnpmPath, args, { encoding: 'utf8', ...options })

export const resetPackDir = () => {
  rmSync(packDir, { recursive: true, force: true })
  mkdirSync(packDir)
}

export const pack = (source) => {
  const { filename } = JSON.parse(pnpm(['pack', '--pack-destination', packDir, '--json'], { cwd: source, stdio: ['ignore', 'pipe', 'inherit'] }))
  return isAbsolute(filename) ? filename : join(packDir, filename)
}

// pnpm has no --no-save: `pnpm add` writes package.json and pnpm-lock.yaml. Both are put back afterwards,
// so they keep no path of this machine. The installed packages stay in node_modules until the next `pnpm install`.
// `overrides` is appended to pnpm-workspace.yaml only while installing.
export const installWithoutSaving = (specs, overrides = {}) => {
  const files = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'].map((name) => join(demoDir, name))
  const originals = files.map((file) => readFileSync(file))
  const [, , workspace] = files
  try {
    const lines = Object.entries(overrides).map(([name, target]) => `  '${name}': '${target}'`)
    if (lines.length) writeFileSync(workspace, [originals[2].toString().trimEnd(), 'overrides:', ...lines, ''].join('\n'))
    pnpm(['add', ...specs], { cwd: demoDir, stdio: 'inherit' })
  } finally {
    files.forEach((file, index) => writeFileSync(file, originals[index]))
  }
}
