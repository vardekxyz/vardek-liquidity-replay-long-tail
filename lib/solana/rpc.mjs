// Read-only finalized Solana RPC client.
// Adapted from Vardek Market Intelligence research/rpc.mjs.
// Verified upstream reference: 8108e16262326d1fc94d810b7733b0b1fe677ab0.
// This app adds an explicit call budget, bounded retries for HTTP 429/5xx and timeouts (Retry-After honored),
// and suppresses endpoint URLs in error messages (they may contain credentials).

export class RpcError extends Error {
  constructor(message, { kind, status } = {}) {
    super(message);
    this.kind = kind; // 'http' | 'rpc' | 'budget' | 'timeout' | 'shape'
    this.status = status;
  }
}

export function createRpc({ endpoint, fetcher = globalThis.fetch, timeoutMs = 20000, budget = 5000, retries = 4, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const url = URL.parse(endpoint ?? '');
  if (!url || url.username || url.password || url.hash) throw new RpcError('invalid RPC endpoint', { kind: 'shape' });
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new RpcError('invalid RPC transport', { kind: 'shape' });
  }
  let id = 0;
  let used = 0;

  async function call(method, params) {
    for (let attempt = 0; ; attempt++) {
      if (used >= budget) throw new RpcError(`RPC call budget of ${budget} exhausted`, { kind: 'budget' });
      used++;
      const requestId = ++id;
      let res;
      try {
        res = await fetcher(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        if (attempt < retries) { await sleep(backoff(attempt)); continue; }
        throw new RpcError(`${method}: ${e?.name === 'TimeoutError' ? 'timeout' : 'network error'}`, { kind: 'timeout' });
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const ra = Number(res.headers?.get?.('retry-after'));
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30000) : backoff(attempt));
          continue;
        }
        throw new RpcError(`${method}: HTTP ${res.status}`, { kind: 'http', status: res.status });
      }
      if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`, { kind: 'http', status: res.status });
      const body = JSON.parse(await res.text(), (_, value, context) => {
        if (typeof value === 'number' && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? '')) return context.source;
        return value;
      });
      if (body.id !== requestId) throw new RpcError(`${method}: response id mismatch`, { kind: 'shape' });
      if (body.error) {
        // -32007/-32009/-32004: slot skipped / not available yet; retrying does not help for finalized history
        throw new RpcError(`${method}: rpc error ${body.error.code}`, { kind: 'rpc', status: body.error.code });
      }
      if (!Object.hasOwn(body, 'result')) throw new RpcError(`${method}: no result`, { kind: 'shape' });
      return body.result;
    }
  }

  return Object.freeze({
    get used() { return used; },
    finalizedSlot: () => call('getSlot', [{ commitment: 'finalized' }]),
    signatures(address, { before, until, limit = 1000 } = {}) {
      if (typeof address !== 'string' || !address || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RpcError('invalid signature request', { kind: 'shape' });
      return call('getSignaturesForAddress', [address, { commitment: 'finalized', limit, ...(before ? { before } : {}), ...(until ? { until } : {}) }]);
    },
    transaction(signature) {
      if (typeof signature !== 'string' || !signature) throw new RpcError('invalid signature', { kind: 'shape' });
      return call('getTransaction', [signature, { commitment: 'finalized', encoding: 'json', maxSupportedTransactionVersion: 1 }]);
    },
    account(address) {
      return call('getAccountInfo', [address, { commitment: 'finalized', encoding: 'base64' }]);
    },
  });
}

function backoff(attempt) {
  return Math.min(500 * 2 ** attempt, 8000);
}
