// Installs Core, the wallet base, the policies and the buyer module the way a third party would: from the tarballs of `pnpm pack`, not from their source.
// Tarballs go to .pack/ (ignored by git) and are installed without saving, so package.json keeps no path of this machine.
import { basename, resolve } from 'node:path'
import { demoDir, installWithoutSaving, pack, resetPackDir } from './pnpm.js'

const sources = ['wdk', 'wdk-wallet', 'wdk-policies', 'wdk-protocol-x402-evm'].map((name) => resolve(demoDir, '..', name))
const WALLET_EVM = '@tetherto/wdk-wallet-evm@1.0.0-beta.29'

resetPackDir()
const tarballs = sources.map(pack)

// wdk-wallet-evm asks the registry for @tetherto/wdk-wallet 1.0.0-beta.28 and pnpm, unlike npm, does not merge it with the tarball
// of the same version: Core would find two copies and instanceof would fail. The override sends every request to the tarball.
const wallet = tarballs[sources.findIndex((source) => basename(source) === 'wdk-wallet')]

// One install for everything: a later install of fewer packages would remove the rest.
installWithoutSaving([...tarballs, WALLET_EVM], { '@tetherto/wdk-wallet': `file:.pack/${basename(wallet)}` })
console.log(`Installed ${tarballs.length} tarballs and ${WALLET_EVM}`)
