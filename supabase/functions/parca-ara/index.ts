// ─────────────────────────────────────────────────────────────────────────────
// parca-ara — parça arama köprüsü: Mouser + DigiKey (ücretsiz) + Octopart (isteğe bağlı).
//
// Tarayıcı distribütör API'lerine doğrudan gidemez: anahtarlar sayfaya konamaz.
// Bu Supabase Edge Function anahtarları sunucuda tutar; yalnızca sisteme giriş
// yapmış kullanıcılar çağırabilir (Verify JWT açık kalmalı).
//
// Kaynaklar ve kotalar:
//   · Mouser Search API   — ücretsiz, günde 1.000 / dakikada 30 çağrı.  Sır: MOUSER_API_KEY
//   · DigiKey Product v4  — ücretsiz, günlük kota uygulamada yazar.     Sır: DIGIKEY_CLIENT_ID, DIGIKEY_CLIENT_SECRET
//   · Octopart (Nexar)    — ücretsiz deneme 100 parça (toplam). Her dönen parça kotadan düşer,
//                           bu yüzden yalnız istenince ve az sayıda sorulur. Sır: NEXAR_CLIENT_ID, NEXAR_CLIENT_SECRET
// Anahtarı olmayan kaynak atlanır; biri hata verirse diğerleri yine döner.
//
// Kurulum: Supabase → Edge Functions → Secrets'a anahtarları ekle →
//          parca-ara fonksiyonunun index.ts'sine bu dosyayı yapıştır → Deploy.
//
// İstek:  POST { q, octopart?: { start?: 0, limit?: 3 } }
// Yanıt:  { kaynaklar: { mouser|digikey|octopart: { durum, mesaj?, sayi? } }, octopartToplam,
//           parcalar: [{ mpn, uretici, aciklama, kategori, stok, medyanFiyat, datasheet, url,
//                        yasam, kilif, ozellikler[], saticilar[], kaynak[] }] }
// ─────────────────────────────────────────────────────────────────────────────
// deno-lint-ignore-file no-explicit-any

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, prefer",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const env = (k: string) => Deno.env.get(k) || "";
const normal = (s: unknown) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const tamsayi = (v: unknown) => { const n = parseInt(String(v ?? "").replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : null; };
const http = (u: unknown) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);

// "$1,234.56", "0,089 €" → sayı (son ayraç ondalıktır; tek virgül, nokta kullanılmayan para birimlerinde ondalık)
const NOKTALI = new Set(["USD", "GBP", "CAD", "AUD", "CNY", "JPY", "CHF", "INR", "SGD", "HKD"]);
function fiyatOku(metin: unknown, para: string): number | null {
  if (typeof metin === "number") return metin;
  const m = String(metin || "").match(/\d[\d.,\s']*/);
  if (!m) return null;
  const d = m[0].replace(/[\s']/g, "");
  const v = d.lastIndexOf(","), n = d.lastIndexOf(".");
  let ond = "";
  if (v >= 0 && n >= 0) ond = v > n ? "," : ".";
  else if (n >= 0 && d.split(".").length === 2) ond = ".";
  else if (v >= 0 && d.split(",").length === 2 && !NOKTALI.has(para)) ond = ",";
  const sade = [...d].filter(c => /\d/.test(c) || c === ond).map(c => (c === ond ? "." : c)).join("");
  const s = parseFloat(sade);
  return Number.isFinite(s) ? s : null;
}

// Fiyat basamaklarından 1 / 100 / 1000 adet birim fiyatı
function basamak(kirilim: { adet: number; fiyat: number }[], para: string) {
  const sirali = [...kirilim].sort((a, b) => a.adet - b.adet);
  const f = (adet: number) => { const k = sirali.filter(x => x.adet <= adet).pop(); return k ? { fiyat: k.fiyat, para } : null; };
  return { f1: f(1), f100: f(100), f1000: f(1000) };
}

function yasamOku(s: unknown): string | null {
  const t = String(s || "").toLowerCase();
  if (!t) return null;
  if (t.includes("obsolete")) return "Obsolete";
  if (t.includes("end of life") || t.includes("eol") || t.includes("last time")) return "EOL";
  if (t.includes("not recommended") || t.includes("nrnd")) return "NRND";
  if (t.includes("active") || t.includes("production") || t.includes("new")) return "Production";
  return String(s);
}

// ── MOUSER ──────────────────────────────────────────────────────────────────
async function mouser(q: string) {
  const key = env("MOUSER_API_KEY");
  if (!key) return { durum: "anahtar_yok", parcalar: [] };
  const res = await fetch(`https://api.mouser.com/api/v1/search/partnumber?apiKey=${encodeURIComponent(key)}`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ SearchByPartRequest: { mouserPartNumber: q, partSearchOptions: "None" } }),
  });
  const d = await res.json().catch(() => ({}));
  const hatalar = (d.Errors || []).map((e: any) => e.Message || e.Code).filter(Boolean);
  if (!res.ok || hatalar.length) {
    const mesaj = (hatalar.join(" · ") || `HTTP ${res.status}`).replaceAll(key, "…");
    return { durum: /many|maximum/i.test(mesaj) || res.status === 429 ? "kota" : "hata", mesaj, parcalar: [] };
  }
  const parcalar = (d.SearchResults?.Parts || []).slice(0, 10).map((p: any) => {
    const kirilim = (p.PriceBreaks || []).map((b: any) => ({
      adet: tamsayi(b.Quantity) || 0, fiyat: fiyatOku(b.Price, String(b.Currency || "").toUpperCase()) ?? NaN,
    })).filter((b: any) => b.adet > 0 && Number.isFinite(b.fiyat));
    const para = String(p.PriceBreaks?.[0]?.Currency || "USD").toUpperCase();
    const stok = tamsayi(p.AvailabilityInStock) ?? (/stock/i.test(p.Availability || "") ? tamsayi(String(p.Availability).split(" ")[0]) : 0) ?? 0;
    const attr = (ad: string) => (p.ProductAttributes || []).find((a: any) => a.AttributeName === ad)?.AttributeValue || null;
    return {
      mpn: p.ManufacturerPartNumber, uretici: p.Manufacturer || null, aciklama: p.Description || null,
      kategori: p.Category || null, stok, datasheet: http(p.DataSheetUrl), url: http(p.ProductDetailUrl),
      yasam: yasamOku(p.LifecycleStatus) || (stok > 0 ? null : null), kilif: attr("Package / Case") || null,
      ozellikler: (p.ProductAttributes || []).slice(0, 10).map((a: any) => ({ ad: a.AttributeName, deger: a.AttributeValue })),
      saticilar: [{ ad: "Mouser", yetkili: true, stok, moq: tamsayi(p.Min), url: http(p.ProductDetailUrl), ...basamak(kirilim, para) }],
      kaynak: ["mouser"],
    };
  });
  return { durum: "tamam", parcalar };
}

// ── DIGIKEY ─────────────────────────────────────────────────────────────────
let dkJeton: { deger: string; bitis: number } | null = null;
async function digikey(q: string) {
  const id = env("DIGIKEY_CLIENT_ID"), sir = env("DIGIKEY_CLIENT_SECRET");
  if (!id || !sir) return { durum: "anahtar_yok", parcalar: [] };
  if (!dkJeton || dkJeton.bitis < Date.now() + 30_000) {
    const t = await fetch("https://api.digikey.com/v1/oauth2/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: sir, grant_type: "client_credentials" }),
    });
    const tj = await t.json().catch(() => ({}));
    if (!t.ok || !tj.access_token) return { durum: "hata", mesaj: `DigiKey girişi başarısız (${t.status})`, parcalar: [] };
    dkJeton = { deger: tj.access_token, bitis: Date.now() + (tj.expires_in || 600) * 1000 };
  }
  const res = await fetch("https://api.digikey.com/products/v4/search/keyword", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${dkJeton.deger}`,
      "X-DIGIKEY-Client-Id": id, "X-DIGIKEY-Locale-Site": "US", "X-DIGIKEY-Locale-Language": "en",
      "X-DIGIKEY-Locale-Currency": "USD", "X-DIGIKEY-Customer-Id": "0",
    },
    body: JSON.stringify({ Keywords: q, Limit: 10, Offset: 0 }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) dkJeton = null;
    return { durum: res.status === 429 ? "kota" : "hata", mesaj: d.detail || d.title || d.ErrorMessage || `HTTP ${res.status}`, parcalar: [] };
  }
  const liste = [...(d.ExactMatches || []), ...(d.Products || [])];
  const gorulen = new Set<string>();
  const parcalar = liste.filter((p: any) => { const k = normal(p.ManufacturerProductNumber) + normal(p.Manufacturer?.Name);
    if (gorulen.has(k)) return false; gorulen.add(k); return true; }).slice(0, 10).map((p: any) => {
    const vars = (p.ProductVariations || []).filter((v: any) => (v.StandardPricing || []).length);
    const v = (vars.filter((x: any) => !x.MarketPlace).length ? vars.filter((x: any) => !x.MarketPlace) : vars)
      .sort((a: any, b: any) => (tamsayi(a.MinimumOrderQuantity) || 1) - (tamsayi(b.MinimumOrderQuantity) || 1))[0] || {};
    const kirilim = (v.StandardPricing || []).map((s: any) => ({ adet: tamsayi(s.BreakQuantity) || 0, fiyat: Number(s.UnitPrice) }))
      .filter((s: any) => s.adet > 0 && Number.isFinite(s.fiyat));
    const stok = tamsayi(p.QuantityAvailable) ?? 0;
    const params = (p.Parameters || []).map((x: any) => ({ ad: x.ParameterText, deger: x.ValueText })).filter((x: any) => x.ad && x.deger);
    return {
      mpn: p.ManufacturerProductNumber, uretici: p.Manufacturer?.Name || null,
      aciklama: p.Description?.ProductDescription || null, kategori: p.Category?.Name || null, stok,
      datasheet: http(p.DatasheetUrl), url: http(p.ProductUrl),
      yasam: yasamOku(p.ProductStatus?.Status) || (p.EndOfLife ? "EOL" : p.Discontinued ? "Obsolete" : null),
      kilif: params.find((x: any) => /package \/ case/i.test(x.ad))?.deger || null,
      ozellikler: params.slice(0, 12),
      saticilar: [{ ad: "DigiKey", yetkili: true, stok, moq: tamsayi(v.MinimumOrderQuantity), url: http(p.ProductUrl), ...basamak(kirilim, "USD") }],
      kaynak: ["digikey"],
    };
  });
  return { durum: "tamam", parcalar };
}

// ── OCTOPART (NEXAR) — kota harcar, yalnız istenince ───────────────────────
let nxJeton: { deger: string; bitis: number } | null = null;
const NEXAR_SORGU = `
query ParcaAra($q: String!, $start: Int!, $limit: Int!) {
  supSearchMpn(q: $q, start: $start, limit: $limit, currency: "USD") {
    hits
    results { part {
      mpn shortDescription octopartUrl totalAvail
      manufacturer { name } category { name } bestDatasheet { url }
      medianPrice1000 { price currency }
      specs { attribute { name shortname } displayValue }
      sellers(authorizedOnly: false) {
        company { name } isAuthorized
        offers { inventoryLevel moq clickUrl prices { quantity price currency } }
      }
    } }
  }
}`;
async function octopart(q: string, start: number, limit: number) {
  const id = env("NEXAR_CLIENT_ID"), sir = env("NEXAR_CLIENT_SECRET");
  if (!id || !sir) return { durum: "anahtar_yok", parcalar: [], toplam: 0 };
  if (!nxJeton || nxJeton.bitis < Date.now() + 60_000) {
    const t = await fetch("https://identity.nexar.com/connect/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: sir, scope: "supply.domain" }),
    });
    const tj = await t.json().catch(() => ({}));
    if (!t.ok || !tj.access_token) return { durum: "hata", mesaj: `Nexar girişi başarısız (${t.status})`, parcalar: [], toplam: 0 };
    nxJeton = { deger: tj.access_token, bitis: Date.now() + (tj.expires_in || 3600) * 1000 };
  }
  const res = await fetch("https://api.nexar.com/graphql", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${nxJeton.deger}` },
    body: JSON.stringify({ query: NEXAR_SORGU, variables: { q, start, limit } }),
  });
  const d = await res.json().catch(() => ({}));
  if (d.errors?.length) {
    const mesaj = d.errors.map((e: any) => e.message).join(" · ");
    return { durum: /limit|quota|exceed/i.test(mesaj) ? "kota" : "hata", mesaj, parcalar: [], toplam: 0 };
  }
  const s = d.data?.supSearchMpn;
  const parcalar = (s?.results || []).map((r: any) => {
    const p = r.part, specs = p.specs || [];
    const spec = (k: string[]) => specs.find((x: any) => k.includes(x.attribute?.shortname))?.displayValue || null;
    const saticilar = (p.sellers || []).map((sl: any) => {
      const o = (sl.offers || []).filter((x: any) => (x.prices || []).length).sort((a: any, b: any) => (b.inventoryLevel || 0) - (a.inventoryLevel || 0))[0];
      if (!o) return null;
      const para = o.prices[0]?.currency || "USD";
      return { ad: sl.company?.name, yetkili: !!sl.isAuthorized, stok: o.inventoryLevel ?? 0, moq: o.moq ?? null, url: http(o.clickUrl),
        ...basamak(o.prices.map((x: any) => ({ adet: x.quantity, fiyat: x.price })), para) };
    }).filter(Boolean).sort((a: any, b: any) => (b.yetkili - a.yetkili) || (b.stok - a.stok)).slice(0, 8);
    return {
      mpn: p.mpn, uretici: p.manufacturer?.name || null, aciklama: p.shortDescription || null, kategori: p.category?.name || null,
      stok: p.totalAvail ?? null, medyanFiyat: p.medianPrice1000 ? { fiyat: p.medianPrice1000.price, para: p.medianPrice1000.currency } : null,
      datasheet: http(p.bestDatasheet?.url), url: http(p.octopartUrl), yasam: yasamOku(spec(["lifecyclestatus"])),
      kilif: spec(["case_package", "package"]), ozellikler: specs.slice(0, 14).map((x: any) => ({ ad: x.attribute?.name, deger: x.displayValue })),
      saticilar, kaynak: ["octopart"],
    };
  });
  return { durum: "tamam", parcalar, toplam: s?.hits ?? 0 };
}

// ── Birleştirme: aynı MPN + üretici tek kartta, satıcılar birleşir ──────────
function birlestir(gruplar: any[][], aranan: string) {
  const m = new Map<string, any>();
  for (const p of gruplar.flat()) {
    if (!p?.mpn) continue;
    const k = normal(p.mpn) + "|" + normal(String(p.uretici || "").split(/\s+/)[0]);
    const e = m.get(k);
    if (!e) { m.set(k, { ...p, saticilar: [...p.saticilar], kaynak: [...p.kaynak] }); continue; }
    for (const s of p.saticilar) if (!e.saticilar.some((x: any) => normal(x.ad) === normal(s.ad))) e.saticilar.push(s);
    for (const a of ["aciklama", "kategori", "datasheet", "url", "yasam", "kilif", "medyanFiyat"]) e[a] = e[a] || p[a];
    if ((p.ozellikler || []).length > (e.ozellikler || []).length) e.ozellikler = p.ozellikler;
    e.kaynak = [...new Set([...e.kaynak, ...p.kaynak])];
  }
  const a = normal(aranan);
  return [...m.values()].map(p => {
    const toplam = p.saticilar.reduce((t: number, s: any) => t + (s.stok || 0), 0);
    return { ...p, stok: Math.max(p.stok || 0, toplam) };
  }).sort((x, y) => (Number(normal(y.mpn) === a) - Number(normal(x.mpn) === a))
    || (Number(normal(y.mpn).startsWith(a)) - Number(normal(x.mpn).startsWith(a))) || ((y.stok || 0) - (x.stok || 0))).slice(0, 15);
}

const guvenli = async (f: () => Promise<any>) => { try { return await f(); } catch (e) { return { durum: "hata", mesaj: (e as Error).message, parcalar: [] }; } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const yanit = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const { q, octopart: oct } = await req.json();
    const aranan = String(q || "").trim();
    if (aranan.length < 2) return yanit({ error: "En az 2 karakter yazın." }, 400);
    // Ücretsiz kaynaklar her aramada; Octopart yalnız istenince (veya hiç ücretsiz anahtar yoksa, 3 sonuç)
    const ucretsizVar = !!env("MOUSER_API_KEY") || !!(env("DIGIKEY_CLIENT_ID") && env("DIGIKEY_CLIENT_SECRET"));
    const octIste = oct || (!ucretsizVar ? { start: 0, limit: 3 } : null);
    const [mo, dk, op] = await Promise.all([
      guvenli(() => mouser(aranan)), guvenli(() => digikey(aranan)),
      octIste ? guvenli(() => octopart(aranan, Math.max(0, Number(octIste.start) || 0), Math.min(Math.max(1, Number(octIste.limit) || 3), 10)))
        : Promise.resolve({ durum: "sorulmadi", parcalar: [], toplam: 0 }),
    ]);
    const ozet = (r: any) => ({ durum: r.durum, mesaj: r.mesaj || null, sayi: r.parcalar?.length || 0 });
    return yanit({
      kaynaklar: { mouser: ozet(mo), digikey: ozet(dk), octopart: ozet(op) },
      octopartToplam: op.toplam || 0, octopartStart: octIste ? Number(octIste.start) || 0 : 0,
      parcalar: birlestir([mo.parcalar, dk.parcalar, op.parcalar], aranan),
    });
  } catch (e) {
    return yanit({ error: (e as Error).message }, 500);
  }
});
