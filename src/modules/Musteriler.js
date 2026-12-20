// ─────────────────────────────────────────────────────────────────────────────
// MÜŞTERİLER & POTANSİYEL MÜŞTERİLER — tek sayfada satış hunisi.
//
// Pano   : potansiyeller aşama sütunlarında (Yeni → Görüşüldü → Teklif → Pazarlık).
//          Kart: tahmini değer, sonraki adım + tarih, son temas; sürükle-bırak.
// Liste  : müşteriler (Cari'deki kartlar) ve potansiyeller birlikte.
// Görüşme: satışçının ekranı (Gorusme.js) — firma + bağlı teknik bilgiler + not.
// Notlar : Obsidian benzeri not kasası (Takip.js) — görüşme günlüğü, [[bağlantı]].
//
// Kazanıldı → lead_cariye_aktar() Cari'de müşteri kartı açar, ardından proje
// açmak tek tık. Kaybedildi → silinmez, kayıp nedeniyle saklanır.
// Sil: potansiyel (crm.sil) notlarıyla; müşteri (cari.sil) Cari kartıyla birlikte.
// Projesi / faturası olan müşteri silinemez (FK) → "listeden kaldır" (aktif=false).
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, logAudit } from "../services/api";
import { T, CUR_SEMBOL } from "../ui/theme";
import { Baslik, Btn, Olcum, Tablo, Rozet, Modal, Alan, Giris, Secim, Satir, Arama, Sekmeler,
         OnayModal, fmtPara, fmtTarih, parseSayi, bugun, eslesir } from "../ui/kit";
import Takip from "./Takip";
import Gorusme from "./Gorusme";
import { firmaBaglantilari, TABLO_YOK } from "./bilgiBag";

export const ASAMALAR = [
  ["yeni", "Yeni", T.renk.metinSoluk], ["gorusuldu", "Görüşüldü", T.renk.bilgi],
  ["teklif", "Teklif verildi", T.renk.marka], ["pazarlik", "Pazarlık", T.renk.uyari],
];
const ASAMA_AD = Object.fromEntries(ASAMALAR.map(([k, a]) => [k, a]));
const KAYNAKLAR = [["referans", "Referans"], ["fuar", "Fuar"], ["web", "Web sitesi"],
  ["soguk_arama", "Soğuk arama"], ["sosyal_medya", "Sosyal medya"], ["mevcut_musteri", "Mevcut müşteri"], ["diger", "Diğer"]];
const KAYIP_NEDENLERI = ["Fiyat yüksek bulundu", "Rakibe gitti", "Proje iptal / ertelendi",
  "Teknik olarak uygun değil", "Termin tutmadı", "Yanıt vermedi", "Diğer"];
const BAYAT_GUN = 14;
const PARALAR = [["TRY", "₺ TL"], ["EUR", "€ EUR"], ["USD", "$ USD"]];

const BOS = { ad: "", yetkili: "", telefon: "", email: "", il: "", kaynak: "", asama: "yeni",
  tahmini_deger: "", cur: "TRY", sonraki_adim: "", sonraki_tarih: "" };

const gunOnce = t => (t ? Math.floor((new Date(bugun()) - new Date(t)) / 86400000) : null);
const aktifMi = l => !l.company_id && l.sonuc === "potansiyel";

export default function Musteriler(props) {
  const { profil, yetkiVar, goster, git, param } = props;
  const [sekme, setSekme] = useState("pano");
  const [adaylar, setAdaylar] = useState([]);
  const [musteriler, setMusteriler] = useState([]);
  const [projeSay, setProjeSay] = useState({});
  const [yuk, setYuk] = useState(true);
  const [ara, setAra] = useState("");
  const [form, setForm] = useState(null);
  const [kayip, setKayip] = useState(null);     // { lead, neden, not }
  const [kazandi, setKazandi] = useState(null); // aktarılan lead + company id
  const [notParam, setNotParam] = useState(null);
  const [surukle, setSurukle] = useState(null);
  const [bekle, setBekle] = useState(false);
  const [silinecek, setSilinecek] = useState(null);
  const [baglar, setBaglar] = useState([]);          // teknik bilgi bağlantıları
  const [bagHazir, setBagHazir] = useState(true);
  const [gorusmeHedef, setGorusmeHedef] = useState(""); // { tur: "musteri"|"potansiyel", ad, lead, c, bagli }

  const ekleyebilir = yetkiVar("crm", "ekle");
  const duzenleyebilir = yetkiVar("crm", "duzenle");
  const aktarabilir = duzenleyebilir && yetkiVar("cari", "ekle");
  const leadSilebilir = yetkiVar("crm", "sil");
  const cariSilebilir = yetkiVar("cari", "sil");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const bagP = yetkiVar("crm") ? api.list("bilgi_baglantilari", { select: "id,makale_id,lead_id,company_id,notu", limit: 10000 })
        .then(x => { setBagHazir(true); return x; })
        .catch(e => { if (TABLO_YOK.test(e.message)) setBagHazir(false); return []; }) : Promise.resolve([]);
      const [l, c, p, bg] = await Promise.all([
        api.list("leads", { select: "id,ad,yetkili,telefon,email,il,kaynak,asama,tahmini_deger,cur,son_gorusme,sonraki_adim,sonraki_tarih,sonuc,sonuc_notu,company_id,updated_at,created_at", order: "updated_at.desc", limit: 3000 }),
        yetkiVar("cari") ? api.list("companies", { select: "id,kod,unvan,il,ilgili_kisi,telefon,email,tip,created_at",
          in: { tip: ["musteri", "her_ikisi"] }, eq: { aktif: true }, order: "unvan.asc", limit: 3000 }).catch(() => []) : [],
        yetkiVar("proje") ? api.list("projects", { select: "musteri_id,durum", limit: 3000 }).catch(() => []) : [],
        bagP,
      ]);
      setAdaylar(l); setMusteriler(c); setBaglar(bg);
      const ps = {}; p.forEach(x => { if (x.musteri_id) (ps[x.musteri_id] ||= { toplam: 0, aktif: 0 }).toplam++;
        if (x.musteri_id && ["devam", "beklemede", "onay_bekliyor"].includes(x.durum)) ps[x.musteri_id].aktif++; });
      setProjeSay(ps);
    } catch (e) { goster("Müşteri verisi yüklenemedi: " + e.message, "hata"); }
    finally { setYuk(false); }
  }, [goster, yetkiVar]);

  useEffect(() => { yukle(); }, [yukle]);
  // Başka sayfadan belirli bir adayın notuna gelindiyse
  useEffect(() => {
    if (param?.leadId) { setNotParam({ leadId: param.leadId }); setSekme("notlar"); }
    if (param?.yeniAday) setForm({ ...BOS });
    if (param?.gorusmeLeadId) { setGorusmeHedef(`l:${param.gorusmeLeadId}`); setSekme("gorusme"); }
  }, [param]);

  const aktifler = useMemo(() => adaylar.filter(aktifMi).filter(l =>
    !ara || eslesir(`${l.ad} ${l.yetkili || ""} ${l.il || ""} ${l.sonraki_adim || ""}`, ara)), [adaylar, ara]);

  const ozet = useMemo(() => {
    const a = adaylar.filter(aktifMi);
    const deger = {};
    a.forEach(l => { if (l.tahmini_deger) deger[l.cur || "TRY"] = (deger[l.cur || "TRY"] || 0) + Number(l.tahmini_deger); });
    return {
      musteri: musteriler.length, potansiyel: a.length, deger,
      geciken: a.filter(l => l.sonraki_tarih && l.sonraki_tarih < bugun()).length,
      adimsiz: a.filter(l => !l.sonraki_tarih).length,
      bayat: a.filter(l => (gunOnce(l.son_gorusme || l.created_at?.slice(0, 10)) ?? 0) >= BAYAT_GUN).length,
      kazanilan: adaylar.filter(l => l.company_id || l.sonuc === "olumlu").length,
      kaybedilen: adaylar.filter(l => !l.company_id && l.sonuc === "olumsuz").length,
    };
  }, [adaylar, musteriler]);

  // ── İşlemler ──────────────────────────────────────────────────────────────
  async function asamaDegis(l, asama) {
    if (!duzenleyebilir || l.asama === asama) return;
    setAdaylar(x => x.map(y => (y.id === l.id ? { ...y, asama } : y)));
    try { await api.update("leads", l.id, { asama, updated_at: new Date().toISOString() }); }
    catch (e) { goster("Aşama değişmedi: " + e.message, "hata"); yukle(); }
  }

  async function kaydet() {
    if (!form.ad.trim()) { goster("Firma / kişi adı zorunlu", "hata"); return; }
    setBekle(true);
    const govde = {
      ad: form.ad.trim(), yetkili: form.yetkili || null, telefon: form.telefon || null, email: form.email || null,
      il: form.il || null, kaynak: form.kaynak || null, asama: form.asama,
      tahmini_deger: form.tahmini_deger === "" ? null : parseSayi(form.tahmini_deger), cur: form.cur || "TRY",
      sonraki_adim: form.sonraki_adim || null, sonraki_tarih: form.sonraki_tarih || null,
      updated_at: new Date().toISOString(),
    };
    try {
      if (form.id) await api.update("leads", form.id, govde);
      else await api.insert("leads", { ...govde, created_by: profil?.id || null, sorumlu_id: profil?.id || null });
      setForm(null); await yukle();
    } catch (e) {
      goster(/duplicate|unique|benzersiz|zaten/i.test(e.message) ? "Bu adla bir kayıt zaten var." : "Kaydedilemedi: " + e.message, "hata");
    } finally { setBekle(false); }
  }

  async function cariyeAktar(l) {
    setBekle(true);
    try {
      const cid = await api.rpc("lead_cariye_aktar", { p_lead_id: l.id, p_kod: null });
      logAudit({ tablo: "leads", kayit_id: l.id, islem: "update", aciklama: `kazanıldı → cari #${cid}` });
      setKazandi({ lead: l, companyId: cid });
      await yukle();
    } catch (e) { goster("Cari'ye aktarılamadı: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function kayipKaydet() {
    const not = [kayip.neden, kayip.not?.trim()].filter(Boolean).join(" — ");
    try {
      await api.update("leads", kayip.lead.id, { sonuc: "olumsuz", sonuc_notu: not || null, updated_at: new Date().toISOString() });
      logAudit({ tablo: "leads", kayit_id: kayip.lead.id, islem: "update", aciklama: `kaybedildi: ${not || "—"}` });
      setKayip(null); await yukle();
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
  }

  async function geriAl(l) {
    try { await api.update("leads", l.id, { sonuc: "potansiyel", updated_at: new Date().toISOString() }); await yukle(); }
    catch (e) { goster(e.message, "hata"); }
  }

  // RLS izin vermezse PostgREST DELETE'i hatasız 0 satırla döner → kaydın gerçekten gittiğini doğrula.
  async function gercektenSil(tablo, id) {
    await api.remove(tablo, id);
    const kalan = await api.list(tablo, { select: "id", eq: { id }, limit: 1 }).catch(() => []);
    if (kalan.length) throw new Error("Silme yetkin yok (rol izinlerine bak).");
  }

  async function sil() {
    const s = silinecek; setSilinecek(null); setBekle(true);
    try {
      if (s.tur === "musteri") {
        if (s.bagli) {
          await api.update("companies", s.c.id, { aktif: false });
          logAudit({ tablo: "companies", kayit_id: s.c.id, islem: "update", aciklama: `listeden kaldırıldı: ${s.ad}` });
          goster(`${s.ad} listeden kaldırıldı (projesi/hareketi olduğu için kart arşivde saklanıyor).`);
        } else {
          await gercektenSil("companies", s.c.id);
          if (s.lead && leadSilebilir) await gercektenSil("leads", s.lead.id).catch(() => {});
          logAudit({ tablo: "companies", kayit_id: s.c.id, islem: "delete", aciklama: `silindi: ${s.ad}` });
          goster(`${s.ad} silindi.`);
        }
      } else {
        await gercektenSil("leads", s.lead.id);
        logAudit({ tablo: "leads", kayit_id: s.lead.id, islem: "delete", aciklama: `silindi: ${s.ad}` });
        goster(`${s.ad} silindi.`);
      }
      setForm(null); await yukle();
    } catch (e) {
      if (s.tur === "musteri" && /23503|foreign|ilişkili/i.test(e.message)) {
        // Faturası / hareketi var: veri kaybolmasın diye silmek yerine listeden kaldır.
        try {
          await api.update("companies", s.c.id, { aktif: false });
          goster(`${s.ad} muhasebe kayıtları olduğu için silinmedi, listeden kaldırıldı.`);
          await yukle();
        } catch (e2) { goster("Silinemedi: " + e2.message, "hata"); }
      } else goster("Silinemedi: " + e.message, "hata");
    } finally { setBekle(false); }
  }

  const silSor = r => {
    if (r.tur === "musteri") setSilinecek({ tur: "musteri", ad: r.ad, c: r.c, lead: r.lead, bagli: !!r.proje?.toplam });
    else setSilinecek({ tur: "potansiyel", ad: r.ad || r.lead.ad, lead: r.lead });
  };
  const silebilirMi = r => (r.tur === "musteri" ? cariSilebilir : leadSilebilir);

  const gorusmeAc = l => { setGorusmeHedef(`l:${l.id}`); setSekme("gorusme"); };
  const notAc = id => { setNotParam({ leadId: id, t: Date.now() }); setSekme("notlar"); };
  const gorevEkle = l => git?.("yapilacaklar", { yeni: { baslik: l.sonraki_adim || `${l.ad} ile görüş`, lead_id: l.id,
    kategori: "musteri", son_tarih: l.sonraki_tarih || bugun() } });

  // ── Liste görünümü verisi ─────────────────────────────────────────────────
  const listeVeri = useMemo(() => {
    const m = musteriler.map(c => ({ anahtar: "c" + c.id, tur: "musteri", ad: c.unvan, kisi: c.ilgili_kisi, il: c.il,
      telefon: c.telefon, email: c.email, c, proje: projeSay[c.id],
      lead: adaylar.find(l => l.company_id === c.id) }));
    const p = adaylar.filter(l => !l.company_id).map(l => ({ anahtar: "l" + l.id, tur: l.sonuc === "olumsuz" ? "kayip" : "potansiyel",
      ad: l.ad, kisi: l.yetkili, il: l.il, telefon: l.telefon, email: l.email, lead: l }));
    return [...m, ...p].filter(r => !ara || eslesir(`${r.ad} ${r.kisi || ""} ${r.il || ""} ${r.email || ""}`, ara))
      .sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  }, [musteriler, adaylar, projeSay, ara]);

  const degerMetni = Object.entries(ozet.deger).map(([c, v]) => fmtPara(v, c, 0)).join(" + ") || "—";

  return (
    <>
      <Baslik ust="Satış" aciklama="Müşterilerin ve potansiyel müşterilerin tek ekranda — iş alınca Cari'ye tek tıkla aktarılır"
        sag={<>
          {sekme !== "notlar" && sekme !== "gorusme" && <Arama deger={ara} onDegisim={setAra} yer="Firma, kişi, şehir…" genislik={230} />}
          {ekleyebilir && <Btn tur="birincil" onClick={() => setForm({ ...BOS })}>+ Potansiyel müşteri</Btn>}
        </>}>
        Müşteriler
      </Baslik>

      <div style={{ display: "grid", gap: 12, marginBottom: 16, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        <Olcum etiket="Müşteri" deger={ozet.musteri} ikon="◉" alt="Cari'deki müşteri kartları" />
        <Olcum etiket="Potansiyel" deger={ozet.potansiyel} ikon="◎" renk={T.renk.mor} zemin={T.renk.morAcik}
          alt={`${ozet.kazanilan} kazanıldı · ${ozet.kaybedilen} kaybedildi`} />
        <Olcum etiket="Açık fırsat değeri" deger={fmtPara(ozet.deger.TRY || 0, "TRY", 0)} ikon="₺" renk={T.renk.basari} zemin={T.renk.basariAcik}
          alt={Object.keys(ozet.deger).some(c => c !== "TRY") ? "+ " + degerMetni.split(" + ").filter(x => !x.endsWith("₺")).join(" + ") : "tahmini toplam"} />
        <Olcum etiket="Takip gerekiyor" deger={ozet.geciken + ozet.adimsiz} ikon="⚠"
          renk={ozet.geciken ? T.renk.hata : ozet.adimsiz ? T.renk.uyari : T.renk.basari}
          zemin={ozet.geciken ? T.renk.hataAcik : ozet.adimsiz ? T.renk.uyariAcik : T.renk.basariAcik}
          alt={`${ozet.geciken} gecikmiş · ${ozet.adimsiz} adımsız · ${ozet.bayat} sessiz`} />
      </div>

      <Sekmeler aktif={sekme} onDegisim={setSekme} sekmeler={[
        { anahtar: "pano", baslik: "Satış panosu", sayi: ozet.potansiyel },
        { anahtar: "gorusme", baslik: "☎ Görüşme ekranı" },
        { anahtar: "liste", baslik: "Tüm liste", sayi: listeVeri.length },
        { anahtar: "notlar", baslik: "Notlar ve görüşmeler" },
      ]} />

      {sekme === "pano" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(230px, 1fr))", gap: 12, overflowX: "auto", paddingBottom: 6 }}>
          {ASAMALAR.map(([k, ad, renk]) => {
            const kartlar = aktifler.filter(l => (l.asama || "yeni") === k);
            const toplam = {}; kartlar.forEach(l => { if (l.tahmini_deger) toplam[l.cur || "TRY"] = (toplam[l.cur || "TRY"] || 0) + Number(l.tahmini_deger); });
            return (
              <div key={k} onDragOver={e => e.preventDefault()}
                onDrop={() => { if (surukle) asamaDegis(surukle, k); setSurukle(null); }}
                style={{ background: "#f0eee8", borderRadius: T.r.lg, padding: 10, minHeight: 300 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "2px 4px 10px" }}>
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: renk }} />
                  <b style={{ fontSize: T.yazi.md }}>{ad}</b>
                  <span style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif }}>{kartlar.length}</span>
                  <span style={{ marginLeft: "auto", fontSize: T.yazi.xs, color: T.renk.metinSoluk, fontWeight: 600 }}>
                    {Object.entries(toplam).map(([c, v]) => `${Math.round(v).toLocaleString("tr-TR")} ${CUR_SEMBOL[c] || c}`).join(" + ")}
                  </span>
                </div>
                {yuk ? <div style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif, padding: 8 }}>Yükleniyor…</div>
                  : kartlar.map(l => <FirsatKarti key={l.id} l={l} duzenleyebilir={duzenleyebilir} aktarabilir={aktarabilir}
                    onSurukle={() => setSurukle(l)} onAc={() => notAc(l.id)} onDuzenle={() => setForm({ ...BOS, ...l,
                      tahmini_deger: l.tahmini_deger ?? "", sonraki_tarih: l.sonraki_tarih || "" })}
                    onKazandi={() => cariyeAktar(l)} onKayip={() => setKayip({ lead: l, neden: "", not: "" })}
                    onGorev={() => gorevEkle(l)} bekle={bekle}
                    bilgiSay={firmaBaglantilari(baglar, l.id, l.company_id).length} onGorusme={() => gorusmeAc(l)} />)}
                {!yuk && !kartlar.length && <div style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif, padding: "18px 6px", textAlign: "center" }}>
                  {k === "yeni" && ekleyebilir ? "Yeni potansiyel müşteri ekle ya da kartları buraya sürükle" : "Kart yok"}</div>}
              </div>
            );
          })}
        </div>
      )}

      {sekme === "liste" && (
        <Tablo yukleniyor={yuk} veri={listeVeri} anahtarAl={r => r.anahtar} bosMesaj="Kayıt yok"
          onSatirTikla={r => (r.lead ? notAc(r.lead.id) : git?.("cariler"))}
          sutunlar={[
            { anahtar: "ad", baslik: "Firma / kişi", render: r => (
              <div><div style={{ fontWeight: 600 }}>{r.ad}</div>
                <div style={{ fontSize: 11.5, color: T.renk.metinPasif }}>{[r.kisi, r.il].filter(Boolean).join(" · ") || "—"}</div></div>) },
            { anahtar: "tur", baslik: "Durum", genislik: 130, render: r => r.tur === "musteri"
              ? <Rozet renk={T.renk.basari} zemin={T.renk.basariAcik}>Müşteri</Rozet>
              : r.tur === "kayip" ? <Rozet renk={T.renk.hata} zemin={T.renk.hataAcik}>Kaybedildi</Rozet>
              : <Rozet renk={T.renk.mor} zemin={T.renk.morAcik}>{ASAMA_AD[r.lead.asama] || "Potansiyel"}</Rozet> },
            { anahtar: "iletisim", baslik: "İletişim", render: r => (
              <div style={{ fontSize: 12.5 }}>{r.telefon || ""}{r.telefon && r.email ? " · " : ""}{r.email || ""}{!r.telefon && !r.email && "—"}</div>) },
            { anahtar: "adim", baslik: "Sonraki adım", render: r => {
              if (r.tur !== "potansiyel") return r.tur === "kayip" ? <span style={{ fontSize: 12, color: T.renk.metinPasif }}>{r.lead.sonuc_notu || "—"}</span>
                : <span style={{ fontSize: 12.5 }}>{r.proje ? `${r.proje.toplam} proje${r.proje.aktif ? ` · ${r.proje.aktif} aktif` : ""}` : "—"}</span>;
              const gec = r.lead.sonraki_tarih && r.lead.sonraki_tarih < bugun();
              return <div style={{ fontSize: 12.5 }}>{r.lead.sonraki_adim || <i style={{ color: T.renk.uyari }}>adım yok</i>}
                {r.lead.sonraki_tarih && <span style={{ color: gec ? T.renk.hata : T.renk.metinPasif, fontWeight: gec ? 650 : 400 }}> · {fmtTarih(r.lead.sonraki_tarih)}</span>}</div>;
            } },
            { anahtar: "deger", baslik: "Tahmini değer", genislik: 130, hizala: "right",
              render: r => (r.lead?.tahmini_deger && r.tur === "potansiyel" ? fmtPara(r.lead.tahmini_deger, r.lead.cur || "TRY", 0) : "—") },
            { anahtar: "islem", baslik: "", genislik: 130, hizala: "right", render: r => (
              <div style={{ display: "flex", gap: 4, justifyContent: "flex-end", alignItems: "center" }}>
                {r.tur === "kayip" && duzenleyebilir
                  ? <Btn boyut="sm" tur="sessiz" onClick={e => { e.stopPropagation(); geriAl(r.lead); }}>Geri al</Btn>
                  : r.tur === "musteri" && yetkiVar("proje", "ekle")
                    ? <Btn boyut="sm" tur="sessiz" onClick={e => { e.stopPropagation(); git?.("projeler", { yeni: { musteri_id: r.c.id } }); }}>+ Proje</Btn> : null}
                {silebilirMi(r) && <button title="Sil" onClick={e => { e.stopPropagation(); silSor(r); }}
                  style={{ border: "none", background: "none", cursor: "pointer", color: T.renk.hata, fontSize: 15, padding: "2px 6px" }}>×</button>}
              </div>) },
          ]} />
      )}

      {sekme === "gorusme" && <Gorusme adaylar={adaylar} musteriler={musteriler} baglar={baglar} setBaglar={setBaglar}
        tabloHazir={bagHazir} yetkiVar={yetkiVar} goster={goster} git={git} profil={profil} baslangic={gorusmeHedef} />}

      {sekme === "notlar" && <Takip {...props} param={notParam || param} />}

      {/* Potansiyel formu */}
      <Modal acik={!!form} onKapat={() => setForm(null)} baslik={form?.id ? "Potansiyel müşteriyi düzenle" : "Yeni potansiyel müşteri"} genislik={680}
        altBar={<>
          {form?.id && leadSilebilir && <Btn tur="tehlike" style={{ marginRight: "auto" }}
            onClick={() => setSilinecek({ tur: "potansiyel", ad: form.ad, lead: form })}>Sil</Btn>}
          <Btn onClick={() => setForm(null)}>Vazgeç</Btn><Btn tur="birincil" onClick={kaydet} disabled={bekle}>Kaydet</Btn></>}>
        {form && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <Satir>
              <Alan etiket="Firma / kişi adı" zorunlu genislik="280px"><Giris autoFocus value={form.ad}
                onChange={e => setForm(f => ({ ...f, ad: e.target.value }))} /></Alan>
              <Alan etiket="Yetkili"><Giris value={form.yetkili || ""} onChange={e => setForm(f => ({ ...f, yetkili: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              <Alan etiket="Telefon"><Giris value={form.telefon || ""} onChange={e => setForm(f => ({ ...f, telefon: e.target.value }))} /></Alan>
              <Alan etiket="E-posta"><Giris type="email" value={form.email || ""} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></Alan>
              <Alan etiket="Şehir"><Giris value={form.il || ""} onChange={e => setForm(f => ({ ...f, il: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              <Alan etiket="Aşama"><Secim bos={false} value={form.asama || "yeni"} secenekler={ASAMALAR.map(([k, a]) => [k, a])}
                onChange={e => setForm(f => ({ ...f, asama: e.target.value }))} /></Alan>
              <Alan etiket="Nereden geldi"><Secim value={form.kaynak || ""} secenekler={KAYNAKLAR}
                onChange={e => setForm(f => ({ ...f, kaynak: e.target.value }))} /></Alan>
              <Alan etiket="Tahmini iş değeri"><div style={{ display: "flex", gap: 6 }}>
                <Giris value={form.tahmini_deger} inputMode="decimal" onChange={e => setForm(f => ({ ...f, tahmini_deger: e.target.value }))} />
                <Secim bos={false} value={form.cur || "TRY"} secenekler={PARALAR} style={{ width: 90 }}
                  onChange={e => setForm(f => ({ ...f, cur: e.target.value }))} /></div></Alan>
            </Satir>
            <Satir>
              <Alan etiket="Sonraki adım" genislik="300px" ipucu="Her potansiyelin tarihli bir sonraki adımı olsun">
                <Giris value={form.sonraki_adim || ""} placeholder="ör. Teklifi gönder, numune götür"
                  onChange={e => setForm(f => ({ ...f, sonraki_adim: e.target.value }))} /></Alan>
              <Alan etiket="Ne zaman"><Giris type="date" value={form.sonraki_tarih || ""}
                onChange={e => setForm(f => ({ ...f, sonraki_tarih: e.target.value }))} /></Alan>
            </Satir>
          </div>
        )}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike={!silinecek?.bagli} onHayir={() => setSilinecek(null)} onEvet={sil}
        baslik={silinecek?.bagli ? "Listeden kaldırılsın mı?" : `${silinecek?.ad || ""} silinsin mi?`}
        mesaj={!silinecek ? "" : silinecek.tur === "potansiyel"
          ? "Potansiyel müşteri, notları ve görüşme kayıtlarıyla birlikte silinir. Bağlı görevler kalır ama bağlantısı kopar. Geri alınamaz."
          : silinecek.bagli
            ? "Bu müşterinin projeleri var, o yüzden tamamen silinmez: listeden ve Cari'den kaldırılır, projeleri ve geçmişi korunur."
            : "Müşteri kartı Cari'den de silinir (adresleri, kişileri ve notlarıyla). Geri alınamaz."} />

      {/* Kaybedildi */}
      <Modal acik={!!kayip} onKapat={() => setKayip(null)} baslik="Kaybedildi olarak işaretle" genislik={480}
        aciklama="Kayıt silinmez; nedeni saklanır, ileride yeniden potansiyele alınabilir."
        altBar={<><Btn onClick={() => setKayip(null)}>Vazgeç</Btn><Btn tur="tehlike" onClick={kayipKaydet} disabled={!kayip?.neden}>Kaydet</Btn></>}>
        {kayip && (<>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            {KAYIP_NEDENLERI.map(n => (
              <button key={n} onClick={() => setKayip(k => ({ ...k, neden: n }))} style={{ padding: "6px 11px", borderRadius: T.r.tam,
                cursor: "pointer", fontSize: 12.5, border: `1px solid ${kayip.neden === n ? T.renk.hata : T.renk.cizgi}`,
                background: kayip.neden === n ? T.renk.hataAcik : "#fff", color: kayip.neden === n ? T.renk.hata : T.renk.metin }}>{n}</button>
            ))}
          </div>
          <Alan etiket="Not (isteğe bağlı)"><Giris value={kayip.not} onChange={e => setKayip(k => ({ ...k, not: e.target.value }))} /></Alan>
        </>)}
      </Modal>

      {/* Kazanıldı */}
      <Modal acik={!!kazandi} onKapat={() => setKazandi(null)} baslik="Tebrikler, iş alındı 🎉" genislik={480}
        altBar={<>
          <Btn onClick={() => setKazandi(null)}>Kapat</Btn>
          <Btn onClick={() => { setKazandi(null); git?.("cariler"); }}>Cari kartını gör</Btn>
          {yetkiVar("proje", "ekle") && <Btn tur="birincil" onClick={() => { const c = kazandi.companyId; setKazandi(null);
            git?.("projeler", { yeni: { musteri_id: c, proje_adi: kazandi.lead.ad } }); }}>Proje aç</Btn>}
        </>}>
        <p style={{ margin: 0, fontSize: T.yazi.md, color: T.renk.metinSoluk, lineHeight: 1.6 }}>
          <b>{kazandi?.lead.ad}</b> için Cari'de müşteri kartı açıldı (aynı unvanlı kart varsa ona bağlandı).
          Notları ve görüşme geçmişi korunuyor. Şimdi bu iş için bir proje açabilirsin.
        </p>
      </Modal>
    </>
  );
}

function FirsatKarti({ l, duzenleyebilir, aktarabilir, onSurukle, onAc, onDuzenle, onKazandi, onKayip, onGorev, bekle, bilgiSay, onGorusme }) {
  const gec = l.sonraki_tarih && l.sonraki_tarih < bugun();
  const sessiz = gunOnce(l.son_gorusme || l.created_at?.slice(0, 10));
  return (
    <div draggable={duzenleyebilir} onDragStart={onSurukle}
      style={{ background: "#fff", borderRadius: T.r.md, padding: "10px 11px", marginBottom: 8,
        border: `1px solid ${gec ? "#fecaca" : T.renk.cizgi}`, boxShadow: T.golge.sm, cursor: duzenleyebilir ? "grab" : "default" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
        <div onClick={onAc} style={{ flex: 1, fontWeight: 600, fontSize: T.yazi.md, cursor: "pointer" }}>{l.ad}</div>
        <button onClick={onGorusme} title={bilgiSay ? `Görüşme ekranı · ${bilgiSay} teknik bilgi bağlı` : "Görüşme ekranı"}
          style={{ border: "none", cursor: "pointer", borderRadius: T.r.tam, padding: "1px 7px", fontSize: 11, fontWeight: 700,
            background: bilgiSay ? T.renk.bakirAcik : "transparent", color: bilgiSay ? T.renk.bakir : T.renk.metinPasif }}>
          {bilgiSay ? `📘 ${bilgiSay}` : "☎"}</button>
        {duzenleyebilir && <button onClick={onDuzenle} title="Düzenle" style={{ border: "none", background: "none",
          cursor: "pointer", color: T.renk.metinPasif, fontSize: 13, padding: 0 }}>✎</button>}
      </div>
      {(l.yetkili || l.il) && <div style={{ fontSize: 11.5, color: T.renk.metinPasif }}>{[l.yetkili, l.il].filter(Boolean).join(" · ")}</div>}
      {l.tahmini_deger != null && <div style={{ fontSize: T.yazi.md, fontWeight: 650, color: T.renk.basari, marginTop: 4 }}>
        {fmtPara(l.tahmini_deger, l.cur || "TRY", 0)}</div>}
      <div style={{ fontSize: 12, marginTop: 6, color: gec ? T.renk.hata : l.sonraki_tarih ? T.renk.metinSoluk : T.renk.uyari }}>
        {l.sonraki_tarih ? <>→ {l.sonraki_adim || "Takip"} · <b>{fmtTarih(l.sonraki_tarih)}</b></> : "⚠ Sonraki adım yok"}
      </div>
      {sessiz != null && sessiz >= BAYAT_GUN && <div style={{ fontSize: 11, color: T.renk.uyari, marginTop: 3 }}>
        {sessiz} gündür temas yok</div>}
      {duzenleyebilir && (
        <div style={{ display: "flex", gap: 4, marginTop: 8, borderTop: `1px solid ${T.renk.cizgi}`, paddingTop: 7 }}>
          {aktarabilir && <MiniBtn renk={T.renk.basari} onClick={onKazandi} disabled={bekle}>✓ Kazanıldı</MiniBtn>}
          <MiniBtn renk={T.renk.hata} onClick={onKayip}>✕ Kayıp</MiniBtn>
          <MiniBtn renk={T.renk.marka} onClick={onGorev} style={{ marginLeft: "auto" }}>+ Görev</MiniBtn>
        </div>
      )}
    </div>
  );
}

function MiniBtn({ renk, children, style, ...p }) {
  return <button {...p} style={{ border: "none", background: "none", cursor: "pointer", color: renk, fontSize: 11.5,
    fontWeight: 600, padding: "2px 4px", ...style }}>{children}</button>;
}
