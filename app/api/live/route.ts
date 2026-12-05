import { fetchLiveFeed } from '@/lib/live-feed';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;
export async function GET() {
  const body = await fetchLiveFeed();
  const ok = body.market.ok || body.swaps.ok || body.liquidity.ok;
  return Response.json(body, { status: ok ? 200 : 503, headers: {
    'Cache-Control': ok ? 'public, s-maxage=15, stale-while-revalidate=15' : 'no-store',
  } });
}
