import { createPublicClient, erc20Abi, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { X402Account } from '@space-uy/wdk-protocol-x402-evm'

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
