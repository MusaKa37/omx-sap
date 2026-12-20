// ─────────────────────────────────────────────────────────────────────────────
// parca-ara — Octopart (Altium Nexar) parça arama köprüsü.
//
// Tarayıcı Nexar'a doğrudan gidemez: istemci sırrı (client secret) sayfaya
// konamaz. Bu Supabase Edge Function sırrı sunucuda tutar, yalnızca sisteme
// giriş yapmış kullanıcılar çağırabilir (Supabase JWT doğrulaması açık).
//
// Kurulum (Supabase panosu):
//   1) portal.nexar.com → uygulama oluştur → Client ID ve Client Secret'ı al
//      (Supply kapsamı; ücretsiz deneme kotası sınırlı).
//   2) Edge Functions → Secrets: NEXAR_CLIENT_ID, NEXAR_CLIENT_SECRET ekle.
//   3) Edge Functions → Deploy a new function → adı: parca-ara → bu dosyayı yapıştır → Deploy.
//
// İstek:  POST { q: "STM32F103C8T6", limit?: 8 }
// Yanıt:  { hits, parcalar: [{ mpn, uretici, aciklama, kategori, stok, medyanFiyat,
//           datasheet, octopartUrl, yasam, ozellikler[], saticilar[] }] }
// ─────────────────────────────────────────────────────────────────────────────

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, prefer",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

let jeton: { deger: string; bitis: number } | null = null;

async function nexarJetonu(): Promise<string> {
  if (jeton && jeton.bitis > Date.now() + 60_000) return jeton.deger;
  const id = Deno.env.get("NEXAR_CLIENT_ID");
  const sir = Deno.env.get("NEXAR_CLIENT_SECRET");
  if (!id || !sir) throw Object.assign(new Error("NEXAR_CLIENT_ID / NEXAR_CLIENT_SECRET tanımlı değil."), { kod: "anahtar_yok" });
  const res = await fetch("https://identity.nexar.com/connect/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: sir, scope: "supply.domain" }),
  });
  if (!res.ok) throw new Error(`Nexar girişi başarısız (${res.status}). Anahtarları kontrol edin.`);
  const d = await res.json();
  jeton = { deger: d.access_token, bitis: Date.now() + (d.expires_in || 3600) * 1000 };
  return jeton.deger;
}

const SORGU = `
query ParcaAra($q: String!, $limit: Int!) {
  supSearchMpn(q: $q, limit: $limit, currency: "USD") {
    hits
    results {
      part {
        mpn
        shortDescription
        octopartUrl
        totalAvail
        manufacturer { name }
        category { name }
        bestDatasheet { url }
        medianPrice1000 { price currency }
        specs { attribute { name shortname } displayValue }
        sellers(authorizedOnly: false) {
          company { name }
          isAuthorized
          offers { inventoryLevel moq clickUrl packaging prices { quantity price currency } }
        }
      }
    }
  }
}`;

// deno-lint-ignore no-explicit-any
function sadelestir(p: any) {
  const specs = p.specs || [];
  const yasam = specs.find((s: any) => s.attribute?.shortname === "lifecyclestatus")?.displayValue || null;
  const kilif = specs.find((s: any) => ["case_package", "package"].includes(s.attribute?.shortname))?.displayValue || null;
  const saticilar = (p.sellers || []).map((s: any) => {
    const teklifler = (s.offers || []).filter((o: any) => (o.prices || []).length);
    const en = teklifler.sort((a: any, b: any) => (b.inventoryLevel || 0) - (a.inventoryLevel || 0))[0];
    if (!en) return null;
    const fiyat = (adet: number) => {
      const k = [...en.prices].sort((a: any, b: any) => a.quantity - b.quantity).filter((x: any) => x.quantity <= adet).pop();
      return k ? { fiyat: k.price, para: k.currency } : null;
    };
    return { ad: s.company?.name, yetkili: !!s.isAuthorized, stok: en.inventoryLevel ?? 0, moq: en.moq ?? null,
      paket: en.packaging || null, url: en.clickUrl || null, f1: fiyat(1), f100: fiyat(100), f1000: fiyat(1000) };
  }).filter(Boolean).sort((a: any, b: any) => (b.yetkili - a.yetkili) || (b.stok - a.stok)).slice(0, 8);
  return {
    mpn: p.mpn, uretici: p.manufacturer?.name || null, aciklama: p.shortDescription || null,
    kategori: p.category?.name || null, stok: p.totalAvail ?? null,
    medyanFiyat: p.medianPrice1000 ? { fiyat: p.medianPrice1000.price, para: p.medianPrice1000.currency } : null,
    datasheet: p.bestDatasheet?.url || null, octopartUrl: p.octopartUrl || null, yasam, kilif,
    ozellikler: specs.slice(0, 14).map((s: any) => ({ ad: s.attribute?.name, deger: s.displayValue })),
    saticilar,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const yanit = (govde: unknown, durum = 200) =>
    new Response(JSON.stringify(govde), { status: durum, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const { q, limit } = await req.json();
    const aranan = String(q || "").trim();
    if (aranan.length < 2) return yanit({ error: "En az 2 karakter yazın." }, 400);
    const res = await fetch("https://api.nexar.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await nexarJetonu()}` },
      body: JSON.stringify({ query: SORGU, variables: { q: aranan, limit: Math.min(Number(limit) || 8, 20) } }),
    });
    const d = await res.json();
    if (d.errors?.length) return yanit({ error: d.errors.map((e: any) => e.message).join(" · ") }, 502);
    const s = d.data?.supSearchMpn;
    return yanit({ hits: s?.hits ?? 0, parcalar: (s?.results || []).map((r: any) => sadelestir(r.part)) });
  } catch (e) {
    return yanit({ error: (e as Error).message, kod: (e as any).kod || null }, (e as any).kod === "anahtar_yok" ? 503 : 500);
  }
});
