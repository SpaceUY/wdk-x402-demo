import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import WDK, { type WdkAccount } from '@tetherto/wdk'
import WalletManagerEvm, { type WalletAccountEvm } from '@tetherto/wdk-wallet-evm'
import { formatUnits } from 'viem'
import { ASSET_CATALOG, createRpcChainView, createX402Client } from '@space-uy/wdk-protocol-x402-evm'
import { X402ProtocolEvm, createNativeAuthorizer } from '@space-uy/wdk-protocol-x402-evm/native'

import { createSqliteSpendStore } from '../sqlite-store/create-sqlite-spend-store.js'

type Config = Parameters<typeof createX402Client>[0]
type Result = Awaited<ReturnType<ReturnType<typeof createX402Client>['fetch']>>

const NETWORK = 'eip155:84532'
const BLOCKCHAIN = 'base-sepolia'
const LABEL = 'x402'
const USDC_DECIMALS = 6

const required = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const sellerUrl = required('SELLER_URL')
const rpcUrl = required('RPC_URL')
const storePath = process.env.STORE_PATH ?? './data/native.sqlite'
mkdirSync(dirname(storePath), { recursive: true })

const wdk = new WDK(required('BUYER_SEED_PHRASE')).registerWallet(BLOCKCHAIN, WalletManagerEvm, { provider: rpcUrl })
// Core types its accounts as IWalletAccount; the wallet registered above makes them EVM accounts, which can sign typed data.
const getAccount = async () => await wdk.getAccount(BLOCKCHAIN) as WalletAccountEvm & WdkAccount
const account = await getAccount()
console.error(`buyer address: ${await account.getAddress()}`)

const rules = {
  allowedOrigins: [new URL(sellerUrl).origin],
  allowedRecipients: [required('PAY_TO')],
  maxPerPayment: { USDC: 20_000n },
  maxValiditySeconds: 300
}
const budget = {
  id: 'native',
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

// Same format as manual.ts and with-module.ts: attempt <n> | <paymentId> | <status> | <detail>
for (const attempt of [1, 2, 3]) {
  const paymentId = `with-wdk-native-${attempt}`
  const [status, detail] = await client.fetch(sellerUrl, { paymentId }).then(describe, (error: Error) => ['error', error.message])
  console.log(`attempt ${attempt} | ${paymentId} | ${status} | ${detail}`)
}
console.log(`signatures: ${signatures}`)
wdk.dispose()
