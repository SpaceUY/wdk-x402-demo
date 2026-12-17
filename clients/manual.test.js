import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { decodePaymentSignatureHeader, encodePaymentRequiredHeader } from '@x402/core/http'
import { verifyTypedData } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

import { loadConfig } from '../seller-api/config.js'
import { createSellerServer } from '../seller-api/server.js'
import { createSimulatedFacilitator } from '../seller-api/simulated-facilitator.js'

const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
const run = promisify(execFile)
const DEMO_DIR = fileURLToPath(new URL('..', import.meta.url))
const PAY_TO = '0x2222222222222222222222222222222222222222'
const ENOUGH_BALANCE = 10n ** 9n // 1000 USDC in minimum units

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = (server) => new Promise((resolve) => {
  server.close(resolve)
  server.closeAllConnections()
})

// Answers the balanceOf eth_call of the demo account and refuses everything else.
function createFakeRpc () {
  return createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      const { id, method } = JSON.parse(body)
      const reply = method === 'eth_call'
        ? { result: '0x' + ENOUGH_BALANCE.toString(16).padStart(64, '0') }
        : { error: { code: -32601, message: 'unsupported' } }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id, ...reply }))
    })
  })
}

let seller
let facilitator
let rpc
let tempDir
let env
let first
let second
const authorizations = [] // what the seller received: the simulated facilitator does not check signatures, so the test does

// manual.ts imports only types from the module, which vanish at runtime, so it runs without the module.
async function runClient (clientEnv = env) {
  const { stdout } = await run(process.execPath, ['clients/manual.ts'], { cwd: DEMO_DIR, env: clientEnv, timeout: 30_000 })
  const lines = stdout.trimEnd().split('\n')
  return { attempts: lines.slice(0, -1), signatures: lines.at(-1) }
}

beforeAll(async () => {
  facilitator = createSimulatedFacilitator(loadConfig({ PAY_TO, MODE: 'simulated' }))
  const settle = facilitator.settle
  facilitator.settle = (payload, requirements) => {
    authorizations.push(payload.payload)
    return settle(payload, requirements)
  }
  seller = await createSellerServer(loadConfig({ PAY_TO, MODE: 'simulated' }), facilitator)
  rpc = createFakeRpc()
  const [sellerPort, rpcPort] = await Promise.all([listen(seller), listen(rpc)])

  tempDir = mkdtempSync(join(tmpdir(), 'manual-'))
  env = {
    ...process.env,
    BUYER_PRIVATE_KEY: generatePrivateKey(),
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

describe('manual.ts (every step written by hand)', () => {
  it('pays the first two attempts and blocks the third before signing', () => {
    expect(first.attempts).toEqual([
      expect.stringMatching(/^attempt 1 \| manual-1 \| settled \| 0\.02 USDC tx=0x[0-9a-f]{64}$/),
      expect.stringMatching(/^attempt 2 \| manual-2 \| settled \| 0\.02 USDC tx=0x[0-9a-f]{64}$/),
      'attempt 3 | manual-3 | blocked | DAILY_BUDGET_EXCEEDED'
    ])
    expect(first.signatures).toBe('signatures: 2')
  })

  it('makes the seller receive exactly two payments', () => {
    expect(facilitator.settlements).toHaveLength(2)
  })

  it('returns what is stored when it runs again with the same store, without paying or signing', () => {
    expect(second.attempts).toEqual(first.attempts)
    expect(second.signatures).toBe('signatures: 0')
    expect(facilitator.settlements).toHaveLength(2)
  })

  it('blocks every attempt before signing when the seller is not an allowed recipient', async () => {
    const other = await runClient({ ...env, PAY_TO: '0x3333333333333333333333333333333333333333', STORE_PATH: join(tempDir, 'other.sqlite') })
    expect(other.attempts).toEqual([1, 2, 3].map((n) => `attempt ${n} | manual-${n} | blocked | RECIPIENT_NOT_ALLOWED`))
    expect(other.signatures).toBe('signatures: 0')
    expect(facilitator.settlements).toHaveLength(2)
  })

  it('signs a valid EIP-3009 authorization for each payment', async () => {
    const buyer = privateKeyToAccount(env.BUYER_PRIVATE_KEY).address
    expect(authorizations).toHaveLength(2)
    expect(new Set(authorizations.map(({ authorization }) => authorization.nonce)).size).toBe(2)

    for (const { authorization, signature } of authorizations) {
      expect(authorization.from).toBe(buyer)
      // 300 s of validity plus the 10 s clock margin before signing.
      expect(Number(authorization.validBefore) - Number(authorization.validAfter)).toBeLessThanOrEqual(310)
      const valid = await verifyTypedData({
        address: buyer,
        signature,
        domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' },
        types: {
          TransferWithAuthorization: [
            { name: 'from', type: 'address' },
            { name: 'to', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'validAfter', type: 'uint256' },
            { name: 'validBefore', type: 'uint256' },
            { name: 'nonce', type: 'bytes32' }
          ]
        },
        primaryType: 'TransferWithAuthorization',
        message: {
          from: authorization.from,
          to: authorization.to,
          value: BigInt(authorization.value),
          validAfter: BigInt(authorization.validAfter),
          validBefore: BigInt(authorization.validBefore),
          nonce: authorization.nonce
        }
      })
      expect(valid).toBe(true)
    }
  })

  it('stores its attempts under the budget id "manual"', () => {
    const db = new DatabaseSync(env.STORE_PATH)
    try {
      expect(db.prepare('SELECT DISTINCT budget_id FROM spend_entry').all().map((row) => row.budget_id)).toEqual(['manual'])
    } finally {
      db.close()
    }
  })

  it('keeps a payment pending when the response is lost, and does not free its budget', async () => {
    const lostFacilitator = createSimulatedFacilitator(loadConfig({ PAY_TO, MODE: 'simulated' }))
    const lostSeller = await createSellerServer(loadConfig({ PAY_TO, MODE: 'simulated', SIMULATED_LOSE_RESPONSE: 'true' }), lostFacilitator)
    try {
      const lostEnv = { ...env, SELLER_URL: `http://127.0.0.1:${await listen(lostSeller)}/report`, STORE_PATH: join(tempDir, 'lost.sqlite') }

      const lost = await runClient(lostEnv)
      expect(lost.attempts).toEqual([
        expect.stringMatching(/^attempt 1 \| manual-1 \| pending \| The authorized request did not complete/),
        expect.stringMatching(/^attempt 2 \| manual-2 \| pending \| The authorized request did not complete/),
        'attempt 3 | manual-3 | blocked | DAILY_BUDGET_EXCEEDED'
      ])
      expect(lost.signatures).toBe('signatures: 2')

      const pendingLine = (n) => `attempt ${n} | manual-${n} | pending | The payment is still pending; reconcile it before paying again`
      const again = await runClient(lostEnv)
      expect(again.attempts).toEqual([pendingLine(1), pendingLine(2), 'attempt 3 | manual-3 | blocked | DAILY_BUDGET_EXCEEDED'])
      expect(again.signatures).toBe('signatures: 0')
      expect(lostFacilitator.settlements).toHaveLength(2)
    } finally {
      await close(lostSeller)
    }
  })

  it('never signs an authorization that is already expired, even for an offer of a few seconds', async () => {
    const received = [] // { validBefore, receivedAt } of each authorization the seller gets
    const shortSeller = createServer((req, res) => {
      const header = req.headers['payment-signature']
      if (header) {
        const { validBefore } = decodePaymentSignatureHeader(header).payload.authorization
        received.push({ validBefore: Number(validBefore), receivedAt: Math.floor(Date.now() / 1000) })
        res.writeHead(500)
        return res.end()
      }
      const offer = {
        x402Version: 2,
        resource: { url: `http://${req.headers.host}/report` },
        accepts: [{ scheme: 'exact', network: 'eip155:84532', asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', amount: '20000', payTo: PAY_TO, maxTimeoutSeconds: 5, extra: { name: 'USDC', version: '2' } }]
      }
      res.writeHead(402, { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(offer) })
      res.end('{}')
    })
    try {
      const shortEnv = { ...env, SELLER_URL: `http://127.0.0.1:${await listen(shortSeller)}/report`, STORE_PATH: join(tempDir, 'short.sqlite') }
      await runClient(shortEnv)
      expect(received.length).toBeGreaterThan(0)
      for (const { validBefore, receivedAt } of received) expect(validBefore).toBeGreaterThan(receivedAt)
    } finally {
      await close(shortSeller)
    }
  })

  it('does not print keys or signatures', () => {
    const output = [...first.attempts, first.signatures].join('\n')
    expect(output).not.toContain(env.BUYER_PRIVATE_KEY)
    expect(output).not.toMatch(/0x[0-9a-f]{130}/)
  })
})
