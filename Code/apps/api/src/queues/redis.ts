import { Redis } from "ioredis";

export function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
  });
}

export async function checkRedisConnectivity(redis: Redis): Promise<{ ok: boolean; latencyMs: number }> {
  const start = performance.now();
  const pong = await redis.ping();
  if (pong !== "PONG") {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
  return {
    ok: true,
    latencyMs: Math.round((performance.now() - start) * 100) / 100,
  };
}
