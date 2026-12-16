// SQLite-only behavior: restart, big amounts, rollback and several processes on one file.
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createSqliteSpendStore } from './create-sqlite-spend-store.js'

const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
const run = promisify(execFile)
const CHILD = fileURLToPath(new URL('./helpers/reserve-child.mjs', import.meta.url))

const CONTRACT = '0x' + 'c0'.repeat(20)
const PAYER = '0x' + '11'.repeat(20)
const entry = (overrides = {}) => ({
  budgetId: 'b1',
  paymentId: 'p1',
  fingerprint: 'fp-1',
  utcDay: '2026-12-04',
  network: 'eip155:84532',
  assetId: 'USDC',
  contract: CONTRACT,
  amount: 20_000n,
  payer: PAYER,
  payTo: '0x' + '22'.repeat(20),
  validAfter: 1_000,
  validBefore: 1_300,
  nonce: '0x' + '33'.repeat(32),
  ...overrides
})
const limits = (overrides = {}) => ({ dailyLimit: 10n ** 30n, observedBalance: 10n ** 30n, ...overrides })
const KEY = { budgetId: 'b1', paymentId: 'p1' }
const SETTLEMENT = { kind: 'settlement', txHash: '0x' + 'ab'.repeat(32) }

let dir
let file
const open = []
const openStore = () => {
  const store = createSqliteSpendStore(file)
  open.push(store)
  return store
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'x402-sqlite-own-'))
  file = join(dir, 'spend.sqlite')
})
afterEach(() => {
  for (const store of open.splice(0)) { try { store.close() } catch {} }
  rmSync(dir, { recursive: true, force: true })
})

describe('restart', () => {
  it('returns the same state after closing and reopening the file', async () => {
    const first = openStore()
    await first.reservePending(entry({ paymentId: 'pA' }), limits())
    await first.reservePending(entry({ paymentId: 'pB' }), limits())
    const settled = await first.confirm({ budgetId: 'b1', paymentId: 'pA' }, SETTLEMENT)
    const pending = await first.get({ budgetId: 'b1', paymentId: 'pB' })
    first.close()

    const second = openStore()
    expect(await second.get({ budgetId: 'b1', paymentId: 'pA' })).toEqual(settled)
    expect(await second.get({ budgetId: 'b1', paymentId: 'pB' })).toEqual(pending)
    expect(await second.getReserved({ payer: PAYER, network: 'eip155:84532', asset: CONTRACT })).toBe(20_000n)
  })

  it('still counts the spend of before the restart against the daily limit', async () => {
    const tight = limits({ dailyLimit: 20_000n })
    const first = openStore()
    await first.reservePending(entry(), tight)
    await first.confirm(KEY, SETTLEMENT)
    first.close()

    const second = openStore()
    const next = await second.reservePending(entry({ paymentId: 'p2' }), tight)
    expect(next).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
  })

  it('recovers the same attempt after a restart (existing, then settle)', async () => {
    const first = openStore()
    const won = await first.reservePending(entry(), limits())
    first.close()

    const second = openStore()
    const again = await second.reservePending(entry(), limits())
    expect(again).toEqual({ outcome: 'existing', entry: won.entry })
    expect((await second.confirm(KEY, SETTLEMENT)).status).toBe('settled')
  })
})

describe('big amounts', () => {
  it('keeps amounts above 2^53 exact across a restart and when added up', async () => {
    const a = 2n ** 60n + 1n
    const b = 2n ** 60n + 2n
    const first = openStore()
    await first.reservePending(entry({ paymentId: 'pA', amount: a }), limits())
    await first.reservePending(entry({ paymentId: 'pB', amount: b }), limits())
    first.close()

    const second = openStore()
    expect((await second.get({ budgetId: 'b1', paymentId: 'pA' })).amount).toBe(a)
    expect(await second.getReserved({ payer: PAYER, network: 'eip155:84532', asset: CONTRACT })).toBe(a + b)
  })

  it('checks the daily limit with exact bigint math', async () => {
    const a = 2n ** 60n + 1n
    const first = openStore()
    await first.reservePending(entry({ paymentId: 'pA', amount: a }), limits())
    const result = await first.reservePending(entry({ paymentId: 'pB', amount: a }), limits({ dailyLimit: 2n * a - 1n }))
    expect(result).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
  })
})

describe('entry shape', () => {
  it('leaves evidence out (not null) while the attempt is pending', async () => {
    const store = openStore()
    const { entry: won } = await store.reservePending(entry(), limits())
    expect(Object.hasOwn(won, 'evidence')).toBe(false)
    expect(Object.hasOwn(await store.get(KEY), 'evidence')).toBe(false)
    expect(Object.hasOwn(await store.confirm(KEY, SETTLEMENT), 'evidence')).toBe(true)
  })
})

describe('transactions', () => {
  it('keeps the entry pending when the evidence cannot be saved', async () => {
    const store = openStore()
    await store.reservePending(entry(), limits())
    await expect(store.confirm(KEY, { kind: 'settlement', txHash: 1n })).rejects.toThrow()
    expect((await store.get(KEY)).status).toBe('pending')
    expect((await store.confirm(KEY, SETTLEMENT)).status).toBe('settled')
  })

  it('stores nothing when a field is missing', async () => {
    const store = openStore()
    await expect(store.reservePending(entry({ payTo: undefined }), limits())).rejects.toThrow()
    expect(await store.get(KEY)).toBeNull()
    expect(await store.reservePending(entry(), limits())).toMatchObject({ outcome: 'won' })
  })
})

describe('schema', () => {
  // A second, raw connection: these checks look at the file itself, not at the store's own code.
  const rawInsert = (db, paymentId, status = 'pending') => db.exec(
    `INSERT INTO spend_entry VALUES ('b1', '${paymentId}', 'f', 'd', 'n', 'a', 'c', '1', 'x', 'y', 1, 2, 'n', '${status}', NULL, NULL)`)

  it('keeps the file in WAL mode', () => {
    openStore()
    const raw = new DatabaseSync(file)
    expect(raw.prepare('PRAGMA journal_mode').get().journal_mode).toBe('wal')
    raw.close()
  })

  it('refuses a second row with the same (budget_id, payment_id)', () => {
    openStore()
    const raw = new DatabaseSync(file)
    rawInsert(raw, 'p1')
    expect(() => rawInsert(raw, 'p1')).toThrow(/UNIQUE/)
    raw.close()
  })

  it('refuses a status outside the four of the contract', () => {
    openStore()
    const raw = new DatabaseSync(file)
    expect(() => rawInsert(raw, 'p1', 'reserved')).toThrow(/CHECK/)
    raw.close()
  })
})

describe('migration', () => {
  it('adds reason to a file created with the old schema and keeps reading its rows', async () => {
    const raw = new DatabaseSync(file)
    raw.exec(`CREATE TABLE spend_entry (
      budget_id TEXT NOT NULL, payment_id TEXT NOT NULL, fingerprint TEXT NOT NULL, utc_day TEXT NOT NULL,
      network TEXT NOT NULL, asset_id TEXT NOT NULL, contract TEXT NOT NULL, amount TEXT NOT NULL,
      payer TEXT NOT NULL, pay_to TEXT NOT NULL, valid_after INTEGER NOT NULL, valid_before INTEGER NOT NULL,
      nonce TEXT NOT NULL, status TEXT NOT NULL, evidence TEXT, PRIMARY KEY (budget_id, payment_id))`)
    const old = entry()
    raw.prepare('INSERT INTO spend_entry VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)').run(
      old.budgetId, old.paymentId, old.fingerprint, old.utcDay, old.network, old.assetId, old.contract,
      String(old.amount), old.payer, old.payTo, old.validAfter, old.validBefore, old.nonce, 'pending')
    raw.close()

    const store = openStore()
    expect(await store.get(KEY)).toEqual({ ...old, status: 'pending' })
    expect(await store.notePending(KEY, 'no receipt')).toEqual({ ...old, status: 'pending', reason: 'no receipt' })
    store.close()

    expect(await openStore().get(KEY)).toMatchObject({ status: 'pending', reason: 'no receipt' })
  })
})

describe('competing processes on one file', () => {
  const spawnChildren = (target, count, extra = []) => [0, 1, 2, 3].map((index) =>
    run(process.execPath, ['--no-warnings', CHILD, target, String(index), String(count), ...extra]))
  const parse = (results) => results.map(({ stdout }) => JSON.parse(stdout))
  const total = (outcomes, key) => outcomes.reduce((sum, o) => sum + o[key], 0)

  it('lets in exactly as many reservations as the daily limit allows', async () => {
    createSqliteSpendStore(file).close() // create the file once, so the children only open it
    const outcomes = parse(await Promise.all(spawnChildren(file, 25)))

    expect(total(outcomes, 'won')).toBe(10) // 100 tries of 100 against a limit of 1_000
    const store = openStore()
    expect(await store.getReserved({ payer: PAYER, network: 'eip155:84532', asset: CONTRACT })).toBe(1_000n)
  }, 60_000)

  it('survives several processes creating the same new file at once', async () => {
    // The file does not exist yet: the children race on creating it and on the pragmas.
    // With busy_timeout set after journal_mode, this crashed with "database is locked" in the SP6 spike.
    for (let round = 0; round < 10; round++) {
      const target = join(dir, `fresh-${round}.sqlite`)
      const outcomes = parse(await Promise.all(spawnChildren(target, 5)))
      expect(total(outcomes, 'won')).toBe(10) // 4 children x 5 tries of 100 against a limit of 1_000
    }
  }, 120_000)

  it('lets one process win the same paymentId and answers existing to the rest', async () => {
    createSqliteSpendStore(file).close()
    const outcomes = parse(await Promise.all(spawnChildren(file, 10, ['same'])))

    expect(total(outcomes, 'won')).toBe(1)
    expect(total(outcomes, 'existing')).toBe(39)
  }, 60_000)
})
