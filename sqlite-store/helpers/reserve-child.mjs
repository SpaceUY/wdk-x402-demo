// Child process for the "competing processes" tests. Usage: node reserve-child.mjs <file> <childIndex> <count> [same]
// Tries `count` reservations of 100 against a daily limit of 1_000 on the same SQLite file and prints the outcomes.
// With `same`, every child (and every try) uses the same paymentId, to race on the unique key.
import { createSqliteSpendStore } from '../create-sqlite-spend-store.js'

const [file, index, count, same] = process.argv.slice(2)
const store = createSqliteSpendStore(file)

const base = {
  budgetId: 'b1',
  fingerprint: 'fp',
  utcDay: '2026-12-04',
  network: 'eip155:84532',
  assetId: 'USDC',
  contract: '0x' + 'c0'.repeat(20),
  amount: 100n,
  payer: '0x' + '11'.repeat(20),
  payTo: '0x' + '22'.repeat(20),
  validAfter: 1_000,
  validBefore: 1_300,
  nonce: '0x' + '33'.repeat(32)
}
const limits = { dailyLimit: 1_000n, observedBalance: 1_000_000n }

const outcomes = { won: 0, existing: 0, limit_exceeded: 0 }
for (let i = 0; i < Number(count); i++) {
  const paymentId = same ? 'same' : `c${index}-${i}`
  const result = await store.reservePending({ ...base, paymentId }, limits)
  outcomes[result.outcome]++
}
store.close()
console.log(JSON.stringify(outcomes))
