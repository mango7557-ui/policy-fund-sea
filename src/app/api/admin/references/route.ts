import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { referenceInventory, searchReference, implementationInventory } from "../../../../server/reference-corpus";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
export async function GET(request: NextRequest) {
  const key = process.env.ADMIN_ACCESS_TOKEN;
  const supplied = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] || "";
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (!key || !timingSafeEqual(hash(key), hash(supplied))) return json({ error: "관리자 인증이 필요합니다." }, 401);
  const id = request.nextUrl.searchParams.get("id");
  const q = request.nextUrl.searchParams.get("q") || "";
  const page = Number(request.nextUrl.searchParams.get("page") || "0");
  if (q.length > 200 || !Number.isSafeInteger(page) || page < 0 || page > 100000) return json({ error: "검색 조건을 확인해 주세요." }, 400);
  try {
    if(request.nextUrl.searchParams.get('view')==='implementation')return json(implementationInventory());
    const result = id ? searchReference(id, q, page) : referenceInventory();
    return result ? json(result) : json({ error: "자료를 찾을 수 없습니다." }, 404);
  } catch { return json({ error: "원본 색인을 읽지 못했습니다. 가져오기 기록을 확인해 주세요." }, 503); }
}
