import { loadConfig } from './config.js'
import { createSellerServer } from './server.js'

const config = loadConfig()
const server = await createSellerServer(config)

server.listen(config.port, () => {
  console.log(`seller-api listening on :${config.port} (mode ${config.mode}, network ${config.network}, price ${config.priceUnits} units)`)
})
