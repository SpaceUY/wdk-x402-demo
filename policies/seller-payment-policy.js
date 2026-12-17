// The WDK policy the native client and the native cases attach. One copy, so a fix reaches both.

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

/**
 * @param {{ sellerOrigin: string, payTo: string, asset: import('@space-uy/wdk-protocol-x402-evm').AssetInfo, chainId: number, maxPerPayment: bigint, maxValiditySeconds: number }} config
 * @returns {import('@tetherto/wdk-policies').Policy}
 */
export function sellerPaymentPolicy ({ sellerOrigin, payTo, asset, chainId, maxPerPayment, maxValiditySeconds }) {
  return {
    id: 'seller-payment',
    name: 'Allow the seller up to the per-payment cap',
    scope: 'project',
    rules: [
      {
        name: 'allow-seller-payment',
        operation: 'authorizePayment',
        action: 'ALLOW',
        conditions: [({ args: [{ intent }] }) => intent.origin === sellerOrigin && intent.amount <= maxPerPayment]
      },
      {
        name: 'allow-usdc-authorization-to-pay-to',
        operation: 'signTypedData',
        action: 'ALLOW',
        conditions: [({ args: [{ types, domain, message }] }) => JSON.stringify(types) === TRANSFER_WITH_AUTHORIZATION_TYPES &&
          domain.chainId === chainId &&
          domain.name === asset.eip712Domain.name &&
          domain.version === asset.eip712Domain.version &&
          domain.verifyingContract.toLowerCase() === asset.contract.toLowerCase() &&
          message.to.toLowerCase() === payTo.toLowerCase() &&
          message.value <= maxPerPayment &&
          message.validBefore <= BigInt(Math.floor(Date.now() / 1000) + maxValiditySeconds)]
      }
    ]
  }
}
