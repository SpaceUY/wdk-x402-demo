// Builds one native case: Core, a real wallet-evm account (or a Safe account), wdk-policies, the SQLite store of the demo and the simulated seller.
import { existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import WDK from '@tetherto/wdk'
import WdkPolicies from '@tetherto/wdk-policies'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import { SeedSignerEvm } from '@tetherto/wdk-wallet-evm/signers'
import WalletManagerEvmErc4337 from '@tetherto/wdk-wallet-evm-erc-4337'
import { ASSET_CATALOG, createRpcChainView, createX402Client } from '@space-uy/wdk-protocol-x402-evm'
import { X402ProtocolEvm, createNativeAuthorizer } from '@space-uy/wdk-protocol-x402-evm/native'

import { loadConfig } from '../../seller-api/config.js'
import { createSellerServer } from '../../seller-api/server.js'
import { createSimulatedFacilitator } from '../../seller-api/simulated-facilitator.js'
import { createSqliteSpendStore } from '../../sqlite-store/create-sqlite-spend-store.js'

// Jest cannot import 'node:sqlite', so it comes from the process, like in the store.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite')

const DEMO_DIR = fileURLToPath(new URL('../..', import.meta.url))
const PAY_TO = '0x2222222222222222222222222222222222222222'
const BLOCKCHAIN = 'base-sepolia'
export const LABEL = 'x402'
const CHAIN_ID = 84532
const NETWORK = `eip155:${CHAIN_ID}`
const BUDGET_ID = 'native-cases'
const MAX_PER_PAYMENT = 20_000n
const MAX_VALIDITY_SECONDS = 300
const DAILY_LIMIT = 50_000n
const ENOUGH_BALANCE = 10n ** 9n // 1000 USDC in minimum units
const ASSET = ASSET_CATALOG[0]
const USDC = ASSET.contract
// The signer signs the struct that `types` describes, so the rule pins it whole.
const TRANSFER_WITH_AUTHORIZATION_TYPES = JSON.stringify({
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' }
  ]
})

// Counts at the owner's key, below any account and policy: both the EOA and the Safe account sign through SeedSignerEvm.
let ownerSignerCalls = 0
const signWithKey = SeedSignerEvm.prototype.signTypedData
SeedSignerEvm.prototype.signTypedData = function (typedData) {
  ownerSignerCalls++
  return signWithKey.call(this, typedData)
}

/** Rules that let the seller's payments through: a policy that allows both operations. */
export const allowPayments = (sellerOrigin) => ({
  id: 'native-allow',
  name: 'Allow the seller up to the per-payment cap',
  scope: 'project',
  rules: [
    {
      name: 'allow-seller-payment',
      operation: 'authorizePayment',
      action: 'ALLOW',
      conditions: [({ args }) => args[0].intent.origin === sellerOrigin && args[0].intent.amount <= MAX_PER_PAYMENT]
    },
    {
      name: 'allow-usdc-authorization-to-pay-to',
      operation: 'signTypedData',
      action: 'ALLOW',
      conditions: [({ args }) => JSON.stringify(args[0].types) === TRANSFER_WITH_AUTHORIZATION_TYPES &&
        args[0].domain.chainId === CHAIN_ID &&
        args[0].domain.name === ASSET.eip712Domain.name &&
        args[0].domain.version === ASSET.eip712Domain.version &&
        args[0].domain.verifyingContract.toLowerCase() === USDC.toLowerCase() &&
        args[0].message.to.toLowerCase() === PAY_TO &&
        args[0].message.value <= MAX_PER_PAYMENT &&
        args[0].message.validBefore <= BigInt(Math.floor(Date.now() / 1000) + MAX_VALIDITY_SECONDS)]
    }
  ]
})

// Answers what the wallet and the balance check ask (chain id, code at the Safe so it counts as deployed, and the balanceOf eth_call),
// in a batch or alone, and refuses everything else.
function createFakeRpc (balanceOf) {
  const results = {
    eth_chainId: () => '0x14a34',
    net_version: () => '84532',
    eth_getCode: () => '0x6080',
    // The holder is the last 20 bytes of the balanceOf calldata.
    eth_call: ([{ data }]) => '0x' + balanceOf('0x' + data.slice(-40)).toString(16).padStart(64, '0')
  }
  return createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      const answer = ({ id, method, params }) => ({
        jsonrpc: '2.0',
        id,
        ...(method in results ? { result: results[method](params) } : { error: { code: -32601, message: 'unsupported' } })
      })
      const parsed = JSON.parse(body)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(Array.isArray(parsed) ? parsed.map(answer) : answer(parsed)))
    })
  })
}

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = (server) => new Promise((resolve) => {
  server.close(resolve)
  server.closeAllConnections()
})

/**
 * @param {Object} [options]
 * @param {(info: { sellerOrigin: string }) => object[]} [options.policies] Policies to attach. Without them the account is not governed.
 * @param {string[]} [options.allowedOrigins] Origins the module rules allow. Defaults to the seller's.
 * @param {boolean} [options.safe] Pays from a deployed Safe (wdk-wallet-evm-erc-4337) instead of a plain account.
 * @param {string} [options.priceUnits] Price the seller asks, in minimum units. Defaults to the seller's.
 * @param {(holder: string) => bigint} [options.balanceOf] USDC balance the RPC gives each lowercase address.
 */
export async function createNativeCase ({ policies, allowedOrigins, safe = false, priceUnits, balanceOf = () => ENOUGH_BALANCE } = {}) {
  for (const name of ['@tetherto/wdk', '@tetherto/wdk-policies', '@tetherto/wdk-wallet-evm', '@tetherto/wdk-wallet-evm-erc-4337', '@space-uy/wdk-protocol-x402-evm']) {
    const installed = join(DEMO_DIR, 'node_modules', name)
    if (!existsSync(installed) || lstatSync(installed).isSymbolicLink()) {
      throw new Error(`${name} must be installed from tarballs and npm (not linked): run "npm ci" and "npm run install:forks" first`)
    }
  }

  const sellerConfig = loadConfig({ PAY_TO, MODE: 'simulated', PRICE_UNITS: priceUnits })
  const facilitator = createSimulatedFacilitator(sellerConfig)
  const seller = await createSellerServer(sellerConfig, facilitator)
  const sellerHeaders = []
  seller.on('request', (req) => sellerHeaders.push(req.headers))
  const rpc = createFakeRpc(balanceOf)
  const [sellerPort, rpcPort] = await Promise.all([listen(seller), listen(rpc)])
  const sellerOrigin = `http://127.0.0.1:${sellerPort}`
  const sellerUrl = `${sellerOrigin}/report`

  const tempDir = mkdtempSync(join(tmpdir(), 'native-case-'))
  const storePath = join(tempDir, 'store.sqlite')
  const store = createSqliteSpendStore(storePath)

  const signed = []
  const ownerSignerCallsBefore = ownerSignerCalls
  const wrapped = new WeakSet()
  const provider = `http://127.0.0.1:${rpcPort}`
  const wdk = new WDK(WDK.getRandomSeedPhrase())
    .registerWallet(BLOCKCHAIN, ...(safe
      ? [WalletManagerEvmErc4337, { chainId: CHAIN_ID, provider, safeModulesVersion: '0.3.0' }]
      : [WalletManagerEvm, { provider }]))
    // Registered before the policies are attached: it wraps the raw signer, so it only sees the signatures a policy let through.
    .registerMiddleware(BLOCKCHAIN, (account) => {
      if (wrapped.has(account)) return
      wrapped.add(account)
      const sign = account.signTypedData.bind(account)
      account.signTypedData = async (typedData) => {
        const signature = await sign(typedData)
        signed.push({ typedData, signature })
        return signature
      }
    })
  if (policies) {
    const engine = new WdkPolicies().attach(wdk, BLOCKCHAIN)
    engine.register(policies({ sellerOrigin }))
  }

  const rules = {
    allowedOrigins: allowedOrigins ?? [sellerOrigin],
    allowedRecipients: [PAY_TO],
    maxPerPayment: { USDC: MAX_PER_PAYMENT },
    maxValiditySeconds: MAX_VALIDITY_SECONDS
  }
  const budget = { id: BUDGET_ID, dailyLimits: { USDC: DAILY_LIMIT }, store }

  const getAccount = (index) => wdk.getAccount(BLOCKCHAIN, index)
  const clients = new Map()
  const clientFor = (index) => {
    if (!clients.has(index)) {
      const networks = [{ network: NETWORK, getAccount: () => getAccount(index) }]
      clients.set(index, createX402Client({
        networks,
        assets: ASSET_CATALOG,
        rules,
        budget,
        chain: createRpcChainView({ rpcUrls: { [NETWORK]: `http://127.0.0.1:${rpcPort}` } }),
        authorizer: createNativeAuthorizer({ networks, label: LABEL })
      }))
    }
    return clients.get(index)
  }

  const entries = () => {
    const db = new DatabaseSync(storePath, { readOnly: true })
    try {
      return db.prepare('SELECT payment_id, status, evidence FROM spend_entry ORDER BY payment_id').all()
        .map(({ payment_id: paymentId, status, evidence }) => ({ paymentId, status, evidence: evidence && JSON.parse(evidence) }))
    } finally {
      db.close()
    }
  }

  return {
    /** Every EIP-3009 signature the raw account made: {typedData, signature}. */
    signed,
    /** Calls that reached the owner's key in this case. */
    ownerSignerCalls: () => ownerSignerCalls - ownerSignerCallsBefore,
    getAccount,
    /** Registers the protocol on the account of that index, with the rules of this case. */
    registerProtocol: async (index = 0) => (await getAccount(index)).registerProtocol(LABEL, X402ProtocolEvm, { network: NETWORK, assets: ASSET_CATALOG, rules, budget }),
    pay: (paymentId, { index = 0 } = {}) => clientFor(index).fetch(sellerUrl, { paymentId }),
    /** Requests the seller got that carry a payment, not counting the first one that only asks for it. */
    paidRequests: () => sellerHeaders.filter((headers) => headers['payment-signature']),
    sellerRequests: () => sellerHeaders.length,
    entries,
    reserved: async (index = 0) => store.getReserved({ payer: await (await getAccount(index)).getAddress(), network: NETWORK, asset: USDC }),
    async close () {
      wdk.dispose()
      store.close()
      await Promise.all([close(seller), close(rpc)])
      rmSync(tempDir, { recursive: true, force: true })
    }
  }
}
