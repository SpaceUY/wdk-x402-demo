import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import WDK, { type WdkAccount } from '@tetherto/wdk'
import WdkPolicies from '@tetherto/wdk-policies'
import WalletManagerEvmErc4337, { type WalletAccountEvmErc4337 } from '@tetherto/wdk-wallet-evm-erc-4337'
import { formatUnits } from 'viem'
import { ASSET_CATALOG, createRpcChainView, createX402Client } from '@space-uy/wdk-protocol-x402-evm'
import { X402ProtocolEvm, createNativeAuthorizer } from '@space-uy/wdk-protocol-x402-evm/native'

import { createSqliteSpendStore } from '../sqlite-store/create-sqlite-spend-store.js'

type Config = Parameters<typeof createX402Client>[0]
type Result = Awaited<ReturnType<ReturnType<typeof createX402Client>['fetch']>>
type RegisterWallet = Parameters<WDK['registerWallet']>

const NETWORK = 'eip155:84532'
const CHAIN_ID = 84532
const BLOCKCHAIN = 'base-sepolia'
const LABEL = 'x402'
const USDC_DECIMALS = 6
const MAX_PER_PAYMENT = 20_000n
const MAX_VALIDITY_SECONDS = 300
const ASSET = ASSET_CATALOG.find(({ network }) => network === NETWORK)!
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

const required = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const sellerUrl = required('SELLER_URL')
const sellerOrigin = new URL(sellerUrl).origin
const rpcUrl = required('RPC_URL')
const payTo = required('PAY_TO')
const storePath = process.env.STORE_PATH ?? './data/safe-native.sqlite'
mkdirSync(dirname(storePath), { recursive: true })

// The Safe account on Core: it pays from the Safe's address and balance, and its owner signs for it (ERC-1271).
// Core types registerWallet against the base WalletManager and its config, hence the casts. The Safe config types also
// require bundlerUrl, but signing never calls the bundler, so none is configured.
const safeAddress = process.env.SAFE_ADDRESS
const wdk = new WDK(required('SAFE_OWNER_SEED_PHRASE')).registerWallet(
  BLOCKCHAIN,
  WalletManagerEvmErc4337 as unknown as RegisterWallet[1],
  { chainId: CHAIN_ID, provider: rpcUrl, safeModulesVersion: '0.3.0', ...(safeAddress && { safeAddresses: { "0'/0/0": safeAddress } }) } as unknown as RegisterWallet[2]
)

// Both evaluations of a payment are governed: the intent (authorizePayment) and the signature (signTypedData).
// Anything else, or a payment to another seller, recipient or token, is denied before the owner signs.
new WdkPolicies().attach(wdk, BLOCKCHAIN).register([{
  id: 'safe-pays-seller',
  name: 'The Safe pays the seller up to the per-payment cap',
  scope: 'project',
  rules: [
    {
      name: 'allow-seller-payment',
      operation: 'authorizePayment',
      action: 'ALLOW',
      conditions: [({ args }) => {
        const [{ intent }] = args as [{ intent: { origin: string, amount: bigint } }]
        return intent.origin === sellerOrigin && intent.amount <= MAX_PER_PAYMENT
      }]
    },
    {
      name: 'allow-usdc-authorization-to-pay-to',
      operation: 'signTypedData',
      action: 'ALLOW',
      conditions: [({ args }) => {
        const [{ types, domain, message }] = args as [{
          types: unknown,
          domain: { chainId: unknown, name: unknown, version: unknown, verifyingContract: string },
          message: { to: string, value: bigint, validBefore: bigint }
        }]
        return JSON.stringify(types) === TRANSFER_WITH_AUTHORIZATION_TYPES &&
          domain.chainId === CHAIN_ID &&
          domain.name === ASSET.eip712Domain.name &&
          domain.version === ASSET.eip712Domain.version &&
          domain.verifyingContract.toLowerCase() === USDC.toLowerCase() &&
          message.to.toLowerCase() === payTo.toLowerCase() &&
          message.value <= MAX_PER_PAYMENT &&
          message.validBefore <= BigInt(Math.floor(Date.now() / 1000) + MAX_VALIDITY_SECONDS)
      }]
    }
  ]
}])

// Core types its accounts as IWalletAccount; the wallet registered above makes them Safe accounts, which can sign typed data.
const getAccount = async () => await wdk.getAccount(BLOCKCHAIN) as WalletAccountEvmErc4337 & WdkAccount
const account = await getAccount()
console.error(`buyer Safe: ${await account.getAddress()}`)

const rules = {
  allowedOrigins: [sellerOrigin],
  allowedRecipients: [payTo],
  maxPerPayment: { USDC: MAX_PER_PAYMENT },
  maxValiditySeconds: MAX_VALIDITY_SECONDS
}
const budget = {
  id: 'safe-native',
  dailyLimits: { USDC: 50_000n },
  store: createSqliteSpendStore(storePath) as Config['budget']['store']
}

account.registerProtocol(LABEL, X402ProtocolEvm, { network: NETWORK, assets: ASSET_CATALOG, rules, budget })

// Core must return the same decorated account on every call, or the registration above is lost.
const networks = [{ network: NETWORK, getAccount }]
let signatures = 0

const client = createX402Client({
  networks,
  assets: ASSET_CATALOG,
  rules,
  budget,
  chain: createRpcChainView({ rpcUrls: { [NETWORK]: rpcUrl } }),
  authorizer: createNativeAuthorizer({ networks, label: LABEL }),
  onPaymentEvent: (event) => { if (event.type === 'signed') signatures++ }
})

function describe (result: Result): [string, string] {
  switch (result.status) {
    case 'settled': return ['settled', `${formatUnits(result.payment.amount, USDC_DECIMALS)} ${result.payment.assetId} tx=${result.txHash}`]
    case 'rejected': return ['blocked', result.error.code]
    case 'pending': return ['pending', result.reason]
    case 'released': return ['released', result.evidence.kind]
    case 'free': return ['free', 'no payment required']
  }
}

// Same format as the other clients: attempt <n> | <paymentId> | <status> | <detail>
for (const attempt of [1, 2, 3]) {
  const paymentId = `with-safe-native-${attempt}`
  const [status, detail] = await client.fetch(sellerUrl, { paymentId }).then(describe, (error: Error) => ['error', error.message])
  console.log(`attempt ${attempt} | ${paymentId} | ${status} | ${detail}`)
}
console.log(`signatures: ${signatures}`)
wdk.dispose()
