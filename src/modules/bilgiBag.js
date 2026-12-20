// ─────────────────────────────────────────────────────────────────────────────
// Teknik bilgi ↔ müşteri bağlantıları (tablo: bilgi_baglantilari, db/08).
//
// Hedef anahtarı tek dizgi: "l:<lead id>" potansiyel/müşteri takibi kaydı,
// "c:<company id>" Cari'de olup takip kaydı olmayan müşteri.
// Kazanılan potansiyelin company_id'si dolu olduğundan, bir firmaya bağlı
// bilgiler = lead_id eşleşenler + company_id eşleşenler.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api } from "../services/api";
import { T } from "../ui/theme";
import { SecimAra } from "../ui/kit";

export const TABLO_YOK = /does not exist|schema cache|şeması güncel değil|PGRST2/i;

export const hedefAnahtar = (leadId, companyId) => (leadId ? `l:${leadId}` : companyId ? `c:${companyId}` : "");

// Firma seçenekleri: tüm takip kayıtları + takip kaydı olmayan Cari müşterileri
export function firmaSecenekleri(leads, companies) {
  const bagliCari = new Set(leads.filter(l => l.company_id).map(l => l.company_id));
  return [
    ...leads.map(l => ({ deger: `l:${l.id}`, etiket: l.ad + (l.company_id ? " · müşteri" : l.sonuc === "olumsuz" ? " · kayıp" : "") })),
    ...companies.filter(c => !bagliCari.has(c.id)).map(c => ({ deger: `c:${c.id}`, etiket: `${c.unvan} · müşteri` })),
  ].sort((a, b) => a.etiket.localeCompare(b.etiket, "tr"));
}

// Bir firmanın bağlantı satırları
export function firmaBaglantilari(baglar, leadId, companyId) {
  return baglar.filter(b => (leadId && b.lead_id === leadId) || (companyId && b.company_id === companyId));
}

export async function baglantiEkle(makaleId, hedef, notu) {
  const [tur, id] = hedef.split(":");
  return api.insert("bilgi_baglantilari", {
    makale_id: makaleId, notu: notu || null,
    lead_id: tur === "l" ? Number(id) : null, company_id: tur === "c" ? Number(id) : null,
  });
}

// ── Teknik bilgi sayfasında: "Bu bilgi hangi müşterilerle ilgili?" ─────────
export function BagliFirmalar({ makaleId, duzenleyebilir, git, goster }) {
  const [baglar, setBaglar] = useState([]);
  const [leads, setLeads] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [hazir, setHazir] = useState(true);   // false: tablo kurulmamış

  const yukle = useCallback(async () => {
    try {
      const [b, l, c] = await Promise.all([
        api.list("bilgi_baglantilari", { eq: { makale_id: makaleId }, order: "created_at.asc" }),
        api.list("leads", { select: "id,ad,company_id,sonuc", order: "ad.asc", limit: 3000 }).catch(() => []),
        api.list("companies", { select: "id,unvan", in: { tip: ["musteri", "her_ikisi"] }, eq: { aktif: true }, limit: 3000 }).catch(() => []),
      ]);
      setBaglar(b); setLeads(l); setCompanies(c); setHazir(true);
    } catch (e) { if (TABLO_YOK.test(e.message)) setHazir(false); else goster?.(e.message, "hata"); }
  }, [makaleId, goster]);
  useEffect(() => { yukle(); }, [yukle]);

  const ad = useMemo(() => {
    const m = {};
    leads.forEach(l => { m[`l:${l.id}`] = l.ad; });
    companies.forEach(c => { m[`c:${c.id}`] = c.unvan; });
    return m;
  }, [leads, companies]);
  const mevcut = new Set(baglar.map(b => hedefAnahtar(b.lead_id, b.company_id)));
  const secenekler = firmaSecenekleri(leads, companies).filter(o => !mevcut.has(o.deger));

  async function ekle(hedef) {
    if (!hedef) return;
    try { await baglantiEkle(makaleId, hedef); await yukle(); }
    catch (e) { goster?.("Bağlanamadı: " + e.message, "hata"); }
  }
  async function kaldir(b) {
    try { await api.remove("bilgi_baglantilari", b.id); setBaglar(x => x.filter(y => y.id !== b.id)); }
    catch (e) { goster?.(e.message, "hata"); }
  }

  if (!hazir) return (
    <div style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif, padding: "10px 0" }}>
      Müşteri bağlantısı için veritabanı güncellemesi gerekiyor (db/08_bilgi_baglanti.sql).
    </div>
  );

  return (
    <div style={{ background: T.renk.bakirAcik, borderRadius: T.r.md, padding: "11px 14px", margin: "0 0 18px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: T.yazi.sm, color: T.renk.bakir, fontFamily: T.font.mono, textTransform: "uppercase", letterSpacing: ".04em" }}>
          İlgili müşteriler</b>
        {!baglar.length && <span style={{ fontSize: T.yazi.sm, color: T.renk.metinSoluk }}>
          Henüz yok. Bağlarsan satış görüşmesinde bu bilgi o firmanın ekranında çıkar.</span>}
        {baglar.map(b => {
          const k = hedefAnahtar(b.lead_id, b.company_id);
          return (
            <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#fff",
              border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.tam, padding: "3px 6px 3px 11px", fontSize: 12.5 }}>
              <span style={{ cursor: b.lead_id ? "pointer" : "default", fontWeight: 550 }}
                onClick={() => b.lead_id && git?.("musteriler", { gorusmeLeadId: b.lead_id })}>{ad[k] || "…"}</span>
              {duzenleyebilir && <button onClick={() => kaldir(b)} title="Bağlantıyı kaldır"
                style={{ border: "none", background: "none", cursor: "pointer", color: T.renk.metinPasif, padding: "0 3px" }}>×</button>}
            </span>
          );
        })}
      </div>
      {duzenleyebilir && (
        <div style={{ marginTop: 9, maxWidth: 360 }}>
          <SecimAra deger="" secenekler={secenekler} yer="Firma ara ve bağla…" bos="+ Müşteri bağla" onSec={ekle} />
        </div>
      )}
    </div>
  );
}
