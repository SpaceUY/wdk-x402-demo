import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSqliteSpendStore } from './create-sqlite-spend-store.js'
import { runSpendStoreConformance } from './spend-store.conformance.js'

const dirs = []
const stores = []

afterEach(() => {
  for (const store of stores.splice(0)) store.close?.()
})
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

runSpendStoreConformance('sqlite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'x402-sqlite-'))
  dirs.push(dir)
  const store = createSqliteSpendStore(join(dir, 'spend.sqlite'))
  stores.push(store)
  return store
})
