import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

import { loadConfig } from '../seller-api/config.js'
import { createSellerServer } from '../seller-api/server.js'
import { createSimulatedFacilitator } from '../seller-api/simulated-facilitator.js'

const run = promisify(execFile)
const DEMO_DIR = fileURLToPath(new URL('..', import.meta.url))
const PAY_TO = '0x2222222222222222222222222222222222222222'
const BASE_SEPOLIA_CHAIN_ID = '0x14a34'
const ENOUGH_BALANCE = 10n ** 9n // 1000 USDC in minimum units

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = (server) => new Promise((resolve) => {
  server.close(resolve)
  server.closeAllConnections()
})

// Answers what the Safe account and the chain view ask: chain id, code at the Safe (so it counts as deployed) and the balanceOf eth_call.
function createFakeRpc () {
  const results = {
    eth_chainId: BASE_SEPOLIA_CHAIN_ID,
    net_version: '84532',
    eth_getCode: '0x6080',
    eth_call: '0x' + ENOUGH_BALANCE.toString(16).padStart(64, '0')
  }
  return createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      const answer = ({ id, method }) => ({
        jsonrpc: '2.0',
        id,
        ...(method in results ? { result: results[method] } : { error: { code: -32601, message: 'unsupported' } })
      })
      const parsed = JSON.parse(body)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(Array.isArray(parsed) ? parsed.map(answer) : answer(parsed)))
    })
  })
}

let seller
let facilitator
let rpc
let tempDir
let env
let owner
let first
let second

// Runs the real client as a child process: Core, the policies, the Safe wallet and the module must come from node_modules.
async function runClient () {
  const { stdout, stderr } = await run(process.execPath, ['clients/with-safe-native.ts'], { cwd: DEMO_DIR, env, timeout: 30_000 })
  const lines = stdout.trimEnd().split('\n')
  return { attempts: lines.slice(0, -1), signatures: lines.at(-1), safe: stderr.match(/buyer Safe: (0x[0-9a-fA-F]{40})/)?.[1] }
}

beforeAll(async () => {
  for (const name of ['@tetherto/wdk', '@tetherto/wdk-policies', '@tetherto/wdk-wallet-evm-erc-4337', '@space-uy/wdk-protocol-x402-evm']) {
    const installed = join(DEMO_DIR, 'node_modules', name)
    if (!existsSync(installed) || lstatSync(installed).isSymbolicLink()) {
      throw new Error(`${name} must be installed from tarballs and npm (not linked): run "npm ci" and "npm run install:forks" first`)
    }
  }

  facilitator = createSimulatedFacilitator(loadConfig({ PAY_TO, MODE: 'simulated' }))
  seller = await createSellerServer(loadConfig({ PAY_TO, MODE: 'simulated' }), facilitator)
  rpc = createFakeRpc()
  const [sellerPort, rpcPort] = await Promise.all([listen(seller), listen(rpc)])

  const seed = WDK.getRandomSeedPhrase()
  const ownerWallet = new WalletManagerEvm(seed, {})
  owner = await (await ownerWallet.getAccount(0)).getAddress()
  ownerWallet.dispose()

  tempDir = mkdtempSync(join(tmpdir(), 'with-safe-native-'))
  const { SAFE_ADDRESS, ...rest } = process.env
  env = {
    ...rest,
    SAFE_OWNER_SEED_PHRASE: seed,
    RPC_URL: `http://127.0.0.1:${rpcPort}`,
    SELLER_URL: `http://127.0.0.1:${sellerPort}/report`,
    PAY_TO,
    STORE_PATH: join(tempDir, 'store.sqlite')
  }

  first = await runClient()
  second = await runClient()
}, 90_000)

afterAll(async () => {
  await Promise.all([seller && close(seller), rpc && close(rpc)])
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

describe('with-safe-native.ts (a deployed Safe pays on Core, with policies)', () => {
  it('pays the first two attempts and blocks the third before signing', () => {
    expect(first.attempts).toEqual([
      expect.stringMatching(/^attempt 1 \| with-safe-native-1 \| settled \| 0\.02 USDC tx=0x[0-9a-f]{64}$/),
      expect.stringMatching(/^attempt 2 \| with-safe-native-2 \| settled \| 0\.02 USDC tx=0x[0-9a-f]{64}$/),
      'attempt 3 | with-safe-native-3 | blocked | DAILY_BUDGET_EXCEEDED'
    ])
    expect(first.signatures).toBe('signatures: 2')
  })

  it('pays from the Safe, not from its owner', () => {
    expect(first.safe).toBeDefined()
    expect(first.safe.toLowerCase()).not.toBe(owner.toLowerCase())
    expect(facilitator.settlements.map(({ payer }) => payer.toLowerCase())).toEqual([first.safe.toLowerCase(), first.safe.toLowerCase()])
  })

  it('returns what is stored when it runs again with the same store, without paying or signing', () => {
    expect(second.attempts).toEqual(first.attempts)
    expect(second.signatures).toBe('signatures: 0')
    expect(facilitator.settlements).toHaveLength(2)
  })

  it('does not print the seed phrase or signatures', () => {
    const output = [...first.attempts, first.signatures].join('\n')
    expect(output).not.toContain(env.SAFE_OWNER_SEED_PHRASE)
    expect(output).not.toMatch(/0x[0-9a-f]{130}/)
  })
})
