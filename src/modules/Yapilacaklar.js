// ─────────────────────────────────────────────────────────────────────────────
// YAPILACAKLAR — tarihli, tekrarlanabilir görev listesi.
//
// Görünüm: Gecikmiş · Bugün · Bu hafta · Sonra · Tarihsiz (Todoist deseni).
// Görev müşteriye, potansiyele, cariye veya projeye bağlanabilir.
// Tekrarlayan görev tamamlanınca bir sonrakini VERİTABANI açar (trg_gorev_tekrarla).
// Hazır paketler: yasal/mali takvim, düzenli işler, kuruluş listesi.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, logAudit } from "../services/api";
import { T } from "../ui/theme";
import { Baslik, Btn, Rozet, Modal, Alan, Giris, Metin, Secim, Satir, Arama, Sekmeler,
         SecimAra, OnayModal, Bos, fmtTarih, eslesir } from "../ui/kit";
import { PAKETLER, gunEkle, bugunIso } from "./gorevSablon";

export const KATEGORI = [["genel", "Genel"], ["musteri", "Müşteri"], ["proje", "Proje"],
  ["yasal", "Yasal"], ["mali", "Mali"], ["teknik", "Teknik"]];
const KAT_AD = Object.fromEntries(KATEGORI);
const KAT_RENK = {
  genel: [T.renk.metinSoluk, "#f0eee8"], musteri: [T.renk.marka, T.renk.markaAcik],
  proje: [T.renk.mor, T.renk.morAcik], yasal: [T.renk.hata, T.renk.hataAcik],
  mali: [T.renk.basari, T.renk.basariAcik], teknik: [T.renk.bilgi, T.renk.bilgiAcik],
};
const TEKRAR = [["yok", "Tekrarlamaz"], ["haftalik", "Her hafta"], ["aylik", "Her ay"],
  ["uc_aylik", "3 ayda bir"], ["yillik", "Her yıl"]];
const TEKRAR_AD = Object.fromEntries(TEKRAR);
const ONCELIK = [["dusuk", "Düşük"], ["normal", "Normal"], ["yuksek", "Yüksek"]];

const BOS = { baslik: "", aciklama: "", son_tarih: "", oncelik: "normal", kategori: "genel",
  tekrar: "yok", hatirlat_gun: 0, lead_id: "", company_id: "", project_id: "", sorumlu_id: "" };

// Görevi zaman grubuna yerleştir
function grup(g, bugun, haftaSonu) {
  if (!g.son_tarih) return "tarihsiz";
  if (g.son_tarih < bugun) return "gecikmis";
  if (g.son_tarih === bugun) return "bugun";
  if (g.son_tarih <= haftaSonu) return "hafta";
  return "sonra";
}
const GRUPLAR = [
  ["gecikmis", "Gecikmiş", T.renk.hata], ["bugun", "Bugün", T.renk.marka],
  ["hafta", "Önümüzdeki 7 gün", T.renk.uyari], ["sonra", "Sonra", T.renk.metinSoluk],
  ["tarihsiz", "Tarihsiz", T.renk.metinPasif],
];

export default function Yapilacaklar({ profil, yetkiVar, goster, git, param }) {
  const [gorevler, setGorevler] = useState([]);
  const [baglar, setBaglar] = useState({ lead: [], company: [], project: [], user: [] });
  const [yuk, setYuk] = useState(true);
  const [sekme, setSekme] = useState("acik");
  const [ara, setAra] = useState("");
  const [fKat, setFKat] = useState("");
  const [fKim, setFKim] = useState("");       // "" | "ben"
  const [hizli, setHizli] = useState({ baslik: "", son_tarih: bugunIso() });
  const [form, setForm] = useState(null);
  const [paket, setPaket] = useState(null);   // { id, secili:Set }
  const [silinecek, setSil] = useState(null);
  const [bekle, setBekle] = useState(false);

  const ekleyebilir = yetkiVar("gorev", "ekle");
  const duzenleyebilir = yetkiVar("gorev", "duzenle");
  const silebilir = yetkiVar("gorev", "sil");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const izin = (m, f) => (yetkiVar(m) ? f().catch(() => []) : Promise.resolve([]));
      const [g, l, c, p, u] = await Promise.all([
        api.list("gorevler", { order: "son_tarih.asc.nullslast,id.asc", limit: 3000 }),
        izin("crm", () => api.list("leads", { select: "id,ad", order: "ad.asc", limit: 3000 })),
        izin("cari", () => api.list("companies", { select: "id,unvan,kod", order: "unvan.asc", limit: 3000 })),
        izin("proje", () => api.list("projects", { select: "id,proje_kodu,proje_adi", order: "proje_kodu.desc", limit: 2000 })),
        api.list("app_users", { select: "id,ad_soyad,email", eq: { aktif: true } }).catch(() => []),
      ]);
      setGorevler(g);
      setBaglar({ lead: l, company: c, project: p, user: u });
    } catch (e) { goster("Görevler yüklenemedi: " + e.message, "hata"); }
    finally { setYuk(false); }
  }, [goster, yetkiVar]);

  useEffect(() => { yukle(); }, [yukle]);

  // Başka sayfadan "görev ekle" ile gelindiyse formu bağlantıyla aç
  useEffect(() => {
    if (param?.yeni) setForm({ ...BOS, son_tarih: bugunIso(), ...param.yeni });
  }, [param]);

  const ad = useMemo(() => ({
    lead: Object.fromEntries(baglar.lead.map(x => [x.id, x.ad])),
    company: Object.fromEntries(baglar.company.map(x => [x.id, x.unvan])),
    project: Object.fromEntries(baglar.project.map(x => [x.id, `${x.proje_kodu} · ${x.proje_adi}`])),
    user: Object.fromEntries(baglar.user.map(x => [x.id, x.ad_soyad || x.email])),
  }), [baglar]);

  const bugun = bugunIso();
  const haftaSonu = gunEkle(bugun, 7);

  const suzulmus = useMemo(() => gorevler.filter(g => {
    if (sekme === "acik" && g.durum !== "acik") return false;
    if (sekme === "tamam" && g.durum !== "tamamlandi") return false;
    if (fKat && g.kategori !== fKat) return false;
    if (fKim === "ben" && g.sorumlu_id && g.sorumlu_id !== profil?.id) return false;
    if (ara && !eslesir(`${g.baslik} ${g.aciklama || ""} ${ad.lead[g.lead_id] || ""} ${ad.company[g.company_id] || ""} ${ad.project[g.project_id] || ""}`, ara)) return false;
    return true;
  }), [gorevler, sekme, fKat, fKim, ara, ad, profil]);

  const gruplu = useMemo(() => {
    const h = {};
    suzulmus.forEach(g => { (h[grup(g, bugun, haftaSonu)] ||= []).push(g); });
    return h;
  }, [suzulmus, bugun, haftaSonu]);

  const sayi = useMemo(() => ({
    acik: gorevler.filter(g => g.durum === "acik").length,
    gecikmis: gorevler.filter(g => g.durum === "acik" && g.son_tarih && g.son_tarih < bugun).length,
    tamam: gorevler.filter(g => g.durum === "tamamlandi").length,
  }), [gorevler, bugun]);

  // ── İşlemler ──────────────────────────────────────────────────────────────
  async function hizliEkle() {
    if (!hizli.baslik.trim()) return;
    try {
      const g = await api.insert("gorevler", { baslik: hizli.baslik.trim(), son_tarih: hizli.son_tarih || null,
        kategori: fKat || "genel", sorumlu_id: profil?.id || null });
      setGorevler(l => [...l, g]);
      setHizli(h => ({ ...h, baslik: "" }));
    } catch (e) { goster("Görev eklenemedi: " + e.message, "hata"); }
  }

  async function durumDegis(g) {
    if (!duzenleyebilir) return;
    const yeni = g.durum === "acik" ? "tamamlandi" : "acik";
    try {
      await api.update("gorevler", g.id, { durum: yeni });
      // Tekrarlayan görevin yeni kopyası veritabanında açıldı → tazele
      if (g.tekrar !== "yok" && yeni === "tamamlandi") { await yukle(); goster("Tamamlandı · bir sonraki tekrar açıldı", "basari"); }
      else setGorevler(l => l.map(x => (x.id === g.id ? { ...x, durum: yeni } : x)));
    } catch (e) { goster("Güncellenemedi: " + e.message, "hata"); }
  }

  async function ertele(g, gun) {
    try {
      const t = gunEkle(gun === 0 ? bugun : (g.son_tarih && g.son_tarih > bugun ? g.son_tarih : bugun), gun);
      await api.update("gorevler", g.id, { son_tarih: t });
      setGorevler(l => l.map(x => (x.id === g.id ? { ...x, son_tarih: t } : x)));
    } catch (e) { goster("Ertelenemedi: " + e.message, "hata"); }
  }

  async function gecikenleriTasi() {
    const liste = (gruplu.gecikmis || []);
    if (!liste.length) return;
    setBekle(true);
    try {
      await api.update("gorevler", `id=in.(${liste.map(g => g.id).join(",")})`, { son_tarih: bugun });
      await yukle();
      goster(`${liste.length} görev bugüne taşındı`, "basari");
    } catch (e) { goster("Taşınamadı: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function kaydet() {
    if (!form.baslik.trim()) { goster("Başlık zorunlu", "hata"); return; }
    setBekle(true);
    const govde = {
      baslik: form.baslik.trim(), aciklama: form.aciklama || null, son_tarih: form.son_tarih || null,
      oncelik: form.oncelik, kategori: form.kategori, tekrar: form.tekrar,
      hatirlat_gun: Number(form.hatirlat_gun) || 0,
      lead_id: form.lead_id || null, company_id: form.company_id || null,
      project_id: form.project_id || null, sorumlu_id: form.sorumlu_id || null,
    };
    try {
      if (form.id) await api.update("gorevler", form.id, govde);
      else await api.insert("gorevler", govde);
      setForm(null); await yukle();
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function sil() {
    try {
      await api.remove("gorevler", silinecek.id);
      logAudit({ tablo: "gorevler", kayit_id: silinecek.id, islem: "delete", aciklama: silinecek.baslik });
      setGorevler(l => l.filter(x => x.id !== silinecek.id));
      setSil(null); setForm(null);
    } catch (e) { goster("Silinemedi: " + e.message, "hata"); }
  }

  async function paketYukle() {
    const p = PAKETLER.find(x => x.id === paket.id);
    const simdi = new Date();
    const satirlar = p.gorevler.filter((_, i) => paket.secili.has(i)).map(g => ({
      baslik: g.baslik, aciklama: g.aciklama || null, son_tarih: g.tarih(simdi),
      tekrar: g.tekrar || "yok", kategori: g.kategori || (p.id === "yasal" ? "yasal" : "mali"),
      oncelik: g.oncelik || "normal", hatirlat_gun: g.hatirlat_gun || 0,
    }));
    // Aynı başlıkla açık görev varsa tekrar ekleme
    const mevcut = new Set(gorevler.filter(g => g.durum === "acik").map(g => g.baslik));
    const yeni = satirlar.filter(s => !mevcut.has(s.baslik));
    if (!yeni.length) { goster("Seçilen görevler zaten listede", "bilgi"); setPaket(null); return; }
    setBekle(true);
    try {
      await api.insertMany("gorevler", yeni);
      setPaket(null); await yukle();
      goster(`${yeni.length} görev eklendi${satirlar.length > yeni.length ? ` (${satirlar.length - yeni.length} tanesi zaten vardı)` : ""}`, "basari");
    } catch (e) { goster("Paket yüklenemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  // ── Görünüm ───────────────────────────────────────────────────────────────
  const bagSecenek = (tur) => baglar[tur].map(x => ({
    deger: x.id,
    etiket: tur === "lead" ? x.ad : tur === "company" ? x.unvan : `${x.proje_kodu} · ${x.proje_adi}`,
  }));

  return (
    <>
      <Baslik ust="Planlama" aciklama="Ne zaman ne yapılacak — müşteri, proje ve yasal işler tek listede"
        sag={<>
          {ekleyebilir && <Btn onClick={() => setPaket({ id: "yasal", secili: new Set(PAKETLER[0].gorevler.map((_, i) => i)) })}>
            ⚑ Hazır paket ekle</Btn>}
          {ekleyebilir && <Btn tur="birincil" onClick={() => setForm({ ...BOS, son_tarih: bugun, sorumlu_id: profil?.id || "" })}>+ Yeni görev</Btn>}
        </>}>
        Yapılacaklar
      </Baslik>

      {ekleyebilir && (
        <div style={{ display: "flex", gap: 8, marginBottom: 14, background: "#fff", padding: 10,
          border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg }}>
          <Giris value={hizli.baslik} placeholder="Hızlı ekle: yapılacak işi yaz, Enter'a bas…"
            onChange={e => setHizli(h => ({ ...h, baslik: e.target.value }))}
            onKeyDown={e => e.key === "Enter" && hizliEkle()} style={{ flex: 1 }} />
          <Giris type="date" value={hizli.son_tarih} onChange={e => setHizli(h => ({ ...h, son_tarih: e.target.value }))}
            style={{ width: 160 }} />
          <Btn tur="birincil" onClick={hizliEkle} disabled={!hizli.baslik.trim()}>Ekle</Btn>
        </div>
      )}

      <Satir style={{ alignItems: "center", marginBottom: 6 }}>
        <Arama deger={ara} onDegisim={setAra} yer="Görevlerde ara…" />
        <Secim value={fKat} onChange={e => setFKat(e.target.value)} secenekler={KATEGORI} bos="Tüm kategoriler" style={{ width: 170 }} />
        <Secim value={fKim} onChange={e => setFKim(e.target.value)} secenekler={[["ben", "Bana atananlar"]]} bos="Herkes" style={{ width: 170 }} />
        <div style={{ flex: 1 }} />
        {sekme === "acik" && (gruplu.gecikmis || []).length > 0 && duzenleyebilir && (
          <Btn boyut="sm" onClick={gecikenleriTasi} disabled={bekle}>Gecikenleri bugüne taşı ({gruplu.gecikmis.length})</Btn>
        )}
      </Satir>

      <Sekmeler aktif={sekme} onDegisim={setSekme} sekmeler={[
        { anahtar: "acik", baslik: "Açık", sayi: sayi.acik },
        { anahtar: "tamam", baslik: "Tamamlanan", sayi: sayi.tamam },
      ]} />

      {yuk ? <div style={{ padding: 40, textAlign: "center", color: T.renk.metinPasif }}>Yükleniyor…</div>
        : !suzulmus.length ? (
          <Bos ikon="✓" baslik={sekme === "acik" ? "Yapılacak iş yok" : "Tamamlanan görev yok"}
            aciklama={sekme === "acik" && !gorevler.length
              ? "Yasal takvimi tek tıkla eklemek için “Hazır paket ekle”yi kullanabilirsin." : null} />
        ) : sekme === "tamam" ? (
          <GorevListesi liste={[...suzulmus].sort((a, b) => String(b.tamamlanma || "").localeCompare(String(a.tamamlanma || "")))}
            ad={ad} bugun={bugun} onTikla={setForm} onDurum={durumDegis} git={git} />
        ) : GRUPLAR.filter(([k]) => gruplu[k]?.length).map(([k, baslik, renk]) => (
          <div key={k} style={{ marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 2px 8px" }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: renk }} />
              <b style={{ fontSize: T.yazi.md, color: renk }}>{baslik}</b>
              <span style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif }}>{gruplu[k].length}</span>
            </div>
            <GorevListesi liste={gruplu[k]} ad={ad} bugun={bugun} onTikla={g => setForm({ ...BOS, ...g })}
              onDurum={durumDegis} onErtele={duzenleyebilir && k === "gecikmis" ? ertele : null} git={git} />
          </div>
        ))}

      {/* Görev formu */}
      <Modal acik={!!form} onKapat={() => setForm(null)} baslik={form?.id ? "Görevi düzenle" : "Yeni görev"} genislik={640}
        altBar={<>
          {form?.id && silebilir && <Btn tur="tehlike" onClick={() => setSil(form)} style={{ marginRight: "auto" }}>Sil</Btn>}
          <Btn onClick={() => setForm(null)}>Vazgeç</Btn>
          <Btn tur="birincil" onClick={kaydet} disabled={bekle || (!duzenleyebilir && form?.id)}>Kaydet</Btn>
        </>}>
        {form && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <Alan etiket="Ne yapılacak?" zorunlu>
              <Giris autoFocus value={form.baslik} onChange={e => setForm(f => ({ ...f, baslik: e.target.value }))} />
            </Alan>
            <Satir>
              <Alan etiket="Son tarih"><Giris type="date" value={form.son_tarih || ""}
                onChange={e => setForm(f => ({ ...f, son_tarih: e.target.value }))} /></Alan>
              <Alan etiket="Tekrar"><Secim bos={false} value={form.tekrar} secenekler={TEKRAR}
                onChange={e => setForm(f => ({ ...f, tekrar: e.target.value }))} /></Alan>
              <Alan etiket="Kaç gün önce uyar" ipucu="Panelde “yaklaşan” olarak görünür">
                <Giris type="number" min="0" value={form.hatirlat_gun}
                  onChange={e => setForm(f => ({ ...f, hatirlat_gun: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              <Alan etiket="Kategori"><Secim bos={false} value={form.kategori} secenekler={KATEGORI}
                onChange={e => setForm(f => ({ ...f, kategori: e.target.value }))} /></Alan>
              <Alan etiket="Öncelik"><Secim bos={false} value={form.oncelik} secenekler={ONCELIK}
                onChange={e => setForm(f => ({ ...f, oncelik: e.target.value }))} /></Alan>
              <Alan etiket="Sorumlu"><Secim value={form.sorumlu_id || ""} bos="— herkes —"
                secenekler={baglar.user.map(u => [u.id, u.ad_soyad || u.email])}
                onChange={e => setForm(f => ({ ...f, sorumlu_id: e.target.value }))} /></Alan>
            </Satir>
            <Alan etiket="Açıklama"><Metin value={form.aciklama || ""} satir={3}
              onChange={e => setForm(f => ({ ...f, aciklama: e.target.value }))} /></Alan>
            <div style={{ fontSize: T.yazi.sm, fontWeight: 600, color: T.renk.metinSoluk, marginTop: 4 }}>Bağlantı (isteğe bağlı)</div>
            <Satir>
              {yetkiVar("crm") && <Alan etiket="Potansiyel müşteri"><SecimAra deger={form.lead_id || ""} secenekler={bagSecenek("lead")}
                onSec={v => setForm(f => ({ ...f, lead_id: v }))} /></Alan>}
              {yetkiVar("cari") && <Alan etiket="Cari / müşteri"><SecimAra deger={form.company_id || ""} secenekler={bagSecenek("company")}
                onSec={v => setForm(f => ({ ...f, company_id: v }))} /></Alan>}
            </Satir>
            {yetkiVar("proje") && <Alan etiket="Proje"><SecimAra deger={form.project_id || ""} secenekler={bagSecenek("project")}
              onSec={v => setForm(f => ({ ...f, project_id: v }))} /></Alan>}
          </div>
        )}
      </Modal>

      {/* Hazır paket */}
      <Modal acik={!!paket} onKapat={() => setPaket(null)} baslik="Hazır görev paketi" genislik={680}
        aciklama="Seçtiklerin bir sonraki son tarihleriyle eklenir; tekrarlayanlar tamamlandıkça kendiliğinden yenilenir."
        altBar={<>
          <Btn onClick={() => setPaket(null)}>Vazgeç</Btn>
          <Btn tur="birincil" onClick={paketYukle} disabled={bekle || !paket?.secili.size}>
            {paket?.secili.size || 0} görevi ekle</Btn>
        </>}>
        {paket && (() => {
          const p = PAKETLER.find(x => x.id === paket.id);
          const simdi = new Date();
          return (
            <>
              <Sekmeler aktif={paket.id} onDegisim={id => setPaket({ id,
                secili: new Set(PAKETLER.find(x => x.id === id).gorevler.map((_, i) => i)) })}
                sekmeler={PAKETLER.map(x => ({ anahtar: x.id, baslik: x.ad }))} />
              <p style={{ margin: "0 0 12px", fontSize: T.yazi.md, color: T.renk.metinSoluk }}>{p.aciklama}</p>
              {p.gorevler.map((g, i) => (
                <label key={i} style={{ display: "flex", gap: 10, padding: "9px 4px", alignItems: "flex-start",
                  borderBottom: `1px solid ${T.renk.cizgi}`, cursor: "pointer" }}>
                  <input type="checkbox" checked={paket.secili.has(i)} style={{ marginTop: 3 }}
                    onChange={e => setPaket(pk => {
                      const s = new Set(pk.secili); if (e.target.checked) s.add(i); else s.delete(i);
                      return { ...pk, secili: s };
                    })} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 550, fontSize: T.yazi.md }}>{g.baslik}</div>
                    {g.aciklama && <div style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif }}>{g.aciklama}</div>}
                  </div>
                  <div style={{ textAlign: "right", fontSize: T.yazi.sm, color: T.renk.metinSoluk, whiteSpace: "nowrap" }}>
                    <div>{fmtTarih(g.tarih(simdi))}</div>
                    <div style={{ color: T.renk.metinPasif }}>{TEKRAR_AD[g.tekrar || "yok"]}</div>
                  </div>
                </label>
              ))}
              {p.id === "yasal" && <p style={{ fontSize: T.yazi.sm, color: T.renk.uyari, margin: "12px 0 0" }}>
                Tarihler GİB/SGK kurallarına göre hesaplandı; bayram uzatmaları için mali müşavirinle teyit et.</p>}
            </>
          );
        })()}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike baslik="Görevi sil"
        mesaj={`“${silinecek?.baslik}” silinsin mi?`} onEvet={sil} onHayir={() => setSil(null)} />
    </>
  );
}

function GorevListesi({ liste, ad, bugun, onTikla, onDurum, onErtele, git }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, overflow: "hidden" }}>
      {liste.map((g, i) => {
        const bitti = g.durum === "tamamlandi";
        const [kf, kz] = KAT_RENK[g.kategori] || KAT_RENK.genel;
        const bag = [
          g.lead_id && ad.lead[g.lead_id] && ["◎", ad.lead[g.lead_id], () => git?.("musteriler", { leadId: g.lead_id })],
          g.company_id && ad.company[g.company_id] && ["◉", ad.company[g.company_id], () => git?.("cariler")],
          g.project_id && ad.project[g.project_id] && ["◈", ad.project[g.project_id], () => git?.("projeler", { projeId: g.project_id })],
        ].filter(Boolean);
        return (
          <div key={g.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 14px",
            borderTop: i ? `1px solid ${T.renk.cizgi}` : "none", background: bitti ? "#fbfaf7" : "#fff" }}>
            <button onClick={() => onDurum(g)} title={bitti ? "Geri al" : "Tamamla"}
              style={{ width: 20, height: 20, borderRadius: 10, flexShrink: 0, cursor: "pointer",
                border: `2px solid ${bitti ? T.renk.basari : g.oncelik === "yuksek" ? T.renk.hata : T.renk.cizgiKoyu}`,
                background: bitti ? T.renk.basari : "#fff", color: "#fff", fontSize: 11, lineHeight: 1, padding: 0 }}>
              {bitti ? "✓" : ""}
            </button>
            <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => onTikla(g)}>
              <div style={{ fontSize: T.yazi.md, fontWeight: 550, color: bitti ? T.renk.metinPasif : T.renk.metin,
                textDecoration: bitti ? "line-through" : "none" }}>
                {g.baslik}
                {g.tekrar !== "yok" && <span title={TEKRAR_AD[g.tekrar]} style={{ marginLeft: 6, color: T.renk.metinPasif, fontSize: 12 }}>↻ {TEKRAR_AD[g.tekrar]}</span>}
              </div>
              {(g.aciklama || bag.length > 0) && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: T.yazi.sm, color: T.renk.metinPasif, marginTop: 2 }}>
                  {g.aciklama && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 420 }}>{g.aciklama}</span>}
                  {bag.map(([ik, metin, f]) => (
                    <span key={metin} onClick={e => { e.stopPropagation(); f(); }}
                      style={{ color: T.renk.marka, cursor: "pointer" }}>{ik} {metin}</span>
                  ))}
                </div>
              )}
            </div>
            <Rozet renk={kf} zemin={kz}>{KAT_AD[g.kategori] || g.kategori}</Rozet>
            {onErtele && <div style={{ display: "flex", gap: 4 }}>
              <Btn boyut="sm" tur="sessiz" onClick={() => onErtele(g, 0)} title="Bugüne al">Bugün</Btn>
              <Btn boyut="sm" tur="sessiz" onClick={() => onErtele(g, 1)} title="Yarına ertele">+1g</Btn>
              <Btn boyut="sm" tur="sessiz" onClick={() => onErtele(g, 7)} title="1 hafta ertele">+1h</Btn>
            </div>}
            <SureRozeti g={g} bugun={bugun} />
          </div>
        );
      })}
    </div>
  );
}

// Gün farkı (ISO tarih dizgileri, saat dilimi kaymasız)
const gunSay = (a, b) => Math.round((Date.UTC(...b.split("-").map((x, i) => (i === 1 ? x - 1 : +x)))
  - Date.UTC(...a.split("-").map((x, i) => (i === 1 ? x - 1 : +x)))) / 86400000);

// Süre takibi: kaç gün kaldı (yeşil) / kaç gün geçti (kırmızı) + açılıştan son tarihe ilerleme çubuğu
function SureRozeti({ g, bugun }) {
  if (!g.son_tarih) return <div style={{ width: 128, textAlign: "right", fontSize: T.yazi.sm, color: T.renk.metinPasif }}>tarihsiz</div>;
  const bitti = g.durum === "tamamlandi";
  let metin, renk, zemin;
  if (bitti) {
    const bitis = (g.tamamlanma || "").slice(0, 10) || bugun;
    const fark = gunSay(g.son_tarih, bitis);
    [metin, renk, zemin] = fark > 0 ? [`${fark} gün geç bitti`, T.renk.hata, T.renk.hataAcik]
      : [fark < 0 ? `${-fark} gün erken bitti` : "zamanında bitti", T.renk.basari, T.renk.basariAcik];
  } else {
    const kalan = gunSay(bugun, g.son_tarih);
    [metin, renk, zemin] = kalan < 0 ? [`${-kalan} gün geçti`, T.renk.hata, T.renk.hataAcik]
      : kalan === 0 ? ["bugün son gün", T.renk.uyari, T.renk.uyariAcik]
      : [`${kalan} gün kaldı`, T.renk.basari, T.renk.basariAcik];
  }
  // Açılıştan son tarihe geçen sürenin oranı
  const acilis = (g.created_at || "").slice(0, 10);
  const toplam = acilis ? gunSay(acilis, g.son_tarih) : 0;
  const gecen = acilis ? gunSay(acilis, bugun) : 0;
  const oran = bitti ? 1 : toplam > 0 ? Math.max(0, Math.min(1, gecen / toplam)) : (gecen >= 0 ? 1 : 0);
  return (
    <div style={{ width: 128, flexShrink: 0, textAlign: "right" }} title={`Son tarih: ${fmtTarih(g.son_tarih)}${acilis ? ` · açıldı: ${fmtTarih(acilis)}` : ""}`}>
      <span style={{ display: "inline-block", fontSize: 11.5, fontWeight: 700, padding: "2px 9px", borderRadius: T.r.tam,
        color: renk, background: zemin, whiteSpace: "nowrap" }}>{metin}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, justifyContent: "flex-end" }}>
        {!bitti && <div style={{ width: 46, height: 4, borderRadius: 2, background: T.renk.yuzey, overflow: "hidden" }}>
          <div style={{ width: `${Math.round(oran * 100)}%`, height: "100%", background: renk }} /></div>}
        <span style={{ fontSize: 11, color: T.renk.metinPasif }}>{fmtTarih(g.son_tarih)}</span>
      </div>
    </div>
  );
}
