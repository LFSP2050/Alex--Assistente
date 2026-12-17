import type { NextRequest } from "next/server";
export type BoundedJsonResult = { ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string };
export function readBoundedJson(request: NextRequest, maxBytes: number): Promise<BoundedJsonResult>;
