import { createHash, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { noStore } from "@/lib/csbot-catalog"
import { createCsbotProforma, proformaInput } from "@/lib/csbot-proforma"
import { createCsbotQuotation, ShopError } from "@/lib/mutations"

const digest = (value: string) => createHash("sha256").update(value).digest()
const input = z.union([z.strictObject({
  requestId: z.uuid(), productId: z.uuid(), quantity: z.number().int().min(1).max(500),
}), proformaInput])

export async function POST(request: Request) {
  const token = process.env.CSBOT_QUOTATION_TOKEN?.trim()
  const staffId = z.uuid().safeParse(process.env.CSBOT_QUOTATION_STAFF_ID)
  if (!token || token.length < 32 || token === process.env.CSBOT_CATALOG_TOKEN?.trim() || !staffId.success) {
    return Response.json({ error: "Quotation integration is disabled." }, { status: 503, headers: noStore })
  }
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest("Bearer " + token))) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStore })
  }
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "Invalid quotation." }, { status: 400, headers: noStore })
  try {
    const data = "mode" in parsed.data ? await createCsbotProforma(parsed.data, staffId.data)
      : await createCsbotQuotation(parsed.data, staffId.data)
    return Response.json(data, { headers: noStore })
  } catch (error) {
    if (error instanceof ShopError) {
      return Response.json({ error: error.message }, { status: error.status, headers: noStore })
    }
    console.error("CSbot quotation failed", error)
    return Response.json({ error: "Quotation unavailable." }, { status: 500, headers: noStore })
  }
}
