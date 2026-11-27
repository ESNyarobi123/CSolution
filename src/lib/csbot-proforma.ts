import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
import { z } from "zod"
import { can, type User } from "./access"
import { first, pool, rows } from "./db"
import type { Business, Product } from "./model"
import { ShopError } from "./mutations"

const amount = z.number().min(0).max(9_999_999_999)
export const proformaInput = z.strictObject({
  mode: z.literal("proforma"),
  requestId: z.uuid(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  items: z.array(z.strictObject({
    productId: z.uuid(),
    quantity: z.number().int().min(1).max(500),
    unitPrice: amount.int(),
    role: z.enum(["device", "cable", "installation"]),
  })).min(1).max(3).refine(items => new Set(items.map(item => item.productId)).size === items.length),
  plan: z.strictObject({
    name: z.string().trim().min(1).max(120),
    cycle: z.string().max(30),
    amount,
    setup: amount,
  }).optional(),
})

export async function createCsbotProforma(input: z.infer<typeof proformaInput>, staffId: string) {
  const user = await first<User>(pool, "SELECT id,name,email,role FROM staff WHERE id=$1 AND active", [staffId])
  if (!user || !can(user.role, "sales")) throw new ShopError("Quotation staff is unavailable.", 503)
  const business = await first<Business>(pool, "SELECT name,address,email,phone,currency FROM business WHERE id=1")
  if (!business || business.currency !== input.currency) throw new ShopError("Shop currency has changed.", 409)
  const products = await rows<Product>(pool, "SELECT id,name,type,unit,price,on_hand FROM products WHERE id=ANY($1::uuid[]) AND active",
    [input.items.map(item => item.productId)])
  const lines = input.items.map(item => {
    const product = products.find(product => product.id === item.productId)
    const service = item.role === "installation"
    if (!product || Number(product.price) !== item.unitPrice ||
      (service ? product.type !== "Service" || item.quantity !== 1
        : product.type !== "Stocked" || product.on_hand < item.quantity) ||
      (item.role === "cable" && !/^(?:m|meter|metre|mita)$/i.test(product.unit))) {
      throw new ShopError("A price or stock level has changed. Refresh the order.", 409)
    }
    const name = service ? "Ufungaji / Installation" : product.name
    return { name, quantity: item.role === "cable" ? item.quantity + " m" : String(item.quantity),
      price: Number(product.price), total: Number(product.price) * item.quantity }
  })

  const number = "PF-" + input.requestId.replaceAll("-", "").slice(-20).toUpperCase()
  const pdf = await PDFDocument.create()
  pdf.setTitle("Connect Solution | Proforma " + number)
  pdf.setAuthor(business.name)
  const page = pdf.addPage([595, 842])
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const logo = await pdf.embedJpg(await readFile(join(process.cwd(), "public", "csolution-logo.jpeg")))
  const navy = rgb(0.08, 0.16, 0.28)
  const blue = rgb(0.09, 0.28, 0.64)
  const muted = rgb(0.32, 0.39, 0.49)
  const tint = rgb(0.94, 0.96, 0.99)
  const safeText = (value: string) => Array.from(value.replace(/\s+/g, " ").trim(), letter => {
    try { regular.encodeText(letter); return letter } catch { return "?" }
  }).join("")
  const draw = (value: string, x: number, y: number, size = 10, strong = false, color = navy) => {
    page.drawText(safeText(value), { x, y, size, font: strong ? bold : regular, color })
  }
  const fit = (value: string, width: number, size: number, strong = false) => {
    const font = strong ? bold : regular
    const clean = safeText(value)
    if (font.widthOfTextAtSize(clean, size) <= width) return clean
    let line = clean
    while (font.widthOfTextAtSize(line + "…", size) > width) line = line.slice(0, -1)
    return line + "…"
  }
  const right = (value: string, x: number, y: number, size = 10, strong = false) => {
    draw(value, x - (strong ? bold : regular).widthOfTextAtSize(safeText(value), size), y, size, strong)
  }
  const money = (value: number) => new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 }).format(value)
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Dar_es_Salaam" })
    .format(new Date())
  const image = logo.scaleToFit(67, 67)
  page.drawRectangle({ x: 0, y: 832, width: 595, height: 10, color: blue })
  page.drawImage(logo, { x: 40, y: 747, ...image })
  draw(fit(business.name, 220, 18, true), 117, 785, 18, true)
  draw(fit(business.address, 220, 10), 117, 767, 10, false, muted)
  draw(fit([business.phone, business.email].filter(Boolean).join(" | "), 240, 9), 117, 751, 9, false, muted)
  right("PROFORMA INVOICE", 555, 786, 15, true)
  right(number, 555, 768, 9)
  right(date, 555, 751, 9)
  draw("Oda yako / Order summary", 40, 700, 14, true)
  draw("Bidhaa, huduma na ada ya mfumo pale inapohusika.", 40, 681, 10, false, muted)

  const cycle = /month/i.test(input.plan?.cycle ?? "") ? "mwezi / month" :
    /year|annual/i.test(input.plan?.cycle ?? "") ? "mwaka / year" : input.plan?.cycle
  if (input.plan) {
    lines.push({ name: input.plan.name + (cycle ? " (" + cycle + ")" : ""), quantity: "1",
      price: input.plan.amount, total: input.plan.amount })
    if (input.plan.setup) lines.push({ name: "Ada ya kuanza / Setup fee", quantity: "1",
      price: input.plan.setup, total: input.plan.setup })
  }

  page.drawRectangle({ x: 40, y: 623, width: 515, height: 33, color: tint })
  draw("Kipengele / Item", 52, 636, 10, true)
  right("Idadi / Qty", 354, 636, 10, true)
  right("Bei / Price", 448, 636, 10, true)
  right("Jumla / Total", 543, 636, 10, true)
  let y = 602
  for (const line of lines) {
    draw(fit(line.name, 245, 10), 52, y)
    right(line.quantity, 354, y)
    right(money(line.price), 448, y)
    right(money(line.total), 543, y, 10, true)
    page.drawLine({ start: { x: 40, y: y - 12 }, end: { x: 555, y: y - 12 }, color: tint, thickness: 1 })
    y -= 32
  }
  const total = lines.reduce((sum, line) => sum + line.total, 0)
  page.drawRectangle({ x: 40, y: y - 24, width: 515, height: 44, color: tint })
  draw("Jumla ya kuanza / Initial total", 52, y - 7, 12, true)
  right(input.currency + " " + money(total), 543, y - 7, 15, true)
  draw("Proforma ya kukagua oda. Malipo bado hayajarekodiwa.", 40, y - 57, 10, false, muted)
  if (cycle && input.plan) draw(fit("Ada ya mfumo hujirudia kila " + cycle + ".", 510, 10), 40, y - 75, 10, false, muted)
  draw("Kwa maswali kuhusu oda hii, jibu kwenye mazungumzo yako ya WhatsApp.", 40, 60, 9, false, muted)
  return { number, pdf: await pdf.saveAsBase64() }
}
