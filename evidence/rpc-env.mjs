// RPC endpoint for the evidence scripts: SOLANA_RPC_URL, or a Helius key from which the URL is built here.
// The URL may carry a key: never print it; report only the provider host.
export function endpointFromEnv(env = process.env) {
  if (env.SOLANA_RPC_URL) return { endpoint: env.SOLANA_RPC_URL, provider: new URL(env.SOLANA_RPC_URL).hostname };
  if (env.HELIUS_API_KEY) {
    if (!/^[A-Za-z0-9-]{20,64}$/.test(env.HELIUS_API_KEY)) throw Error('HELIUS_API_KEY has an unexpected shape');
    return { endpoint: `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`, provider: 'mainnet.helius-rpc.com' };
  }
  throw Error('set SOLANA_RPC_URL or HELIUS_API_KEY (e.g. via op run)');
}
