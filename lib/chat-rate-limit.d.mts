export function consumeChatRateLimit(key: string, now?: number, limit?: number, windowMs?: number): { allowed: boolean; remaining: number; retryAfterSeconds: number };
