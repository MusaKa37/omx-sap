// ─────────────────────────────────────────────────────────────────────────────
// MALZEME KARTLARI — komponent ve malzeme ana verisi.
// Elektronik parçalar için kılıf, datasheet, yaşam döngüsü (aktif/NRND/EOL) ve
// üretici parça numarasıyla LCSC / Mouser / DigiKey / Octopart arama bağlantıları.
// Depo modülü kaldırıldı: stok, kart üzerinde tek bir sayıdır (stok_miktar).
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, logAudit } from "../services/api";
import { malzemeCakismalari, cakismaMesaji } from "./malzemeKontrol";
import { T } from "../ui/theme";
import { Kart, Baslik, Btn, Rozet, Tablo, Modal, Alan, Giris, Metin, Secim, Satir,
         Arama, Sekmeler, Olcum, OnayModal,
         fmtPara, fmtSayi, parseSayi, sayiMetni, eslesir, trLower } from "../ui/kit";

const TIPLER = [["hammadde", "Hammadde"], ["yari_mamul", "Yarı Mamul"], ["ticari_mal", "Ticari Mal"],
                ["sarf", "Sarf Malzeme"], ["hizmet", "Hizmet"], ["ekipman", "Ekipman"]];
const TIP_ETIKET = Object.fromEntries(TIPLER);
const BIRIMLER = ["Adet", "Metre", "Kg", "Lt", "Paket", "Rulo", "Takım", "Saat", "m²"].map(b => [b, b]);

const YASAM = [["aktif", "Aktif"], ["nrnd", "NRND (yeni tasarımda kullanma)"], ["eol", "EOL (üretimi bitiyor)"], ["obsolete", "Üretimi bitti"]];
const YASAM_RENK = { nrnd: [T.renk.uyari, T.renk.uyariAcik], eol: [T.renk.hata, T.renk.hataAcik], obsolete: [T.renk.hata, T.renk.hataAcik] };
const YASAM_KISA = { nrnd: "NRND", eol: "EOL", obsolete: "Bitti" };

// Üretici parça numarasıyla distribütör araması
export function aramaBaglantilari(mpn) {
  const q = encodeURIComponent(String(mpn || "").trim());
  if (!q) return [];
  return [
    ["LCSC", `https://www.lcsc.com/search?q=${q}`],
    ["Mouser", `https://www.mouser.com.tr/c/?q=${q}`],
    ["DigiKey", `https://www.digikey.com.tr/tr/products/result?keywords=${q}`],
    ["Octopart", `https://octopart.com/search?q=${q}`],
  ];
}

const BOS = {
  malzeme_kodu: "", malzeme_adi: "", aciklama: "", tip: "ticari_mal", category_id: "",
  alt_kategori: "", marka: "", uretici: "", uretici_parca_no: "", birim: "Adet", kdv: 20,
  min_stok: "", max_stok: "", kritik_stok: "", seri_takipli: false, lot_takipli: false,
  raf_kodu: "", aktif: true, kilif: "", datasheet_url: "", yasam_dongusu: "aktif", stok_miktar: "",
};

export default function Malzeme({ yetkiVar, goster, param }) {
  const [liste, setListe] = useState([]);
  const [kategoriler, setKat] = useState([]);
  const [stoklar, setStok] = useState({});
  const [fiyatlar, setFiyat] = useState({});
  const [yuk, setYuk] = useState(true);
  const [ara, setAra] = useState("");
  const [fKat, setFKat] = useState("");
  const [fAltKat, setFAltKat] = useState("");
  const [fTip, setFTip] = useState("");
  const [sekme, setSekme] = useState("aktif");
  const [form, setForm] = useState(null);
  const [kay, setKay] = useState(false);
  const [detay, setDetay] = useState(null);
  const [silinecek, setSil] = useState(null);

  const cakismalar = useMemo(() => form ? malzemeCakismalari(form, liste) : {}, [form, liste]);

  const ekleyebilir = yetkiVar("malzeme", "ekle");
  const duzenleyebilir = yetkiVar("malzeme", "duzenle");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const [m, k, f] = await Promise.all([
        api.list("materials", { order: "malzeme_kodu.asc", limit: 5000 }),
        api.list("material_categories", { order: "kod.asc", limit: 500 }).catch(() => []),
        api.list("material_suppliers", { select: "material_id,fiyat,cur,company_id,company:companies(unvan)", limit: 10000 }).catch(() => []),
      ]);
      setListe(m); setKat(k);
      const sh = {}; m.forEach(r => { sh[r.id] = Number(r.stok_miktar || 0); });
      setStok(sh);
      const fh = {};
      f.forEach(r => {
        if (r.fiyat == null) return;
        const mevcut = fh[r.material_id];
        // En düşük tedarikçi fiyatı YALNIZCA aynı para birimi içinde kıyaslanır;
        // farklı para birimlerinde ham sayı karşılaştırması (5 EUR < 100 TL) yanıltıcıydı.
        // Farklı para birimli fiyatlar varsa ilk görülen para birimi esas alınır.
        if (!mevcut) { fh[r.material_id] = r; return; }
        if ((r.cur || "TRY") === (mevcut.cur || "TRY")
            && Number(r.fiyat) < Number(mevcut.fiyat)) fh[r.material_id] = r;
      });
      setFiyat(fh);
    } catch (e) { goster("Malzeme listesi yüklenemedi: " + e.message, "hata"); }
    finally { setYuk(false); }
  }, [goster]);

  useEffect(() => { yukle(); }, [yukle]);
  // Parça Arama sayfasından "kart aç" ile gelindiyse formu doldurup aç
  useEffect(() => { if (param?.yeni) setForm({ ...BOS, ...param.yeni }); }, [param]);

  const katAgac = useMemo(() => {
    const ust = kategoriler.filter(k => !k.ust_id);
    return kategoriler.map(k => {
      const u = ust.find(x => x.id === k.ust_id);
      return [k.id, u ? `${u.ad} › ${k.ad}` : k.ad];
    });
  }, [kategoriler]);

  const katAd = id => kategoriler.find(k => k.id === id)?.ad || "—";

  const altKategoriler = useMemo(() => {
    const secenekler = new Map();
    liste.forEach(m => {
      if (fKat && String(m.category_id) !== String(fKat)) return;
      const ad = (m.alt_kategori || "").trim();
      const deger = trLower(ad);
      if (ad && !secenekler.has(deger)) secenekler.set(deger, ad);
    });
    return [...secenekler].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [liste, fKat]);

  const filtreli = useMemo(() => liste.filter(m => {
    if (sekme === "aktif" && !m.aktif) return false;
    if (sekme === "pasif" && m.aktif) return false;
    if (sekme === "kritik") {
      const st = stoklar[m.id] || 0;
      if (!(Number(m.kritik_stok) > 0 && st <= Number(m.kritik_stok))) return false;
    }
    if (fKat && String(m.category_id) !== String(fKat)) return false;
    if (fAltKat && trLower((m.alt_kategori || "").trim()) !== fAltKat) return false;
    if (fTip && m.tip !== fTip) return false;
    if (ara && !(eslesir(m.malzeme_kodu, ara) || eslesir(m.malzeme_adi, ara)
              || eslesir(m.marka, ara) || eslesir(m.uretici_parca_no, ara)
              || eslesir(m.aciklama, ara) || eslesir(m.kilif, ara))) return false;
    return true;
  }), [liste, ara, fKat, fAltKat, fTip, sekme, stoklar]);

  async function kaydet() {
    if (kay) return;
    if (!form.malzeme_kodu.trim()) return goster("Malzeme kodu zorunlu.", "hata");
    if (!form.malzeme_adi.trim()) return goster("Malzeme adı zorunlu.", "hata");
    const cakisanAlan = Object.keys(cakismalar)[0];
    if (cakisanAlan) return goster(cakismaMesaji(cakisanAlan, cakismalar[cakisanAlan]), "hata");
    setKay(true);
    try {
      const govde = {
        malzeme_kodu: form.malzeme_kodu.trim().toUpperCase(),
        malzeme_adi: form.malzeme_adi.trim(), aciklama: form.aciklama || null,
        tip: form.tip, category_id: form.category_id || null, alt_kategori: form.alt_kategori || null,
        marka: form.marka || null, uretici: form.uretici || null,
        uretici_parca_no: form.uretici_parca_no?.trim() || null, birim: form.birim,
        kdv: Number(form.kdv) || 0,
        min_stok: parseSayi(form.min_stok) || 0, max_stok: parseSayi(form.max_stok) || 0,
        kritik_stok: parseSayi(form.kritik_stok) || 0,
        raf_kodu: form.raf_kodu || null, aktif: !!form.aktif,
        kilif: form.kilif?.trim() || null, datasheet_url: form.datasheet_url?.trim() || null,
        yasam_dongusu: form.yasam_dongusu || "aktif", stok_miktar: parseSayi(form.stok_miktar) || 0,
      };
      if (form.id) {
        await api.update("materials", form.id, govde);
        logAudit({ tablo: "materials", kayit_id: form.id, islem: "update", yeni: govde });
      } else {
        const y = await api.insert("materials", govde);
        logAudit({ tablo: "materials", kayit_id: y?.id, islem: "insert", yeni: govde });
      }
      goster("Malzeme kaydedildi.", "basari");
      setForm(null); yukle();
    } catch (e) { goster(e.message, "hata"); } finally { setKay(false); }
  }

  async function sil() {
    try {
      await api.remove("materials", silinecek.id);
      goster("Malzeme silindi.", "basari"); setSil(null); yukle();
    } catch (e) { goster(e.message, "hata"); setSil(null); }
  }

  const sayilar = {
    aktif: liste.filter(m => m.aktif).length,
    pasif: liste.filter(m => !m.aktif).length,
    kritik: liste.filter(m => Number(m.kritik_stok) > 0 && (stoklar[m.id] || 0) <= Number(m.kritik_stok)).length,
  };

  return (
    <>
      <Baslik ust="Ana Veri" aciklama="Komponentler, sarf ve hizmet kalemleri — parça numarasıyla distribütörde tek tıkla ara"
        sag={ekleyebilir && <Btn tur="birincil" onClick={() => setForm({ ...BOS })} ikon="＋">Yeni Malzeme</Btn>}>
        Malzeme Kartları
      </Baslik>

      <div style={{ display: "grid", gap: 12, marginBottom: 18,
        gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
        <Olcum etiket="Aktif Kart" deger={sayilar.aktif} ikon="◇" />
        <Olcum etiket="Kritik Seviyede" deger={sayilar.kritik} ikon="⚠"
          renk={sayilar.kritik ? T.renk.hata : T.renk.basari}
          zemin={sayilar.kritik ? T.renk.hataAcik : T.renk.basariAcik} />
        <Olcum etiket="Kategori" deger={kategoriler.length} ikon="▦" renk={T.renk.mor} zemin={T.renk.morAcik} />
        <Olcum etiket="Pasif" deger={sayilar.pasif} ikon="◌" renk={T.renk.metinPasif} zemin="#f0eee8" />
      </div>

      <Sekmeler aktif={sekme} onDegisim={setSekme} sekmeler={[
        { anahtar: "aktif", baslik: "Aktif", sayi: sayilar.aktif },
        { anahtar: "kritik", baslik: "Kritik Stok", sayi: sayilar.kritik },
        { anahtar: "pasif", baslik: "Pasif", sayi: sayilar.pasif },
      ]} />

      <Kart pad={13} style={{ marginBottom: 14 }}>
        <Satir bosluk={10} style={{ alignItems: "center" }}>
          <Arama deger={ara} onDegisim={setAra} yer="Kod, ad, marka, üretici parça no…" genislik={320} />
          <div style={{ width: 230 }}>
            <Secim value={fKat} onChange={e => { setFKat(e.target.value); setFAltKat(""); }}
              secenekler={katAgac} bos="Tüm kategoriler" aria-label="Kategori filtresi" />
          </div>
          <div style={{ width: 200 }}>
            <Secim value={fAltKat} onChange={e => setFAltKat(e.target.value)}
              secenekler={altKategoriler} bos="Tüm alt kategoriler" aria-label="Alt kategori filtresi" />
          </div>
          <div style={{ width: 170 }}>
            <Secim value={fTip} onChange={e => setFTip(e.target.value)} secenekler={TIPLER} bos="Tüm tipler" />
          </div>
          <div style={{ marginLeft: "auto", fontSize: 12.5, color: T.renk.metinPasif }}>{filtreli.length} kayıt</div>
        </Satir>
      </Kart>

      <Tablo yukleniyor={yuk} veri={filtreli} onSatirTikla={m => setDetay(m)}
        bosMesaj={ara || fKat || fAltKat || fTip ? "Filtreye uyan malzeme yok" : "Henüz malzeme kartı yok"}
        sutunlar={[
          { anahtar: "malzeme_kodu", baslik: "Kod", genislik: 130,
            render: r => <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: T.renk.marka }}>{r.malzeme_kodu}</span> },
          { anahtar: "malzeme_adi", baslik: "Malzeme",
            render: r => (
              <div>
                <div style={{ fontWeight: 550 }}>{r.malzeme_adi}</div>
                <div style={{ fontSize: 11.5, color: T.renk.metinPasif }}>
                  {[r.uretici || r.marka, r.uretici_parca_no, r.kilif].filter(Boolean).join(" · ") || "—"}
                  {YASAM_RENK[r.yasam_dongusu] && <span style={{ marginLeft: 6, fontWeight: 700,
                    color: YASAM_RENK[r.yasam_dongusu][0] }}>{YASAM_KISA[r.yasam_dongusu]}</span>}
                </div>
              </div>
            )},
          { anahtar: "category_id", baslik: "Kategori", genislik: 170,
            render: r => <span style={{ fontSize: 12.5 }}>{katAd(r.category_id)}</span> },
          { anahtar: "alt_kategori", baslik: "Alt Kategori", genislik: 150,
            render: r => <span style={{ fontSize: 12.5 }}>{r.alt_kategori?.trim() || "—"}</span> },
          { anahtar: "birim", baslik: "Birim", genislik: 80 },
          { anahtar: "stok", baslik: "Stok", genislik: 110, hizala: "right",
            render: r => {
              const st = stoklar[r.id] || 0;
              const kritik = Number(r.kritik_stok) > 0 && st <= Number(r.kritik_stok);
              return <span style={{ color: kritik ? T.renk.hata : T.renk.metin, fontWeight: kritik ? 700 : 500 }}>
                {fmtSayi(st)}</span>;
            }},
          { anahtar: "fiyat", baslik: "En İyi Tedarikçi Fiyatı", genislik: 200, hizala: "right",
            render: r => {
              const f = fiyatlar[r.id];
              if (!f) return <span style={{ color: T.renk.metinPasif }}>—</span>;
              return (
                <div style={{ lineHeight: 1.35 }}>
                  <div style={{ fontWeight: 650 }}>{fmtPara(f.fiyat, f.cur)}</div>
                  <div style={{ fontSize: 11, color: T.renk.metinPasif }}>{f.company?.unvan || ""}</div>
                </div>
              );
            }},
        ]} />

      {/* DETAY */}
      <Modal acik={!!detay} onKapat={() => setDetay(null)} genislik={640}
        baslik={detay?.malzeme_adi} aciklama={detay?.malzeme_kodu}
        altBar={<>
          <Btn onClick={() => setDetay(null)}>Kapat</Btn>
          {duzenleyebilir && <Btn tur="birincil"
            onClick={() => { setForm({ ...BOS, ...detay, category_id: detay.category_id || "",
              min_stok: sayiMetni(detay.min_stok), max_stok: sayiMetni(detay.max_stok),
              kritik_stok: sayiMetni(detay.kritik_stok), stok_miktar: sayiMetni(detay.stok_miktar),
              kilif: detay.kilif || "", datasheet_url: detay.datasheet_url || "",
              yasam_dongusu: detay.yasam_dongusu || "aktif" }); setDetay(null); }}>Düzenle</Btn>}
        </>}>
        {detay && (
          <div>
            <Satir style={{ marginBottom: 14 }}>
              <Rozet renk={T.renk.marka} zemin={T.renk.markaAcik}>{TIP_ETIKET[detay.tip]}</Rozet>
              <Rozet renk={T.renk.mor} zemin={T.renk.morAcik}>{katAd(detay.category_id)}</Rozet>
              {!detay.aktif && <Rozet renk={T.renk.hata} zemin={T.renk.hataAcik}>Pasif</Rozet>}
              {YASAM_RENK[detay.yasam_dongusu] && <Rozet renk={YASAM_RENK[detay.yasam_dongusu][0]}
                zemin={YASAM_RENK[detay.yasam_dongusu][1]}>{YASAM.find(y => y[0] === detay.yasam_dongusu)?.[1]}</Rozet>}
            </Satir>
            {(detay.datasheet_url || detay.uretici_parca_no) && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                {detay.datasheet_url && /^https?:\/\//i.test(detay.datasheet_url) &&
                  <a href={detay.datasheet_url} target="_blank" rel="noreferrer" style={linkStil(true)}>📄 Datasheet</a>}
                {aramaBaglantilari(detay.uretici_parca_no).map(([ad, url]) =>
                  <a key={ad} href={url} target="_blank" rel="noreferrer" style={linkStil()}>{ad} ↗</a>)}
              </div>
            )}
            {[
              ["Marka", detay.marka], ["Üretici", detay.uretici],
              ["Üretici Parça No", detay.uretici_parca_no], ["Alt Kategori", detay.alt_kategori],
              ["Birim", detay.birim], ["KDV", detay.kdv != null ? `%${detay.kdv}` : "—"],
              ["Kılıf / paket", detay.kilif],
              ["Stok", `${fmtSayi(stoklar[detay.id] || 0)} ${detay.birim}`],
              ["Min / Kritik / Max", `${fmtSayi(detay.min_stok)} / ${fmtSayi(detay.kritik_stok)} / ${fmtSayi(detay.max_stok)}`],
              ["Raf", detay.raf_kodu],
            ].map(([ad, d]) => (
              <div key={ad} style={{ display: "flex", justifyContent: "space-between", gap: 16,
                padding: "8px 0", borderBottom: `1px solid ${T.renk.cizgi}`, fontSize: 13 }}>
                <span style={{ color: T.renk.metinPasif }}>{ad}</span>
                <span style={{ fontWeight: 550, textAlign: "right" }}>{d || "—"}</span>
              </div>
            ))}
            {detay.aciklama && (
              <div style={{ marginTop: 14, fontSize: 13, color: T.renk.metinSoluk,
                background: "#faf9f6", padding: 12, borderRadius: 8, whiteSpace: "pre-wrap" }}>{detay.aciklama}</div>
            )}
          </div>
        )}
      </Modal>

      {/* FORM */}
      <Modal acik={!!form} onKapat={() => setForm(null)} genislik={800}
        baslik={form?.id ? "Malzemeyi Düzenle" : "Yeni Malzeme Kartı"}
        altBar={<>
          {form?.id && yetkiVar("malzeme", "sil") &&
            <Btn tur="tehlike" onClick={() => { setSil(form); setForm(null); }}>Sil</Btn>}
          <Btn onClick={() => setForm(null)}>Vazgeç</Btn>
          <Btn tur="birincil" onClick={kaydet} disabled={kay}>{kay ? "Kaydediliyor…" : "Kaydet"}</Btn>
        </>}>
        {form && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Satir>
              <Alan etiket="Malzeme Kodu" zorunlu genislik="180px" ipucu="Benzersiz olmalı"
                hata={cakismaMesaji("malzeme_kodu", cakismalar.malzeme_kodu)}>
                <Giris value={form.malzeme_kodu}
                  onChange={e => setForm(f => ({ ...f, malzeme_kodu: e.target.value }))}
                  placeholder="R-0603-10K" />
              </Alan>
              <Alan etiket="Malzeme Adı" zorunlu genislik="400px">
                <Giris value={form.malzeme_adi}
                  onChange={e => setForm(f => ({ ...f, malzeme_adi: e.target.value }))}
                  placeholder="Örn. STM32F103C8T6 mikrodenetleyici" />
              </Alan>
            </Satir>
            <Satir>
              <Alan etiket="Kategori" genislik="250px">
                <Secim value={form.category_id} secenekler={katAgac} bos="Kategori seçin…"
                  onChange={e => setForm(f => ({ ...f, category_id: e.target.value }))} />
              </Alan>
              <Alan etiket="Alt Kategori" genislik="180px">
                <Giris value={form.alt_kategori || ""} onChange={e => setForm(f => ({ ...f, alt_kategori: e.target.value }))} />
              </Alan>
              <Alan etiket="Malzeme Tipi" genislik="170px">
                <Secim value={form.tip} bos={false} secenekler={TIPLER}
                  onChange={e => setForm(f => ({ ...f, tip: e.target.value }))} />
              </Alan>
            </Satir>
            <Satir>
              <Alan etiket="Marka" genislik="170px">
                <Giris value={form.marka || ""} onChange={e => setForm(f => ({ ...f, marka: e.target.value }))}
                  placeholder="ST, TI, Würth, Molex…" />
              </Alan>
              <Alan etiket="Üretici" genislik="170px">
                <Giris value={form.uretici || ""} onChange={e => setForm(f => ({ ...f, uretici: e.target.value }))} />
              </Alan>
              <Alan etiket="Üretici Parça No" genislik="200px" ipucu="Doluysa benzersiz olmalı"
                hata={cakismaMesaji("uretici_parca_no", cakismalar.uretici_parca_no)}>
                <Giris value={form.uretici_parca_no || ""}
                  onChange={e => setForm(f => ({ ...f, uretici_parca_no: e.target.value }))}
                  placeholder="STM32F103C8T6" />
              </Alan>
            </Satir>
            <Satir>
              <Alan etiket="Kılıf / paket" genislik="150px">
                <Giris value={form.kilif || ""} onChange={e => setForm(f => ({ ...f, kilif: e.target.value }))} placeholder="0603, SOIC-8, LQFP-48" />
              </Alan>
              <Alan etiket="Yaşam döngüsü" genislik="200px">
                <Secim value={form.yasam_dongusu || "aktif"} bos={false} secenekler={YASAM}
                  onChange={e => setForm(f => ({ ...f, yasam_dongusu: e.target.value }))} />
              </Alan>
              <Alan etiket="Datasheet bağlantısı" genislik="260px">
                <Giris value={form.datasheet_url || ""} onChange={e => setForm(f => ({ ...f, datasheet_url: e.target.value }))} placeholder="https://…" />
              </Alan>
            </Satir>
            <Satir>
              <Alan etiket="Birim" genislik="130px">
                <Secim value={form.birim} bos={false} secenekler={BIRIMLER}
                  onChange={e => setForm(f => ({ ...f, birim: e.target.value }))} />
              </Alan>
              <Alan etiket="KDV (%)" genislik="110px">
                <Giris type="number" value={form.kdv} onChange={e => setForm(f => ({ ...f, kdv: e.target.value }))} />
              </Alan>
              <Alan etiket="Eldeki stok" genislik="120px">
                <Giris value={form.stok_miktar} onChange={e => setForm(f => ({ ...f, stok_miktar: e.target.value }))} />
              </Alan>
              <Alan etiket="Min. Stok" genislik="120px">
                <Giris value={form.min_stok} onChange={e => setForm(f => ({ ...f, min_stok: e.target.value }))} />
              </Alan>
              <Alan etiket="Kritik Stok" genislik="120px" ipucu="Panelde uyarı verir">
                <Giris value={form.kritik_stok} onChange={e => setForm(f => ({ ...f, kritik_stok: e.target.value }))} />
              </Alan>
              <Alan etiket="Raf Kodu" genislik="120px">
                <Giris value={form.raf_kodu || ""} onChange={e => setForm(f => ({ ...f, raf_kodu: e.target.value }))} />
              </Alan>
            </Satir>
            <Alan etiket="Açıklama / Teknik Not">
              <Metin value={form.aciklama || ""} satir={3}
                onChange={e => setForm(f => ({ ...f, aciklama: e.target.value }))}
                placeholder="Değer, tolerans, gerilim, akım, sıcaklık aralığı, alternatif parça notu…" />
            </Alan>
            <Satir bosluk={20}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={!!form.aktif}
                  onChange={e => setForm(f => ({ ...f, aktif: e.target.checked }))} />
                Kart aktif
              </label>
            </Satir>
          </div>
        )}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike onHayir={() => setSil(null)} onEvet={sil}
        baslik="Malzeme silinsin mi?"
        mesaj={`"${silinecek?.malzeme_adi}" silinecek. Başka kayıtlara bağlıysa silme engellenir; bunun yerine kartı pasife alın.`} />
    </>
  );
}

const linkStil = vurgu => ({ fontSize: 12.5, fontWeight: 600, padding: "5px 10px", borderRadius: T.r.tam,
  textDecoration: "none", border: `1px solid ${vurgu ? T.renk.marka : T.renk.cizgi}`,
  color: vurgu ? "#fff" : T.renk.marka, background: vurgu ? T.renk.marka : "#fff" });
