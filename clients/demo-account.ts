import { createPublicClient, erc20Abi, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { createX402Client } from '@space-uy/wdk-protocol-x402-evm'

// The package does not export its account type, so it is taken from the config of createX402Client.
type NetworkConfig = Parameters<typeof createX402Client>[0]['networks'][number]
export type X402Account = Awaited<ReturnType<NetworkConfig['getAccount']>>

// shortcut: a plain viem account stands in for the wallet; in production this is a real WDK account, whose signTypedData the Core policies govern.
export function createDemoAccount (privateKey: `0x${string}`, rpcUrl: string): X402Account {
  const account = privateKeyToAccount(privateKey)
  const client = createPublicClient({ transport: http(rpcUrl) })

  return {
    getAddress: async () => account.address,
    getTokenBalance: (token) => client.readContract({
      address: token as `0x${string}`,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account.address]
    }),
    signTypedData: (typedData) => account.signTypedData(typedData as Parameters<typeof account.signTypedData>[0])
  }
}
