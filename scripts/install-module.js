// Installs the buyer module the way a third party would: from the tarball of `pnpm pack`, not from its source.
// The tarball goes to .pack/ (ignored by git) and is installed without saving, so package.json keeps no path of this machine.
import { basename, resolve } from 'node:path'
import { demoDir, installWithoutSaving, pack, resetPackDir } from './pnpm.js'

const moduleDir = resolve(demoDir, '..', 'wdk-protocol-x402-evm')

resetPackDir()
const tarball = pack(moduleDir)
installWithoutSaving([tarball])
console.log(`Installed ${basename(tarball)} from ${moduleDir}`)
