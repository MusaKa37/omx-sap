// ─────────────────────────────────────────────────────────────────────────────
// MÜŞTERİ TAKİP — Obsidian benzeri aday (potansiyel müşteri) not kasası
//
// Her aday bir not sayfasıdır: özellikler (yetkili, telefon, istekler…),
// Markdown not gövdesi, görüşme günlüğü. Notlar [[Ad]] ile birbirine bağlanır,
// #etiket ile gruplanır; geri bağlantılar ve ilişki grafiği otomatik çıkar.
//
// Sonuç akışı:
//   Olumlu  → lead_cariye_aktar() RPC'si Cari'de müşteri kartı açar (atomik)
//   Olumsuz → silinmez, potansiyel listesinde "olumsuz" işaretiyle kalır
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { api, logAudit } from "../services/api";
import { T } from "../ui/theme";
import { Btn, Modal, Alan, Giris, Metin, Satir, OnayModal, fmtTarih, bugun, eslesir } from "../ui/kit";
import { Markdown, wikiHedefleri, etiketleri, baglantiYenidenAdlandir, baglantiAlintisi,
         gorevDegistir, anahtar, MOR, MOR_ACIK } from "../ui/md";
import { Graf } from "../ui/Graf";
import { Ozellik, NotDuzenleyici, PanelBolum, GorusmeGirisi, HizliGecis,
         BaslikGirdi, IsteklerAlani } from "../ui/notlar";

const GORUSME_TIP = [
  ["telefon", "Telefon", "☏"], ["toplanti", "Toplantı", "◫"], ["ziyaret", "Ziyaret", "⌂"],
  ["eposta", "E-posta", "✉"], ["not", "Not", "✎"],
];
const TIP_IKON = Object.fromEntries(GORUSME_TIP.map(([v, , i]) => [v, i]));
const TIP_AD = Object.fromEntries(GORUSME_TIP.map(([v, a]) => [v, a]));
const KAYNAKLAR = [["referans", "Referans"], ["fuar", "Fuar"], ["web", "Web sitesi"],
  ["soguk_arama", "Soğuk arama"], ["sosyal_medya", "Sosyal medya"], ["mevcut_musteri", "Mevcut müşteri"],
  ["diger", "Diğer"]];

const SABLON = `## Görüşme özeti


## İstekler
-

## Sonraki adımlar
- [ ]
`;

// Durum → renk (liste noktası ve grafik düğümü)
function durumRengi(l) {
  if (l.company_id || l.sonuc === "olumlu") return T.renk.basari;
  if (l.sonuc === "olumsuz") return T.renk.hata;
  return l.gorusuldu ? T.renk.marka : "#94a3b8";
}
function durumAdi(l) {
  if (l.company_id || l.sonuc === "olumlu") return "Cariye aktarıldı";
  if (l.sonuc === "olumsuz") return "Olumsuz";
  return l.gorusuldu ? "Görüşüldü" : "Görüşülmedi";
}
const gecmis = t => t && t < bugun();

export default function Takip({ profil, yetkiVar, goster, git, param }) {
  const [adaylar, setAdaylar]   = useState([]);
  const [notlar, setNotlar]     = useState([]);
  const [kullanicilar, setKul]  = useState([]);
  const [cariler, setCariler]   = useState({});
  const [yuk, setYuk]           = useState(true);
  const [seciliId, setSeciliId] = useState(null);
  const [ara, setAra]           = useState("");
  const [filtre, setFiltre]     = useState("potansiyel");
  const [etiket, setEtiket]     = useState("");
  const [gorunum, setGorunum]   = useState("not");          // not | grafik
  const [mod, setMod]           = useState("okuma");        // okuma | duzenle
  const [taslak, setTaslak]     = useState("");
  const [kayitDurum, setKayit]  = useState("");             // "" | degisti | kaydediliyor | kaydedildi | hata
  const [yeniForm, setYeniForm] = useState(null);
  const [olumlu, setOlumlu]     = useState(null);
  const [olumsuz, setOlumsuz]   = useState(null);
  const [silinecek, setSil]     = useState(null);
  const [hizli, setHizli]       = useState(false);
  const [bekle, setBekle]       = useState(false);

  const ekleyebilir    = yetkiVar("crm", "ekle");
  const duzenleyebilir = yetkiVar("crm", "duzenle");
  const silebilir      = yetkiVar("crm", "sil");
  const aktarabilir    = duzenleyebilir && yetkiVar("cari", "ekle");

  // ── Yükleme ───────────────────────────────────────────────────────────────
  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const [l, n, u] = await Promise.all([
        api.list("leads", { order: "ad.asc", limit: 3000 }),
        api.list("lead_notes", { order: "tarih.desc,id.desc", limit: 10000 }),
        api.list("app_users", { select: "id,ad_soyad,email", eq: { aktif: true }, order: "ad_soyad.asc" })
          .catch(() => []),
      ]);
      setAdaylar(l); setNotlar(n); setKul(u);
      const ids = [...new Set(l.map(x => x.company_id).filter(Boolean))];
      if (ids.length && yetkiVar("cari")) {
        const c = await api.list("companies", { select: "id,kod,unvan", in: { id: ids } }).catch(() => []);
        setCariler(Object.fromEntries(c.map(x => [x.id, x])));
      }
    } catch (e) { goster("Müşteri takip verisi yüklenemedi: " + e.message, "hata"); }
    finally { setYuk(false); }
  }, [goster, yetkiVar]);

  useEffect(() => { yukle(); }, [yukle]);

  // Başka sayfadan belirli bir kayıtla gelindiyse (Cari → "Notları aç")
  useEffect(() => {
    if (param?.leadId) { setSeciliId(param.leadId); setFiltre("hepsi"); setGorunum("not"); }
  }, [param]);

  // Ctrl+O / Ctrl+K → hızlı geçiş
  useEffect(() => {
    const h = e => {
      if ((e.ctrlKey || e.metaKey) && ["o", "k"].includes(e.key.toLowerCase())) { e.preventDefault(); setHizli(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // ── Türetilmiş yapı: bağlantılar, etiketler, geri bağlantılar ────────────
  const adMap = useMemo(() => Object.fromEntries(adaylar.map(l => [anahtar(l.ad), l])), [adaylar]);
  const notMap = useMemo(() => {
    const h = {};
    notlar.forEach(n => { (h[n.lead_id] ||= []).push(n); });
    return h;
  }, [notlar]);
  const kulMap = useMemo(() => Object.fromEntries(kullanicilar.map(u => [u.id, u])), [kullanicilar]);

  // Bir adayın tüm metni: not gövdesi + istekler + görüşme kayıtları
  const tumMetin = useCallback(l =>
    [l.icerik, l.istekler, ...(notMap[l.id] || []).map(n => n.icerik)].filter(Boolean).join("\n"),
    [notMap]);

  const graf = useMemo(() => {
    const giden = {}, etk = {};
    adaylar.forEach(l => {
      const m = tumMetin(l);
      giden[l.id] = wikiHedefleri(m).filter(h => h.anahtar !== anahtar(l.ad));
      etk[l.id] = etiketleri(m);
    });
    return { giden, etk };
  }, [adaylar, tumMetin]);

  const etiketSayilari = useMemo(() => {
    const h = {};
    Object.values(graf.etk).forEach(es => es.forEach(e => { h[e] = (h[e] || 0) + 1; }));
    return Object.entries(h).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"));
  }, [graf]);

  const secili = adaylar.find(l => l.id === seciliId) || null;

  const geriBaglantilar = useMemo(() => {
    if (!secili) return [];
    const k = anahtar(secili.ad);
    return adaylar.filter(l => l.id !== secili.id && graf.giden[l.id]?.some(h => h.anahtar === k))
      .map(l => ({ l, alinti: baglantiAlintisi(tumMetin(l), k) }));
  }, [secili, adaylar, graf, tumMetin]);

  // ── Liste filtreleme ──────────────────────────────────────────────────────
  const sayilar = useMemo(() => ({
    potansiyel:  adaylar.filter(l => !l.company_id && l.sonuc !== "olumlu").length,
    gorusulmedi: adaylar.filter(l => !l.company_id && l.sonuc !== "olumlu" && !l.gorusuldu).length,
    olumsuz:     adaylar.filter(l => !l.company_id && l.sonuc === "olumsuz").length,
    aktarilan:   adaylar.filter(l => l.company_id || l.sonuc === "olumlu").length,
    geciken:     adaylar.filter(l => !l.company_id && l.sonuc === "potansiyel" && gecmis(l.sonraki_tarih)).length,
  }), [adaylar]);

  const gorunen = useMemo(() => adaylar.filter(l => {
    const aktarildi = l.company_id || l.sonuc === "olumlu";
    if (filtre === "potansiyel" && aktarildi) return false;
    if (filtre === "gorusulmedi" && (aktarildi || l.gorusuldu)) return false;
    if (filtre === "olumsuz" && (aktarildi || l.sonuc !== "olumsuz")) return false;
    if (filtre === "aktarilan" && !aktarildi) return false;
    if (filtre === "geciken" && (aktarildi || l.sonuc !== "potansiyel" || !gecmis(l.sonraki_tarih))) return false;
    if (etiket && !graf.etk[l.id]?.includes(etiket)) return false;
    if (ara && !(eslesir(l.ad, ara) || eslesir(l.yetkili, ara) || eslesir(l.il, ara)
              || eslesir(l.sektor, ara) || eslesir(tumMetin(l), ara))) return false;
    return true;
  }).sort((a, b) => {
    // Geciken takip en üstte, sonra en son güncellenen
    const ga = gecmis(a.sonraki_tarih) && !a.company_id ? 1 : 0, gb = gecmis(b.sonraki_tarih) && !b.company_id ? 1 : 0;
    if (ga !== gb) return gb - ga;
    return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
  }), [adaylar, filtre, etiket, ara, graf, tumMetin]);

  // ── Not gövdesi: otomatik kayıt (900 ms gecikmeli) ────────────────────────
  const zamanlayici = useRef(null);
  const bekleyen = useRef(null);

  const icerikKaydet = useCallback(async (id, icerik) => {
    setKayit("kaydediliyor");
    try {
      await api.update("leads", id, { icerik });
      setAdaylar(a => a.map(x => x.id === id ? { ...x, icerik, updated_at: new Date().toISOString() } : x));
      setKayit("kaydedildi");
    } catch (e) { setKayit("hata"); goster("Not kaydedilemedi: " + e.message, "hata"); }
  }, [goster]);

  const bekleyeniYaz = useCallback(() => {
    clearTimeout(zamanlayici.current);
    const b = bekleyen.current; bekleyen.current = null;
    if (b) icerikKaydet(b.id, b.icerik);
  }, [icerikKaydet]);

  // Sayfadan çıkarken yazılmamış değişikliği kaybetme
  const bekleyeniYazRef = useRef(bekleyeniYaz);
  bekleyeniYazRef.current = bekleyeniYaz;
  useEffect(() => () => bekleyeniYazRef.current(), []);

  function taslakDegis(v) {
    setTaslak(v); setKayit("degisti");
    bekleyen.current = { id: secili.id, icerik: v };
    clearTimeout(zamanlayici.current);
    zamanlayici.current = setTimeout(bekleyeniYaz, 900);
  }

  // Seçim değişince taslağı yenile
  useEffect(() => {
    setTaslak(secili?.icerik || "");
    setKayit("");
  }, [seciliId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Düzenleme moduna geçerken taslağı HER ZAMAN kaydın güncel içeriğinden al;
  // aksi hâlde (ör. başka sayfadan kayıt seçili gelindiğinde) boş taslak
  // otomatik kayıtla notun üzerine yazılabilirdi.
  function duzenlemeyeGec() {
    if (!secili || !duzenleyebilir) return;
    if (!bekleyen.current) { setTaslak(secili.icerik || ""); setKayit(""); }
    setMod("duzenle");
  }

  function ac(id, duzenle = false) {
    bekleyeniYaz();
    setSeciliId(id);
    setMod(duzenle ? "duzenle" : "okuma");
    setGorunum("not");
  }

  // ── Alan güncelleme ───────────────────────────────────────────────────────
  async function alanKaydet(alan, deger) {
    if (!secili || !duzenleyebilir) return;
    try {
      const govde = { [alan]: deger };
      await api.update("leads", secili.id, govde);
      setAdaylar(a => a.map(x => x.id === secili.id ? { ...x, ...govde, updated_at: new Date().toISOString() } : x));
    } catch (e) { goster(e.message, "hata"); }
  }

  // Yeniden adlandırma: Obsidian gibi diğer notlardaki [[Eski]] bağlantıları da güncellenir
  async function yenidenAdlandir(yeniAd) {
    const ad = String(yeniAd || "").trim();
    if (!ad || !secili || ad === secili.ad) return;
    const cakisan = adMap[anahtar(ad)];
    if (cakisan && cakisan.id !== secili.id) return goster(`"${ad}" adında başka bir kayıt var.`, "hata");
    const eski = secili.ad;
    try {
      await api.update("leads", secili.id, { ad });
      let n = 0;
      for (const l of adaylar) {
        if (l.id === secili.id || !l.icerik) continue;
        const yeni = baglantiYenidenAdlandir(l.icerik, eski, ad);
        if (yeni !== l.icerik) { await api.update("leads", l.id, { icerik: yeni }); n++; }
      }
      for (const nt of notlar) {
        const yeni = baglantiYenidenAdlandir(nt.icerik, eski, ad);
        if (yeni !== nt.icerik) { await api.update("lead_notes", nt.id, { icerik: yeni }); n++; }
      }
      // Kendi gövdesindeki yazılmamış taslak da yeni adla devam etsin
      logAudit({ tablo: "leads", kayit_id: secili.id, islem: "update", aciklama: `ad: ${eski} → ${ad}` });
      goster(n ? `Yeniden adlandırıldı · ${n} notta bağlantı güncellendi.` : "Yeniden adlandırıldı.", "basari");
      await yukle();
    } catch (e) { goster(e.message, "hata"); }
  }

  async function gorevTikla(satirNo) {
    if (!secili || !duzenleyebilir) return;
    const yeni = gorevDegistir(secili.icerik, satirNo);
    setTaslak(yeni);
    await icerikKaydet(secili.id, yeni);
  }

  // ── Yeni aday ─────────────────────────────────────────────────────────────
  async function adayOlustur(alanlar, duzenleModu = true) {
    const ad = String(alanlar.ad || "").trim();
    if (!ad) { goster("Ad zorunlu.", "hata"); return null; }
    if (adMap[anahtar(ad)]) { ac(adMap[anahtar(ad)].id); return adMap[anahtar(ad)]; }
    try {
      const y = await api.insert("leads", {
        ad, yetkili: alanlar.yetkili || null, telefon: alanlar.telefon || null,
        email: alanlar.email || null, il: alanlar.il || null, kaynak: alanlar.kaynak || null,
        istekler: alanlar.istekler || null, icerik: alanlar.icerik ?? SABLON,
        sorumlu_id: profil?.id || null, created_by: profil?.id || null,
      });
      logAudit({ tablo: "leads", kayit_id: y?.id, islem: "insert", aciklama: ad });
      setAdaylar(a => [...a, y]);
      setFiltre(f => f === "aktarilan" ? "potansiyel" : f);
      setSeciliId(y.id); setMod(duzenleModu ? "duzenle" : "okuma"); setGorunum("not");
      return y;
    } catch (e) { goster(e.message, "hata"); return null; }
  }

  // [[Bağlantı]] tıklaması: varsa aç, yoksa (yetki varsa) oluştur — Obsidian davranışı
  async function baglantiyaGit(hedef) {
    const l = adMap[anahtar(hedef)];
    if (l) return ac(l.id);
    if (!ekleyebilir) return goster(`"${hedef}" henüz oluşturulmamış.`, "uyari");
    bekleyeniYaz();
    const y = await adayOlustur({ ad: hedef, icerik: "" });
    if (y) goster(`"${hedef}" notu oluşturuldu.`, "basari");
  }

  async function yeniKaydet() {
    setBekle(true);
    try { const y = await adayOlustur(yeniForm); if (y) setYeniForm(null); }
    finally { setBekle(false); }
  }

  // ── Görüşme kaydı ─────────────────────────────────────────────────────────
  async function gorusmeEkle({ tarih, tip, icerik }) {
    try {
      const y = await api.insert("lead_notes", { lead_id: secili.id, tarih, tip, icerik, yazan_id: profil?.id || null });
      setNotlar(n => [y, ...n]);
      if (tip !== "not") {
        setAdaylar(a => a.map(x => x.id === secili.id ? { ...x, gorusuldu: true,
          son_gorusme: !x.son_gorusme || tarih > x.son_gorusme ? tarih : x.son_gorusme } : x));
      }
      return true;
    } catch (e) { goster(e.message, "hata"); return false; }
  }

  async function gorusmeSil(n) {
    try {
      await api.remove("lead_notes", n.id);
      setNotlar(ns => ns.filter(x => x.id !== n.id));
    } catch (e) { goster(e.message, "hata"); }
  }

  // ── Sonuç ─────────────────────────────────────────────────────────────────
  async function potansiyeleAl() {
    await alanKaydet("sonuc", "potansiyel");
    goster("Aday yeniden potansiyel.", "basari");
  }

  async function olumsuzKaydet() {
    try {
      const govde = { sonuc: "olumsuz", sonuc_notu: olumsuz.not?.trim() || null };
      await api.update("leads", secili.id, govde);
      setAdaylar(a => a.map(x => x.id === secili.id ? { ...x, ...govde } : x));
      logAudit({ tablo: "leads", kayit_id: secili.id, islem: "update", aciklama: `olumsuz: ${govde.sonuc_notu || "—"}` });
      goster("Olumsuz olarak işaretlendi — kayıt potansiyel listesinde kalır.", "basari");
      setOlumsuz(null);
    } catch (e) { goster(e.message, "hata"); }
  }

  async function cariyeAktar() {
    setBekle(true);
    try {
      bekleyeniYaz();
      const cid = await api.rpc("lead_cariye_aktar", { p_lead_id: secili.id, p_kod: olumlu.kod?.trim() || null });
      logAudit({ tablo: "leads", kayit_id: secili.id, islem: "update", aciklama: `olumlu → cari #${cid}` });
      goster(`${secili.ad} Cari'ye müşteri olarak aktarıldı.`, "basari");
      setOlumlu(null);
      await yukle();
    } catch (e) { goster(e.message, "hata"); } finally { setBekle(false); }
  }

  async function sil() {
    try {
      await api.remove("leads", silinecek.id);
      logAudit({ tablo: "leads", kayit_id: silinecek.id, islem: "delete", aciklama: silinecek.ad });
      setAdaylar(a => a.filter(x => x.id !== silinecek.id));
      setNotlar(n => n.filter(x => x.lead_id !== silinecek.id));
      if (seciliId === silinecek.id) setSeciliId(null);
      goster("Kayıt silindi.", "basari");
    } catch (e) { goster(e.message, "hata"); }
    setSil(null);
  }

  // ── Grafik verisi ─────────────────────────────────────────────────────────
  const grafVerisi = useCallback(merkezId => {
    let kume = null;
    if (merkezId) {
      // Yerel grafik: seçili + 1. derece komşular (giden ve gelen)
      const k = anahtar(adaylar.find(l => l.id === merkezId)?.ad);
      kume = new Set([merkezId]);
      (graf.giden[merkezId] || []).forEach(h => { const l = adMap[h.anahtar]; kume.add(l ? l.id : `h:${h.anahtar}`); });
      adaylar.forEach(l => { if (graf.giden[l.id]?.some(h => h.anahtar === k)) kume.add(l.id); });
    }
    const dugumler = [], kenarlar = [], hayalet = new Map();
    adaylar.forEach(l => {
      if (kume && !kume.has(l.id)) return;
      dugumler.push({ id: l.id, ad: l.ad, renk: durumRengi(l) });
    });
    adaylar.forEach(l => {
      if (kume && !kume.has(l.id)) return;
      (graf.giden[l.id] || []).forEach(h => {
        const hedef = adMap[h.anahtar];
        const hid = hedef ? hedef.id : `h:${h.anahtar}`;
        if (kume && !kume.has(hid)) return;
        if (!hedef && !hayalet.has(hid)) hayalet.set(hid, { id: hid, ad: h.ad, hayalet: true });
        kenarlar.push({ a: l.id, b: hid });
      });
    });
    return { dugumler: [...dugumler, ...hayalet.values()], kenarlar };
  }, [adaylar, adMap, graf]);

  const genelGraf = useMemo(() => grafVerisi(null), [grafVerisi]);
  const yerelGraf = useMemo(() => secili ? grafVerisi(secili.id) : { dugumler: [], kenarlar: [] }, [secili, grafVerisi]);
  const grafSec = d => d.hayalet ? baglantiyaGit(d.ad) : ac(d.id);

  const adlar = useMemo(() => adaylar.map(l => l.ad), [adaylar]);
  const mdCtx = {
    cozumle: h => !!adMap[anahtar(h)],
    onBaglanti: baglantiyaGit,
    onEtiket: e => { setEtiket(e); setFiltre("hepsi"); },
    onGorev: duzenleyebilir ? gorevTikla : undefined,
  };

  // ══════════════════════════════════════════════════════════════════════════
  // GÖRÜNÜM
  // ══════════════════════════════════════════════════════════════════════════
  const panelStil = { background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: 12,
    overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 };

  return (
    <>
      {/* Başlık şeridi */}
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16,
        marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase",
            color: T.renk.metinPasif, marginBottom: 4 }}>Satış</div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 650, letterSpacing: "-.02em" }}>Müşteri Takip</h1>
          <div style={{ display: "flex", gap: 14, marginTop: 6, fontSize: 12.5, color: T.renk.metinSoluk, flexWrap: "wrap" }}>
            <span><b style={{ color: T.renk.metin }}>{sayilar.potansiyel}</b> potansiyel</span>
            <span><b style={{ color: T.renk.metin }}>{sayilar.gorusulmedi}</b> görüşülmedi</span>
            {sayilar.geciken > 0 && <span style={{ color: T.renk.hata }}><b>{sayilar.geciken}</b> takibi gecikmiş</span>}
            <span><b style={{ color: T.renk.basari }}>{sayilar.aktarilan}</b> cariye aktarıldı</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Btn boyut="sm" tur="sessiz" onClick={() => setHizli(true)} title="Ctrl+O">⌕ Hızlı geçiş</Btn>
          <div style={{ display: "flex", background: "#f1f5f9", borderRadius: 9, padding: 3 }}>
            {[["not", "✎ Not"], ["grafik", "⬡ Grafik"]].map(([k, l]) => (
              <button key={k} onClick={() => { bekleyeniYaz(); setGorunum(k); }}
                style={{ border: "none", padding: "6px 13px", borderRadius: 7, cursor: "pointer", fontSize: 12.5,
                  fontWeight: gorunum === k ? 650 : 500, background: gorunum === k ? "#fff" : "transparent",
                  color: gorunum === k ? MOR : T.renk.metinSoluk,
                  boxShadow: gorunum === k ? T.golge.sm : "none" }}>{l}</button>
            ))}
          </div>
          {ekleyebilir && <Btn tur="birincil" ikon="＋"
            onClick={() => setYeniForm({ ad: "", yetkili: "", telefon: "", email: "", il: "", kaynak: "", istekler: "" })}>
            Yeni Aday</Btn>}
        </div>
      </div>

      <div style={{ display: "grid", gap: 12, height: "calc(100vh - 205px)", minHeight: 540,
        gridTemplateColumns: gorunum === "grafik" ? "270px minmax(0,1fr)" : "270px minmax(0,1fr) 290px" }}>

        {/* ── SOL: kasa gezgini ── */}
        <div style={panelStil}>
          <div style={{ padding: 10, borderBottom: `1px solid ${T.renk.cizgi}` }}>
            <input value={ara} onChange={e => setAra(e.target.value)} placeholder="⌕  Notlarda ara…"
              style={{ width: "100%", padding: "8px 11px", borderRadius: 8, border: `1px solid ${T.renk.cizgiKoyu}`,
                fontSize: 13, outline: "none" }} />
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 8 }}>
              {[["potansiyel", "Potansiyel", sayilar.potansiyel], ["gorusulmedi", "Görüşülmedi", sayilar.gorusulmedi],
                ["geciken", "Gecikmiş", sayilar.geciken], ["olumsuz", "Olumsuz", sayilar.olumsuz],
                ["aktarilan", "Cariye aktarılan", sayilar.aktarilan], ["hepsi", "Tümü", adaylar.length]]
                .filter(([k, , n]) => k === "potansiyel" || k === "hepsi" || n > 0)
                .map(([k, l, n]) => (
                <button key={k} onClick={() => setFiltre(k)} style={{ border: "none", cursor: "pointer",
                  padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: filtre === k ? 650 : 500,
                  background: filtre === k ? MOR_ACIK : "#f1f5f9", color: filtre === k ? MOR : T.renk.metinSoluk }}>
                  {l} {n}</button>
              ))}
            </div>
            {etiket && (
              <div style={{ marginTop: 8, fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ color: MOR, background: MOR_ACIK, padding: "2px 8px", borderRadius: 999, fontWeight: 600 }}>#{etiket}</span>
                <button onClick={() => setEtiket("")} style={{ border: "none", background: "none", cursor: "pointer",
                  color: T.renk.metinPasif }}>× temizle</button>
              </div>
            )}
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: "6px 6px" }}>
            {yuk && <div style={{ padding: 14, fontSize: 13, color: T.renk.metinPasif }}>Yükleniyor…</div>}
            {!yuk && !gorunen.length && (
              <div style={{ padding: "26px 14px", fontSize: 13, color: T.renk.metinPasif, textAlign: "center", lineHeight: 1.6 }}>
                {adaylar.length ? "Filtreye uyan kayıt yok." : "Henüz aday yok."}
                {!adaylar.length && ekleyebilir && <><br />Sağ üstten <b>Yeni Aday</b> ekleyin.</>}
              </div>
            )}
            {gorunen.map(l => {
              const sec = l.id === seciliId;
              const gec = !l.company_id && l.sonuc === "potansiyel" && gecmis(l.sonraki_tarih);
              return (
                <div key={l.id} onClick={() => ac(l.id)}
                  style={{ padding: "8px 10px", borderRadius: 7, cursor: "pointer", marginBottom: 1,
                    background: sec ? MOR_ACIK : "transparent" }}
                  onMouseEnter={e => { if (!sec) e.currentTarget.style.background = "#f8fafc"; }}
                  onMouseLeave={e => { if (!sec) e.currentTarget.style.background = "transparent"; }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: durumRengi(l), flexShrink: 0 }} />
                    <span style={{ fontSize: 13.5, fontWeight: sec ? 650 : 520, color: sec ? MOR : T.renk.metin,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{l.ad}</span>
                    {gec && <span title="Takip tarihi geçti" style={{ color: T.renk.hata, fontSize: 12 }}>⏰</span>}
                  </div>
                  <div style={{ fontSize: 11.5, color: T.renk.metinPasif, paddingLeft: 16, marginTop: 1,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {[l.il, durumAdi(l), l.son_gorusme && `son: ${fmtTarih(l.son_gorusme)}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
              );
            })}
          </div>

          {etiketSayilari.length > 0 && (
            <div style={{ borderTop: `1px solid ${T.renk.cizgi}`, padding: "10px 12px", maxHeight: 130, overflowY: "auto" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".09em", textTransform: "uppercase",
                color: T.renk.metinPasif, marginBottom: 7 }}>Etiketler</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {etiketSayilari.map(([e, n]) => (
                  <button key={e} onClick={() => { setEtiket(etiket === e ? "" : e); setFiltre("hepsi"); }}
                    style={{ border: "none", cursor: "pointer", padding: "2px 8px", borderRadius: 999, fontSize: 11.5,
                      background: etiket === e ? MOR : MOR_ACIK, color: etiket === e ? "#fff" : MOR, fontWeight: 550 }}>
                    #{e} <span style={{ opacity: .7 }}>{n}</span></button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── GRAFİK GÖRÜNÜMÜ ── */}
        {gorunum === "grafik" && (
          <div style={{ ...panelStil, padding: 12 }}>
            <div style={{ display: "flex", gap: 16, fontSize: 12, color: T.renk.metinSoluk, marginBottom: 8, flexWrap: "wrap" }}>
              {[["#94a3b8", "Görüşülmedi"], [T.renk.marka, "Görüşüldü"], [T.renk.hata, "Olumsuz"],
                [T.renk.basari, "Cariye aktarıldı"]].map(([r, l]) => (
                <span key={l} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: r }} />{l}</span>
              ))}
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", border: "1px dashed #94a3b8" }} />Henüz oluşturulmamış bağlantı</span>
              <span style={{ marginLeft: "auto", color: T.renk.metinPasif }}>Tekerlek: yakınlaştır · sürükle: kaydır · çift tık: sığdır</span>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <Graf dugumler={genelGraf.dugumler} kenarlar={genelGraf.kenarlar} seciliId={seciliId}
                onSec={grafSec} yukseklik="100%"
                bosMesaj="Henüz kayıt yok. Notlarda [[Ad]] yazdıkça bağlantılar burada belirir." />
            </div>
          </div>
        )}

        {/* ── ORTA: not ── */}
        {gorunum === "not" && (
          <div style={{ ...panelStil, overflowY: "auto" }}>
            {!secili ? (
              <div style={{ flex: 1, display: "grid", placeItems: "center", color: T.renk.metinPasif, padding: 30 }}>
                <div style={{ textAlign: "center", lineHeight: 1.8, fontSize: 13.5 }}>
                  <div style={{ fontSize: 40, color: MOR, opacity: .35, marginBottom: 6 }}>◎</div>
                  Soldan bir aday seçin{ekleyebilir ? " veya yeni aday ekleyin" : ""}.<br />
                  <span style={{ fontSize: 12.5 }}>
                    <kbd style={kbd}>Ctrl</kbd> + <kbd style={kbd}>O</kbd> hızlı geçiş · notlarda <code>[[Ad]]</code> bağlantı, <code>#etiket</code> gruplama
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ padding: "22px 34px 40px", maxWidth: 860, width: "100%", margin: "0 auto" }}>
                {/* Yol + eylemler */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.renk.metinPasif, marginBottom: 6 }}>
                  <span>Müşteri Takip</span><span>/</span><span>{durumAdi(secili)}</span>
                  <span style={{ marginLeft: "auto" }}>
                    {kayitDurum === "degisti" && "● değişiklik var"}
                    {kayitDurum === "kaydediliyor" && "Kaydediliyor…"}
                    {kayitDurum === "kaydedildi" && <span style={{ color: T.renk.basari }}>✓ Kaydedildi</span>}
                    {kayitDurum === "hata" && <span style={{ color: T.renk.hata }}>Kaydedilemedi</span>}
                  </span>
                  {silebilir && <button onClick={() => setSil(secili)} title="Sil"
                    style={{ border: "none", background: "none", cursor: "pointer", color: T.renk.metinPasif, fontSize: 14 }}>🗑</button>}
                </div>

                {/* Başlık (yerinde yeniden adlandırma) */}
                <BaslikGirdi key={secili.id} deger={secili.ad} salt={!duzenleyebilir} onKaydet={yenidenAdlandir} />

                {/* Sonuç */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "12px 0 16px", flexWrap: "wrap" }}>
                  {secili.company_id ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 13px",
                      background: T.renk.basariAcik, borderRadius: 9, fontSize: 13, color: T.renk.basari, flex: 1 }}>
                      <b>✓ Olumlu — Cari'ye aktarıldı</b>
                      {cariler[secili.company_id] && <span style={{ fontFamily: "monospace", fontSize: 12 }}>
                        {cariler[secili.company_id].kod}</span>}
                      {yetkiVar("cari") && <Btn boyut="sm" style={{ marginLeft: "auto" }}
                        onClick={() => git?.("cariler")}>Cari'de aç →</Btn>}
                    </div>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, color: T.renk.metinSoluk, marginRight: 2 }}>Sonuç:</span>
                      <SonucBtn aktif={secili.sonuc === "potansiyel"} renk={T.renk.marka}
                        disabled={!duzenleyebilir || secili.sonuc === "potansiyel"} onClick={potansiyeleAl}>◌ Potansiyel</SonucBtn>
                      <SonucBtn aktif={false} renk={T.renk.basari}
                        disabled={!aktarabilir} title={aktarabilir ? "" : "Cari kartı açma yetkiniz yok"}
                        onClick={() => setOlumlu({ kod: "" })}>✓ Olumlu → Cari'ye aktar</SonucBtn>
                      <SonucBtn aktif={secili.sonuc === "olumsuz"} renk={T.renk.hata}
                        disabled={!duzenleyebilir} onClick={() => setOlumsuz({ not: secili.sonuc_notu || "" })}>✕ Olumsuz</SonucBtn>
                      {secili.sonuc === "olumsuz" && secili.sonuc_notu && (
                        <span style={{ fontSize: 12.5, color: T.renk.hata }}>· {secili.sonuc_notu}</span>
                      )}
                    </>
                  )}
                </div>

                {/* Özellikler */}
                <div style={{ border: `1px solid ${T.renk.cizgi}`, borderRadius: 10, padding: "8px 8px 6px", marginBottom: 18 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".09em", textTransform: "uppercase",
                    color: T.renk.metinPasif, padding: "2px 4px 6px" }}>Özellikler</div>
                  <Ozellik ikon="☺" etiket="Yetkili" deger={secili.yetkili} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("yetkili", v)} yer="Ad Soyad" />
                  <Ozellik ikon="☏" etiket="Telefon" deger={secili.telefon} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("telefon", v)} tur="tel" />
                  <Ozellik ikon="✉" etiket="E-posta" deger={secili.email} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("email", v)} tur="email" />
                  <Ozellik ikon="⌂" etiket="İl" deger={secili.il} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("il", v)} />
                  <Ozellik ikon="▦" etiket="Sektör" deger={secili.sektor} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("sektor", v)} />
                  <Ozellik ikon="↘" etiket="Kaynak" deger={secili.kaynak} salt={!duzenleyebilir} tur="secim"
                    secenekler={KAYNAKLAR} onKaydet={v => alanKaydet("kaynak", v)} />
                  <Ozellik ikon="◉" etiket="Sorumlu" deger={secili.sorumlu_id} salt={!duzenleyebilir} tur="secim"
                    secenekler={kullanicilar.map(u => [u.id, u.ad_soyad || u.email])}
                    onKaydet={v => alanKaydet("sorumlu_id", v)} />
                  <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", alignItems: "center", minHeight: 32 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.renk.metinSoluk, paddingLeft: 4 }}>
                      <span style={{ width: 16, textAlign: "center", color: T.renk.metinPasif }}>☑</span>Görüşüldü mü?
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, padding: "5px 8px",
                      cursor: duzenleyebilir ? "pointer" : "default" }}>
                      <input type="checkbox" checked={!!secili.gorusuldu} disabled={!duzenleyebilir}
                        onChange={e => alanKaydet("gorusuldu", e.target.checked)} style={{ accentColor: MOR }} />
                      {secili.gorusuldu
                        ? <span>Evet{secili.son_gorusme && <span style={{ color: T.renk.metinPasif }}> · son görüşme {fmtTarih(secili.son_gorusme)}</span>}</span>
                        : <span style={{ color: T.renk.uyari }}>Henüz görüşülmedi</span>}
                    </label>
                  </div>
                  <Ozellik ikon="→" etiket="Sonraki adım" deger={secili.sonraki_adim} salt={!duzenleyebilir}
                    onKaydet={v => alanKaydet("sonraki_adim", v)} yer="Örn. teklif gönderilecek" />
                  <Ozellik ikon="⏰" etiket="Takip tarihi" deger={secili.sonraki_tarih} salt={!duzenleyebilir}
                    tur="date" onKaydet={v => alanKaydet("sonraki_tarih", v)} />
                </div>

                {/* Müşterinin istekleri */}
                <div style={{ marginBottom: 20 }}>
                  <div style={bolumBaslik}>Müşterinin istekleri</div>
                  <IsteklerAlani key={secili.id} deger={secili.istekler || ""} salt={!duzenleyebilir}
                    adlar={adlar} ctx={mdCtx} onKaydet={v => alanKaydet("istekler", v || null)} />
                </div>

                {/* Not gövdesi */}
                <div style={{ marginBottom: 24 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <div style={{ ...bolumBaslik, marginBottom: 0 }}>Not</div>
                    {duzenleyebilir && (
                      <div style={{ marginLeft: "auto", display: "flex", background: "#f1f5f9", borderRadius: 7, padding: 2 }}>
                        {[["okuma", "Okuma"], ["duzenle", "Düzenleme"]].map(([k, l]) => (
                          <button key={k} onClick={() => { if (k === "okuma") { bekleyeniYaz(); setMod(k); } else duzenlemeyeGec(); }}
                            style={{ border: "none", padding: "3px 10px", borderRadius: 5, cursor: "pointer", fontSize: 11.5,
                              fontWeight: mod === k ? 650 : 500, background: mod === k ? "#fff" : "transparent",
                              color: mod === k ? MOR : T.renk.metinSoluk }}>{l}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  {mod === "duzenle" && duzenleyebilir ? (
                    <NotDuzenleyici deger={taslak} onDegis={taslakDegis} adlar={adlar} otomatikOdak
                      yer="Markdown yazın… [[Ad]] ile başka bir adaya bağlantı, #etiket ile gruplama, - [ ] ile görev." />
                  ) : (
                    <div onDoubleClick={duzenlemeyeGec}
                      title={duzenleyebilir ? "Düzenlemek için çift tıklayın" : undefined}
                      style={{ minHeight: 60, cursor: duzenleyebilir ? "text" : "default" }}>
                      <Markdown metin={secili.icerik} ctx={mdCtx}
                        bosMetin={duzenleyebilir ? "Boş not — düzenlemek için çift tıklayın." : "Not yok."} />
                    </div>
                  )}
                </div>

                {/* Görüşme günlüğü */}
                <div>
                  <div style={bolumBaslik}>Görüşme kayıtları
                    <span style={{ fontWeight: 600, color: T.renk.metinPasif, marginLeft: 6 }}>{(notMap[secili.id] || []).length}</span>
                  </div>
                  {ekleyebilir && (
                    <div style={{ marginBottom: 14 }}>
                      <GorusmeGirisi key={secili.id} tipler={GORUSME_TIP} adlar={adlar} varsayilanTarih={bugun()}
                        onEkle={gorusmeEkle} />
                    </div>
                  )}
                  {(notMap[secili.id] || []).length === 0 && (
                    <div style={{ fontSize: 13, color: T.renk.metinPasif, padding: "6px 2px" }}>Henüz görüşme kaydı yok.</div>
                  )}
                  <div style={{ position: "relative", paddingLeft: 22 }}>
                    {(notMap[secili.id] || []).length > 0 && (
                      <div style={{ position: "absolute", left: 7, top: 6, bottom: 6, width: 2, background: T.renk.cizgi }} />
                    )}
                    {(notMap[secili.id] || []).map(n => (
                      <div key={n.id} style={{ position: "relative", marginBottom: 14 }}>
                        <span style={{ position: "absolute", left: -22, top: 1, width: 16, height: 16, borderRadius: "50%",
                          background: n.tip === "not" ? "#f1f5f9" : MOR_ACIK, color: n.tip === "not" ? T.renk.metinPasif : MOR,
                          display: "grid", placeItems: "center", fontSize: 9.5, border: "2px solid #fff" }}>{TIP_IKON[n.tip]}</span>
                        <div style={{ fontSize: 12, color: T.renk.metinPasif, marginBottom: 3, display: "flex", gap: 8 }}>
                          <b style={{ color: T.renk.metinSoluk }}>{fmtTarih(n.tarih)}</b>
                          <span>{TIP_AD[n.tip]}</span>
                          {n.yazan_id && kulMap[n.yazan_id] && <span>· {kulMap[n.yazan_id].ad_soyad}</span>}
                          {silebilir && <button onClick={() => gorusmeSil(n)} title="Kaydı sil"
                            style={{ marginLeft: "auto", border: "none", background: "none", cursor: "pointer",
                              color: T.renk.metinPasif, fontSize: 12 }}>×</button>}
                        </div>
                        <div style={{ background: "#fafafa", border: `1px solid ${T.renk.cizgi}`, borderRadius: 8,
                          padding: "8px 12px" }}>
                          <Markdown metin={n.icerik} ctx={{ ...mdCtx, onGorev: undefined }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── SAĞ: bağlantılar ── */}
        {gorunum === "not" && (
          <div style={{ ...panelStil, overflowY: "auto" }}>
            {!secili ? (
              <div style={{ padding: 16, fontSize: 12.5, color: T.renk.metinPasif, lineHeight: 1.7 }}>
                Bir not açtığınızda geri bağlantılar, giden bağlantılar ve yerel ilişki grafiği burada görünür.
              </div>
            ) : (
              <>
                <PanelBolum baslik="Yerel grafik">
                  <Graf dugumler={yerelGraf.dugumler} kenarlar={yerelGraf.kenarlar} seciliId={secili.id}
                    onSec={grafSec} yukseklik={210} etiketler="hep"
                    bosMesaj="Bağlantı yok — notta [[Ad]] yazın" />
                </PanelBolum>
                <PanelBolum baslik="Geri bağlantılar" sayi={geriBaglantilar.length}>
                  {!geriBaglantilar.length && <div style={bosSatir}>Bu nota bağlantı veren not yok.</div>}
                  {geriBaglantilar.map(({ l, alinti }) => (
                    <div key={l.id} onClick={() => ac(l.id)} style={{ padding: "7px 9px", borderRadius: 7,
                      cursor: "pointer", marginBottom: 4, background: "#fafafa", border: `1px solid ${T.renk.cizgi}` }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: MOR }}>{l.ad}</div>
                      {alinti && <div style={{ fontSize: 11.5, color: T.renk.metinSoluk, marginTop: 2, lineHeight: 1.5 }}>{alinti}</div>}
                    </div>
                  ))}
                </PanelBolum>
                <PanelBolum baslik="Giden bağlantılar" sayi={(graf.giden[secili.id] || []).length}>
                  {!(graf.giden[secili.id] || []).length && <div style={bosSatir}>Bu notta [[bağlantı]] yok.</div>}
                  {(graf.giden[secili.id] || []).map(h => {
                    const var_ = adMap[h.anahtar];
                    return (
                      <div key={h.anahtar} onClick={() => baglantiyaGit(h.ad)}
                        style={{ padding: "5px 8px", fontSize: 13, cursor: "pointer", borderRadius: 6,
                          color: MOR, opacity: var_ ? 1 : .6, display: "flex", gap: 6, alignItems: "center" }}>
                        <span style={{ fontSize: 11 }}>↗</span>
                        <span style={{ flex: 1 }}>{h.ad}</span>
                        {!var_ && <span style={{ fontSize: 11, color: T.renk.metinPasif }}>oluştur</span>}
                      </div>
                    );
                  })}
                </PanelBolum>
                <PanelBolum baslik="Etiketler" sayi={(graf.etk[secili.id] || []).length}>
                  {!(graf.etk[secili.id] || []).length && <div style={bosSatir}>Notta #etiket yok.</div>}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {(graf.etk[secili.id] || []).map(e => (
                      <button key={e} onClick={() => { setEtiket(e); setFiltre("hepsi"); }}
                        style={{ border: "none", cursor: "pointer", padding: "2px 8px", borderRadius: 999,
                          fontSize: 11.5, background: MOR_ACIK, color: MOR, fontWeight: 550 }}>#{e}</button>
                    ))}
                  </div>
                </PanelBolum>
                <PanelBolum baslik="Bilgi" acikBaslangic={false}>
                  <div style={{ fontSize: 12, color: T.renk.metinSoluk, lineHeight: 1.8 }}>
                    <div>Oluşturan: {kulMap[secili.created_by]?.ad_soyad || "—"}</div>
                    <div>Oluşturma: {fmtTarih(secili.created_at)}</div>
                    <div>Son değişiklik: {fmtTarih(secili.updated_at)}</div>
                  </div>
                </PanelBolum>
              </>
            )}
          </div>
        )}
      </div>

      {/* ── YENİ ADAY ── */}
      <Modal acik={!!yeniForm} onKapat={() => setYeniForm(null)} genislik={620} baslik="Yeni aday"
        aciklama="Potansiyel müşteri. Not sayfası şablonla açılır; ayrıntıları sonra ekleyebilirsiniz."
        altBar={<>
          <Btn onClick={() => setYeniForm(null)}>Vazgeç</Btn>
          <Btn tur="birincil" onClick={yeniKaydet} disabled={bekle || !yeniForm?.ad?.trim()}>
            {bekle ? "Oluşturuluyor…" : "Oluştur ve aç"}</Btn>
        </>}>
        {yeniForm && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Alan etiket="Firma / kişi adı" zorunlu
              hata={yeniForm.ad.trim() && adMap[anahtar(yeniForm.ad)] ? "Bu adla bir kayıt var — oluştururken o kayıt açılır." : null}>
              <Giris value={yeniForm.ad} autoFocus placeholder="Örn. Akar Makine"
                onChange={e => setYeniForm(f => ({ ...f, ad: e.target.value }))} />
            </Alan>
            <Satir>
              <Alan etiket="Yetkili"><Giris value={yeniForm.yetkili}
                onChange={e => setYeniForm(f => ({ ...f, yetkili: e.target.value }))} /></Alan>
              <Alan etiket="Telefon"><Giris value={yeniForm.telefon}
                onChange={e => setYeniForm(f => ({ ...f, telefon: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              <Alan etiket="E-posta"><Giris type="email" value={yeniForm.email}
                onChange={e => setYeniForm(f => ({ ...f, email: e.target.value }))} /></Alan>
              <Alan etiket="İl"><Giris value={yeniForm.il}
                onChange={e => setYeniForm(f => ({ ...f, il: e.target.value }))} /></Alan>
            </Satir>
            <Alan etiket="Müşterinin istekleri" ipucu="Ne istiyor? Hangi iş, hangi kapsam, ne zaman?">
              <Metin value={yeniForm.istekler} satir={3}
                onChange={e => setYeniForm(f => ({ ...f, istekler: e.target.value }))} />
            </Alan>
          </div>
        )}
      </Modal>

      {/* ── OLUMLU → CARİ ── */}
      <Modal acik={!!olumlu} onKapat={() => setOlumlu(null)} genislik={560} baslik="Olumlu — Cari'ye aktar"
        aciklama={secili?.ad}
        altBar={<>
          <Btn onClick={() => setOlumlu(null)}>Vazgeç</Btn>
          <Btn tur="basari" onClick={cariyeAktar} disabled={bekle}>{bekle ? "Aktarılıyor…" : "Cari kartını aç"}</Btn>
        </>}>
        {olumlu && secili && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13.5 }}>
            <p style={{ margin: 0, color: T.renk.metinSoluk, lineHeight: 1.7 }}>
              Cari sayfasında <b>Müşteriler</b> bölümüne şu bilgilerle bir kart açılır. Aynı unvanlı bir cari
              zaten varsa yenisi açılmaz, mevcut karta bağlanır. Notlar ve görüşme kayıtları burada kalır;
              Cari kartından "Notları aç" ile ulaşılır.
            </p>
            <div style={{ background: "#f8fafc", borderRadius: 9, padding: "10px 14px" }}>
              {[["Unvan", secili.ad], ["İlgili kişi", secili.yetkili], ["Telefon", secili.telefon],
                ["E-posta", secili.email], ["İl", secili.il], ["İstekler", secili.istekler]].map(([a, d]) => (
                <div key={a} style={{ display: "flex", gap: 12, padding: "4px 0", fontSize: 13 }}>
                  <span style={{ width: 90, color: T.renk.metinPasif, flexShrink: 0 }}>{a}</span>
                  <span style={{ fontWeight: 550, whiteSpace: "pre-wrap" }}>{d || "—"}</span>
                </div>
              ))}
            </div>
            <Alan etiket="Cari kodu" ipucu="Boş bırakılırsa otomatik verilir (CAR-YYYY-NNNN).">
              <Giris value={olumlu.kod} onChange={e => setOlumlu(o => ({ ...o, kod: e.target.value }))} />
            </Alan>
          </div>
        )}
      </Modal>

      {/* ── OLUMSUZ ── */}
      <Modal acik={!!olumsuz} onKapat={() => setOlumsuz(null)} genislik={500} baslik="Olumsuz olarak işaretle"
        aciklama="Kayıt silinmez; potansiyel listesinde kalır, ileride tekrar değerlendirilebilir."
        altBar={<>
          <Btn onClick={() => setOlumsuz(null)}>Vazgeç</Btn>
          <Btn tur="tehlike" onClick={olumsuzKaydet}>Olumsuz olarak kaydet</Btn>
        </>}>
        {olumsuz && (
          <Alan etiket="Neden? (isteğe bağlı)" ipucu="Örn. bütçe yok, rakibi seçti, ihtiyaç ertelendi">
            <Metin value={olumsuz.not} satir={3} autoFocus
              onChange={e => setOlumsuz(o => ({ ...o, not: e.target.value }))} />
          </Alan>
        )}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike onHayir={() => setSil(null)} onEvet={sil}
        baslik="Aday silinsin mi?"
        mesaj={silinecek?.company_id
          ? `"${silinecek?.ad}" ve tüm görüşme kayıtları silinecek. Açılmış olan Cari kartı silinmez.`
          : `"${silinecek?.ad}" ve tüm görüşme kayıtları kalıcı olarak silinecek. Olumsuz adayları silmek yerine "Olumsuz" işaretleyip saklamanız önerilir.`} />

      <HizliGecis acik={hizli} onKapat={() => setHizli(false)}
        ogeler={adaylar.map(l => ({ id: l.id, ad: l.ad, alt: [l.il, durumAdi(l)].filter(Boolean).join(" · ") }))}
        onSec={o => { setHizli(false); setFiltre("hepsi"); ac(o.id); }}
        onYeni={ekleyebilir ? async ad => { setHizli(false); await adayOlustur({ ad }); } : undefined} />
    </>
  );
}

// ── Küçük yardımcı bileşenler (input içermeyenler) ──────────────────────────
const kbd = { fontSize: 11, padding: "1px 5px", border: `1px solid ${T.renk.cizgiKoyu}`, borderRadius: 4, background: "#fff" };
const bolumBaslik = { fontSize: 11, fontWeight: 700, letterSpacing: ".09em", textTransform: "uppercase",
  color: T.renk.metinPasif, marginBottom: 8 };
const bosSatir = { fontSize: 12.5, color: T.renk.metinPasif, padding: "2px 0 4px" };

function SonucBtn({ aktif, renk, children, ...p }) {
  return (
    <button {...p} style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12.5, fontWeight: aktif ? 650 : 550,
      border: `1px solid ${aktif ? renk : T.renk.cizgiKoyu}`, background: aktif ? renk : "#fff",
      color: aktif ? "#fff" : renk, cursor: p.disabled ? "default" : "pointer",
      opacity: p.disabled && !aktif ? .45 : 1 }}>{children}</button>
  );
}
