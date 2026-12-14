import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { formatUnits } from 'viem'
import { ASSET_CATALOG, createRpcChainView, createX402Client } from '@space-uy/wdk-protocol-x402-evm'

import { createSqliteSpendStore } from '../sqlite-store/create-sqlite-spend-store.js'
import { createDemoAccount } from './demo-account.ts'

type Config = Parameters<typeof createX402Client>[0]
type Result = Awaited<ReturnType<ReturnType<typeof createX402Client>['fetch']>>

const NETWORK = 'eip155:84532'
const USDC_DECIMALS = 6

const required = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const sellerUrl = required('SELLER_URL')
const rpcUrl = required('RPC_URL')
const storePath = process.env.STORE_PATH ?? './data/with-module.sqlite'
mkdirSync(dirname(storePath), { recursive: true })
const account = createDemoAccount(required('BUYER_PRIVATE_KEY') as `0x${string}`, rpcUrl)

let signatures = 0

const client = createX402Client({
  networks: [{ network: NETWORK, getAccount: async () => account }],
  assets: ASSET_CATALOG,
  rules: {
    allowedOrigins: [new URL(sellerUrl).origin],
    allowedRecipients: [required('PAY_TO')],
    maxPerPayment: { USDC: 20_000n },
    maxValiditySeconds: 300
  },
  budget: {
    id: 'with-module',
    dailyLimits: { USDC: 50_000n },
    store: createSqliteSpendStore(storePath) as Config['budget']['store']
  },
  chain: createRpcChainView({ rpcUrls: { [NETWORK]: rpcUrl } }),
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

// Same format as manual.ts: attempt <n> | <paymentId> | <status> | <detail>
for (const attempt of [1, 2, 3]) {
  const paymentId = `with-module-${attempt}`
  const [status, detail] = await client.fetch(sellerUrl, { paymentId }).then(describe, (error: Error) => ['error', error.message])
  console.log(`attempt ${attempt} | ${paymentId} | ${status} | ${detail}`)
}
console.log(`signatures: ${signatures}`)
