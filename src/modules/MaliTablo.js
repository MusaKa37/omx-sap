// ─────────────────────────────────────────────────────────────────────────────
// 6 AYLIK MALİ TABLO — sabit gider/gelir ve nakit akışı planı.
//
// Muhasebeden ayrı bir PLAN tablosudur; boş başlar, kalemleri kullanıcı girer.
// Satır: aylık baz tutar (KDV hariç) → aylara kendiliğinden yayılır.
// Hücreye tıklanıp farklı tutar yazılırsa yalnız o ay ezilir (mavi italik).
// Altta Muhasebe'deki gerçekleşen gelir/gider ile karşılaştırma görünür.
// Hesap kuralları: nakitHesap.js
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, logAudit } from "../services/api";
import { T } from "../ui/theme";
import { Baslik, Btn, Olcum, Modal, Alan, Giris, Secim, Satir, Sekmeler, OnayModal, Kart,
         fmtPara, parseSayi, sayiMetni } from "../ui/kit";
import { AYLAR, hesapla, ayBasliklari, isverenMaliyeti, HAZIR_KALEMLER } from "./nakitHesap";

const BOLUMLER = [
  ["gelir", "Gelirler", "Fatura tutarları, KDV hariç"],
  ["personel", "Personel", "Brüt maaş × kişi → SGK işveren payı ile"],
  ["isletme", "İşletme giderleri", "Aylık tutar, KDV hariç — aylara kendiliğinden yayılır"],
  ["tek_seferlik", "Tek seferlik — kuruluş ve yatırım", "Harcanacağı aya yazılır"],
];
const BOLUM_AD = Object.fromEntries(BOLUMLER.map(([k, a]) => [k, a]));

// Ayar alanları: [anahtar, etiket, tür(yuzde|tl|sayi|tarih), ipucu]
const AYAR_ALANLARI = [
  ["donem_baslangic", "Dönem başlangıcı (1. ay)", "tarih", "Tablo bu aydan itibaren 6 ay gider"],
  ["baslangic_nakdi", "Başlangıç nakdi (ortak katkısı)", "tl", "0 bırakırsan “gereken sermaye” görünür"],
  ["asgari_ucret", "Brüt asgari ücret", "tl", "2026: 33.030 TL · her Ocak güncelle"],
  ["sgk_isveren", "SGK işveren payı", "yuzde", "Hizmet %19,75 · imalat %16,75 · teşviksiz %21,75"],
  ["issizlik", "İşveren işsizlik primi", "yuzde", "Sabit %2"],
  ["sgk_tavan_kat", "SGK prim tavanı (asgari ücretin katı)", "sayi", "2026: 9 kat"],
  ["asgari_destek", "Asgari ücret desteği (kişi başı/ay)", "tl", "Belirsizse 0 bırak"],
  ["bagkur_kisi", "Bağ-Kur'lu ortak sayısı", "sayi", "Başka işte SGK'lı ortak sayılmaz"],
  ["bagkur_oran", "Bağ-Kur prim oranı", "yuzde", "İndirimli %30,75 · indirimsiz %35,75"],
  ["kdv_orani", "KDV oranı", "yuzde", "Genel oran %20"],
  ["kira_stopaj", "Kira stopaj oranı", "yuzde", "Mülk sahibi şahıssa %20, şirketse 0"],
  ["aylik_artis", "Aylık fiyat artışı (giderlere)", "yuzde", "0 = sabit fiyat; enflasyon için ör. %1,1"],
  ["beklenmeyen_pay", "Beklenmeyen gider payı", "yuzde", "İşletme giderlerine eklenen emniyet payı"],
  ["kurumlar_vergisi", "Kurumlar vergisi oranı", "yuzde", "Kaba vergi tahmini için"],
];

const BOS_SATIR = { ad: "", aylik_tutar: "", kisi: 1, kdv: false, stopajli: false, artis: true, bas_ay: 1, bit_ay: 6, dahil: true, notlar: "" };
const kisa = v => (v ? fmtPara(v, "TRY", 0).replace(" ₺", "") : "—");

export default function MaliTablo({ yetkiVar, goster }) {
  const [ayar, setAyar] = useState(null);
  const [satirlar, setSatirlar] = useState([]);
  const [hucreler, setHucreler] = useState({});
  const [gercek, setGercek] = useState([]);
  const [yuk, setYuk] = useState(true);
  const [sekme, setSekme] = useState("tablo");
  const [form, setForm] = useState(null);
  const [ayarForm, setAyarForm] = useState(null);
  const [silinecek, setSil] = useState(null);
  const [bekle, setBekle] = useState(false);

  const duzenleyebilir = yetkiVar("muhasebe", "duzenle");
  const ekleyebilir = yetkiVar("muhasebe", "ekle");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const [a, s, h] = await Promise.all([
        api.list("nakit_ayarlar", { eq: { id: 1 }, limit: 1 }),
        api.list("nakit_satirlari", { order: "bolum.asc,sira.asc,id.asc", limit: 1000 }),
        api.list("nakit_hucreleri", { limit: 10000 }),
      ]);
      const ay = a[0] || { id: 1 };
      setAyar(ay); setSatirlar(s);
      const hh = {}; h.forEach(r => { (hh[r.satir_id] ||= {})[r.ay] = Number(r.tutar); });
      setHucreler(hh);
      // Gerçekleşen: dönemdeki muhasebe kayıtları
      const ab = ayBasliklari(ay.donem_baslangic);
      const bitis = new Date(ab[5].yil, ab[5].ay, 1).toISOString().slice(0, 10);
      const tx = await api.list("transactions", {
        select: "tarih,tip,yon,tutar,tutar_try,kdv_yuzde",
        gte: { tarih: ab[0].bas }, lt: { tarih: bitis }, limit: 5000,
      }).catch(() => []);
      setGercek(tx);
    } catch (e) {
      goster("Mali tablo yüklenemedi: " + e.message + " — db/07_argis.sql çalıştırıldı mı?", "hata");
    } finally { setYuk(false); }
  }, [goster]);

  useEffect(() => { yukle(); }, [yukle]);

  const basliklar = useMemo(() => ayBasliklari(ayar?.donem_baslangic), [ayar]);
  const h = useMemo(() => (ayar ? hesapla(satirlar, hucreler, ayar) : null), [satirlar, hucreler, ayar]);

  // Gerçekleşen gelir/gider (KDV hariç varsayımıyla: tutar_try / (1 + kdv))
  const gercekAy = useMemo(() => {
    const g = AYLAR.map(() => 0), c = AYLAR.map(() => 0);
    gercek.forEach(t => {
      const i = basliklar.findIndex(b => t.tarih >= b.bas && t.tarih.slice(0, 7) === b.bas.slice(0, 7));
      if (i < 0) return;
      const tl = Number(t.tutar_try ?? t.tutar) || 0;
      const net = t.tip === "fatura" ? tl / (1 + (Number(t.kdv_yuzde) || 0) / 100) : tl;
      if (t.tip === "fatura" && t.yon === "satis") g[i] += net;
      else if ((t.tip === "fatura" && t.yon === "alis") || t.tip === "masraf") c[i] += net;
    });
    return { gelir: g, gider: c, var: gercek.length > 0 };
  }, [gercek, basliklar]);

  // ── Kayıt işlemleri ───────────────────────────────────────────────────────
  async function hucreKaydet(satir, ay, metin) {
    const v = metin.trim() === "" ? null : parseSayi(metin);
    const eski = hucreler[satir.id]?.[ay];
    setHucreler(x => {
      const y = { ...x, [satir.id]: { ...(x[satir.id] || {}) } };
      if (v == null) delete y[satir.id][ay]; else y[satir.id][ay] = v;
      return y;
    });
    try {
      if (v == null) await api.remove("nakit_hucreleri", `satir_id=eq.${satir.id}&ay=eq.${ay}`);
      else if (eski != null) await api.update("nakit_hucreleri", `satir_id=eq.${satir.id}&ay=eq.${ay}`, { tutar: v });
      else await api.insert("nakit_hucreleri", { satir_id: satir.id, ay, tutar: v });
    } catch (e) { goster("Hücre kaydedilemedi: " + e.message, "hata"); yukle(); }
  }

  async function bazKaydet(satir, metin) {
    const v = parseSayi(metin) || 0;
    setSatirlar(l => l.map(s => (s.id === satir.id ? { ...s, aylik_tutar: v } : s)));
    try { await api.update("nakit_satirlari", satir.id, { aylik_tutar: v }); }
    catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); yukle(); }
  }

  async function satirKaydet() {
    if (!form.ad.trim()) { goster("Kalem adı zorunlu", "hata"); return; }
    setBekle(true);
    const govde = {
      bolum: form.bolum, ad: form.ad.trim(), aylik_tutar: parseSayi(form.aylik_tutar) || 0,
      kisi: Number(form.kisi) || 0, kdv: !!form.kdv, stopajli: !!form.stopajli, artis: !!form.artis,
      bas_ay: Number(form.bas_ay) || 1, bit_ay: Math.max(Number(form.bas_ay) || 1, Number(form.bit_ay) || 6),
      dahil: form.dahil !== false, notlar: form.notlar || null,
    };
    try {
      if (form.id) await api.update("nakit_satirlari", form.id, govde);
      else await api.insert("nakit_satirlari", { ...govde, sira: satirlar.filter(s => s.bolum === form.bolum).length });
      setForm(null); await yukle();
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function dahilDegis(s) {
    setSatirlar(l => l.map(x => (x.id === s.id ? { ...x, dahil: !x.dahil } : x)));
    try { await api.update("nakit_satirlari", s.id, { dahil: !s.dahil }); } catch (e) { goster(e.message, "hata"); }
  }

  async function satirSil() {
    try {
      await api.remove("nakit_satirlari", silinecek.id);
      logAudit({ tablo: "nakit_satirlari", kayit_id: silinecek.id, islem: "delete", aciklama: silinecek.ad });
      setSil(null); setForm(null); await yukle();
    } catch (e) { goster("Silinemedi: " + e.message, "hata"); }
  }

  async function hazirEkle() {
    const mevcut = new Set(satirlar.map(s => s.ad));
    const yeni = HAZIR_KALEMLER.filter(([, ad]) => !mevcut.has(ad)).map(([bolum, ad, ek], i) => ({
      bolum, ad, aylik_tutar: 0, sira: i, kisi: ek.kisi ?? 1, kdv: !!ek.kdv, stopajli: !!ek.stopajli,
      artis: ek.artis ?? true, bas_ay: 1, bit_ay: 6, dahil: true,
    }));
    if (!yeni.length) return;
    setBekle(true);
    try { await api.insertMany("nakit_satirlari", yeni); await yukle(); goster(`${yeni.length} boş kalem eklendi`, "basari"); }
    catch (e) { goster("Eklenemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function ayarKaydet() {
    setBekle(true);
    const govde = { updated_at: new Date().toISOString() };
    AYAR_ALANLARI.forEach(([k, , tur]) => {
      const v = ayarForm[k];
      if (tur === "tarih") govde[k] = v ? v.slice(0, 7) + "-01" : ayar.donem_baslangic;
      else if (tur === "yuzde") govde[k] = (parseSayi(v) || 0) / 100;
      else govde[k] = parseSayi(v) || 0;
    });
    govde.bagkur_kisi = Math.round(govde.bagkur_kisi);
    try {
      await api.update("nakit_ayarlar", 1, govde);
      setAyarForm(null); await yukle(); goster("Varsayımlar güncellendi", "basari");
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  function ayarFormAc() {
    const f = {};
    AYAR_ALANLARI.forEach(([k, , tur]) => {
      const v = ayar[k];
      f[k] = tur === "tarih" ? String(v || "").slice(0, 7) : tur === "yuzde" ? sayiMetni(+(Number(v || 0) * 100).toFixed(4)) : sayiMetni(v);
    });
    setAyarForm(f);
  }

  if (yuk && !ayar) return <div style={{ padding: 40, textAlign: "center", color: T.renk.metinPasif }}>Yükleniyor…</div>;
  if (!ayar || !h) return null;

  const o = h.ozet;
  return (
    <>
      <Baslik ust="Finans" aciklama={`${basliklar[0].ad} – ${basliklar[5].ad} · TL, KDV hariç · plan tablosu (muhasebeden ayrı)`}
        sag={<>
          {duzenleyebilir && <Btn onClick={ayarFormAc}>⚙ Varsayımlar</Btn>}
          {ekleyebilir && <Btn tur="birincil" onClick={() => setForm({ ...BOS_SATIR, bolum: "isletme" })}>+ Kalem ekle</Btn>}
        </>}>
        6 Aylık Mali Tablo
      </Baslik>

      <div style={{ display: "grid", gap: 12, marginBottom: 18, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
        <Olcum etiket="Toplam gelir" deger={fmtPara(o.gelir, "TRY", 0)} renk={T.renk.basari} zemin={T.renk.basariAcik} ikon="↑" />
        <Olcum etiket="Toplam gider" deger={fmtPara(o.gider, "TRY", 0)} renk={T.renk.hata} zemin={T.renk.hataAcik} ikon="↓" />
        <Olcum etiket="Net nakit akışı" deger={fmtPara(o.net, "TRY", 0)} renk={o.net >= 0 ? T.renk.basari : T.renk.hata}
          zemin={o.net >= 0 ? T.renk.basariAcik : T.renk.hataAcik} ikon="∑" alt="KDV etkisi dahil" />
        <Olcum etiket="En düşük kasa" deger={fmtPara(o.enDusuk, "TRY", 0)} renk={o.enDusuk >= 0 ? T.renk.marka : T.renk.hata}
          zemin={o.enDusuk >= 0 ? T.renk.markaAcik : T.renk.hataAcik} ikon="▼" alt={basliklar[o.enDusukAy - 1]?.ad} />
        <Olcum etiket="Gereken sermaye" deger={fmtPara(o.sermaye, "TRY", 0)} renk={o.sermaye > 0 ? T.renk.uyari : T.renk.basari}
          zemin={o.sermaye > 0 ? T.renk.uyariAcik : T.renk.basariAcik} ikon="₺"
          alt={o.sermaye > 0 ? "kasanın eksiye düşmemesi için" : "kasa yeterli"} />
      </div>

      <Sekmeler aktif={sekme} onDegisim={setSekme} sekmeler={[
        { anahtar: "tablo", baslik: "Aylık tablo", sayi: satirlar.length },
        { anahtar: "grafik", baslik: "Özet ve grafik" },
        { anahtar: "gercek", baslik: "Plan / gerçekleşen" },
      ]} />

      {sekme === "tablo" && (
        satirlar.length === 0 ? (
          <Kart style={{ textAlign: "center", padding: 40 }}>
            <div style={{ fontSize: 32, opacity: .5 }}>▦</div>
            <div style={{ fontSize: T.yazi.lg, fontWeight: 600, margin: "8px 0 6px" }}>Tablo boş</div>
            <p style={{ color: T.renk.metinSoluk, fontSize: T.yazi.md, maxWidth: 520, margin: "0 auto 16px" }}>
              Kalemleri tek tek ekleyebilir ya da Excel'deki kalem adlarını (kira, elektrik, SMMM, personel…)
              <b> tutarsız</b> olarak tek tıkla getirip tutarları kendin yazabilirsin.
            </p>
            {ekleyebilir && <Satir style={{ justifyContent: "center" }}>
              <Btn tur="birincil" onClick={hazirEkle} disabled={bekle}>Excel'deki kalemleri boş olarak ekle</Btn>
              <Btn onClick={() => setForm({ ...BOS_SATIR, bolum: "isletme" })}>+ Tek kalem ekle</Btn>
            </Satir>}
          </Kart>
        ) : (
          <div style={{ overflowX: "auto", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 980 }}>
              <thead>
                <tr style={{ background: "#f8fafc" }}>
                  <th style={th("left", 260)}>Kalem</th>
                  <th style={th("right", 110)}>Aylık baz</th>
                  {basliklar.map(b => <th key={b.bas} style={th("right", 96)}>{b.ad}</th>)}
                  <th style={th("right", 110)}>6 ay toplam</th>
                </tr>
              </thead>
              <tbody>
                {BOLUMLER.map(([bolum, ad, ipucu]) => {
                  const liste = satirlar.filter(s => s.bolum === bolum);
                  const toplamSatir = { gelir: h.gelir, personel: h.personel, isletme: h.isletme, tek_seferlik: h.tekSefer }[bolum];
                  return [
                    <tr key={bolum + "_b"}>
                      <td colSpan={9} style={{ padding: "10px 12px 6px", background: "#fbfcfd", borderTop: `1px solid ${T.renk.cizgi}` }}>
                        <b style={{ fontSize: 12, letterSpacing: ".05em", textTransform: "uppercase", color: T.renk.metinSoluk }}>{ad}</b>
                        <span style={{ fontSize: 11.5, color: T.renk.metinPasif, marginLeft: 10 }}>{ipucu}</span>
                        {ekleyebilir && <button onClick={() => setForm({ ...BOS_SATIR, bolum, artis: bolum === "isletme", kisi: 1 })}
                          style={{ float: "right", border: "none", background: "none", color: T.renk.marka, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
                          + satır</button>}
                      </td>
                    </tr>,
                    ...liste.map(s => {
                      const d = h.deger[s.id];
                      const pasif = s.dahil === false;
                      return (
                        <tr key={s.id} style={{ opacity: pasif ? .45 : 1 }}>
                          <td style={td("left")}>
                            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                              <input type="checkbox" checked={!pasif} disabled={!duzenleyebilir} title="Hesaba kat"
                                onChange={() => dahilDegis(s)} />
                              <span onClick={() => duzenleyebilir && setForm({ ...s, aylik_tutar: sayiMetni(s.aylik_tutar) })}
                                style={{ cursor: duzenleyebilir ? "pointer" : "default", flex: 1 }}>
                                {s.ad}
                                <span style={{ color: T.renk.metinPasif, fontSize: 11, marginLeft: 6 }}>
                                  {s.bolum === "personel" && `${s.kisi} kişi`}
                                  {s.kdv && !s.stopajli && " · KDV"}{s.stopajli && " · stopajlı"}
                                  {s.bolum !== "tek_seferlik" && (s.bas_ay !== 1 || s.bit_ay !== 6) && ` · ${s.bas_ay}–${s.bit_ay}. ay`}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td style={td("right")}>
                            {s.bolum === "tek_seferlik" ? <span style={{ color: T.renk.metinPasif }}>{s.bas_ay}. ay</span>
                              : <TutarHucre deger={s.aylik_tutar} salt={!duzenleyebilir} onKaydet={m => bazKaydet(s, m)}
                                  ipucu={s.bolum === "personel" ? "brüt maaş" : "aylık"} />}
                          </td>
                          {AYLAR.map((ay, i) => {
                            const elle = hucreler[s.id]?.[ay] != null;
                            return (
                              <td key={ay} style={{ ...td("right"), background: elle ? "#f5f8ff" : undefined }}>
                                <TutarHucre deger={pasif ? 0 : (d ? d[i] : 0)} salt={!duzenleyebilir || pasif} elle={elle}
                                  onKaydet={m => hucreKaydet(s, ay, m)} temizlenebilir />
                              </td>
                            );
                          })}
                          <td style={{ ...td("right"), fontWeight: 600 }}>{kisa(d ? d.reduce((t, v) => t + v, 0) : 0)}</td>
                        </tr>
                      );
                    }),
                    bolum === "personel" && (
                      <OtoSatir key="bagkur" ad={`Ortakların Bağ-Kur primi (${ayar.bagkur_kisi} kişi)`} degerler={h.bagkur} />
                    ),
                    bolum === "isletme" && Number(ayar.beklenmeyen_pay) > 0 && (
                      <OtoSatir key="bek" ad={`Beklenmeyen giderler (%${+(ayar.beklenmeyen_pay * 100).toFixed(2)})`} degerler={h.beklenmeyen} />
                    ),
                    <ToplamSatir key={bolum + "_t"} ad={`Toplam ${BOLUM_AD[bolum].toLocaleLowerCase("tr-TR").split(" —")[0]}`}
                      degerler={bolum === "personel" ? h.personel.map((v, i) => v + h.bagkur[i]) : toplamSatir} />,
                  ];
                })}
                <tr><td colSpan={9} style={{ padding: "12px 12px 6px", background: "#fbfcfd", borderTop: `2px solid ${T.renk.cizgiKoyu}` }}>
                  <b style={{ fontSize: 12, letterSpacing: ".05em", textTransform: "uppercase", color: T.renk.metinSoluk }}>Sonuç</b></td></tr>
                <ToplamSatir ad="Toplam gelir" degerler={h.gelir} renk={T.renk.basari} />
                <ToplamSatir ad="Toplam nakit çıkışı" degerler={h.gider} renk={T.renk.hata} />
                <OtoSatir ad="Satışta tahsil edilen KDV" degerler={h.satisKdv} />
                <OtoSatir ad="Giderlerde ödenen KDV" degerler={h.alisKdv} />
                <OtoSatir ad="Vergi dairesine ödenen KDV" degerler={h.odenenKdv} />
                <OtoSatir ad="Devreden KDV (indirim hakkı)" degerler={h.devreden} toplamYok />
                <ToplamSatir ad="NET NAKİT AKIŞI" degerler={h.net} isaretli />
                <ToplamSatir ad="Kasa (kümülatif)" degerler={h.kasa} isaretli toplamYok vurgu={o.enDusukAy} />
              </tbody>
            </table>
          </div>
        )
      )}

      {sekme === "grafik" && (
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0,2fr) minmax(260px,1fr)" }}>
          <Kart>
            <b style={{ fontSize: T.yazi.md }}>Aylık gelir, gider ve kasa</b>
            <NakitGrafik basliklar={basliklar} gelir={h.gelir} gider={h.gider} kasa={h.kasa} enDusukAy={o.enDusukAy} />
          </Kart>
          <Kart>
            <b style={{ fontSize: T.yazi.md }}>Gider dağılımı (6 ay)</b>
            <div style={{ marginTop: 12 }}>
              {o.dagilim.map(([ad, v]) => {
                const pay = o.gider > 0 ? v / o.gider : 0;
                return (
                  <div key={ad} style={{ marginBottom: 11 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: T.yazi.sm }}>
                      <span>{ad}</span><b>{fmtPara(v, "TRY", 0)}</b>
                    </div>
                    <div style={{ height: 7, background: "#eef2f6", borderRadius: 4, marginTop: 4 }}>
                      <div style={{ width: `${pay * 100}%`, height: "100%", background: T.renk.marka, borderRadius: 4 }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ borderTop: `1px solid ${T.renk.cizgi}`, paddingTop: 12, marginTop: 8, fontSize: T.yazi.sm, color: T.renk.metinSoluk, lineHeight: 1.7 }}>
              <div>Tahmini kurumlar vergisi: <b style={{ color: T.renk.metin }}>{fmtPara(o.vergi, "TRY", 0)}</b></div>
              <div>Dönem sonu kasa: <b style={{ color: T.renk.metin }}>{fmtPara(h.kasa[5], "TRY", 0)}</b></div>
              {o.runway != null && <div>Gelir gelmezse kasa: <b style={{ color: T.renk.metin }}>
                {o.runway > 0 ? `${o.runway.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} ay` : "yetmiyor"}</b> dayanır</div>}
              <div style={{ fontSize: 11.5, color: T.renk.metinPasif, marginTop: 6 }}>
                Vergi kaba tahmindir; amortisman ve geçmiş zararlar hariç, nakde dahil edilmedi.</div>
            </div>
          </Kart>
        </div>
      )}

      {sekme === "gercek" && (
        <Kart>
          <p style={{ margin: "0 0 12px", fontSize: T.yazi.md, color: T.renk.metinSoluk }}>
            Gerçekleşen rakamlar Muhasebe sayfasındaki kayıtlardan gelir: satış faturaları gelir, alış faturaları ve masraflar gider
            (faturalardan KDV ayrılarak). {!gercekAy.var && <b>Bu dönemde henüz muhasebe kaydı yok.</b>}
          </p>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 820 }}>
              <thead><tr style={{ background: "#f8fafc" }}>
                <th style={th("left", 200)}> </th>
                {basliklar.map(b => <th key={b.bas} style={th("right")}>{b.ad}</th>)}
                <th style={th("right")}>Toplam</th>
              </tr></thead>
              <tbody>
                <KarsilastirmaSatir ad="Gelir · plan" d={h.gelir} />
                <KarsilastirmaSatir ad="Gelir · gerçekleşen" d={gercekAy.gelir} kalin />
                <KarsilastirmaSatir ad="Fark" d={gercekAy.gelir.map((v, i) => v - h.gelir[i])} isaretli />
                <tr><td colSpan={8} style={{ height: 10 }} /></tr>
                <KarsilastirmaSatir ad="Gider · plan" d={h.gider} />
                <KarsilastirmaSatir ad="Gider · gerçekleşen" d={gercekAy.gider} kalin />
                <KarsilastirmaSatir ad="Fark (eksi = plandan az)" d={gercekAy.gider.map((v, i) => v - h.gider[i])} isaretli ters />
              </tbody>
            </table>
          </div>
        </Kart>
      )}

      {/* Kalem formu */}
      <Modal acik={!!form} onKapat={() => setForm(null)} baslik={form?.id ? "Kalemi düzenle" : "Yeni kalem"} genislik={600}
        altBar={<>
          {form?.id && <Btn tur="tehlike" onClick={() => setSil(form)} style={{ marginRight: "auto" }}>Sil</Btn>}
          <Btn onClick={() => setForm(null)}>Vazgeç</Btn>
          <Btn tur="birincil" onClick={satirKaydet} disabled={bekle}>Kaydet</Btn>
        </>}>
        {form && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <Satir>
              <Alan etiket="Bölüm"><Secim bos={false} value={form.bolum} secenekler={BOLUMLER.map(([k, a]) => [k, a])}
                onChange={e => setForm(f => ({ ...f, bolum: e.target.value }))} /></Alan>
              <Alan etiket="Kalem adı" zorunlu genislik="260px"><Giris autoFocus value={form.ad}
                onChange={e => setForm(f => ({ ...f, ad: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              <Alan etiket={form.bolum === "personel" ? "Brüt maaş (kişi başı/ay)" : form.bolum === "tek_seferlik" ? "Tutar (KDV hariç)" : "Aylık tutar (KDV hariç)"}
                ipucu={form.stopajli ? "Ev sahibine ödenen NET kira; brüt stopajla hesaplanır" : null}>
                <Giris value={form.aylik_tutar} inputMode="decimal" placeholder="0"
                  onChange={e => setForm(f => ({ ...f, aylik_tutar: e.target.value }))} /></Alan>
              {form.bolum === "personel" && <Alan etiket="Kişi sayısı"
                ipucu={`İşveren maliyeti: ${fmtPara(isverenMaliyeti(parseSayi(form.aylik_tutar), ayar), "TRY", 0)} / kişi`}>
                <Giris type="number" min="0" value={form.kisi} onChange={e => setForm(f => ({ ...f, kisi: e.target.value }))} /></Alan>}
            </Satir>
            <Satir>
              <Alan etiket={form.bolum === "tek_seferlik" ? "Harcanacağı ay" : "Başlangıç ayı"}>
                <Secim bos={false} value={form.bas_ay} secenekler={basliklar.map((b, i) => [i + 1, `${i + 1}. ay · ${b.ad}`])}
                  onChange={e => setForm(f => ({ ...f, bas_ay: e.target.value }))} /></Alan>
              {form.bolum !== "tek_seferlik" && <Alan etiket="Bitiş ayı">
                <Secim bos={false} value={form.bit_ay} secenekler={basliklar.map((b, i) => [i + 1, `${i + 1}. ay · ${b.ad}`])}
                  onChange={e => setForm(f => ({ ...f, bit_ay: e.target.value }))} /></Alan>}
            </Satir>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: T.yazi.md }}>
              {form.bolum !== "personel" && <Kutu deger={form.kdv} onDegis={v => setForm(f => ({ ...f, kdv: v }))}>KDV'ye tabi</Kutu>}
              {form.bolum === "isletme" && <Kutu deger={form.stopajli} onDegis={v => setForm(f => ({ ...f, stopajli: v }))}>Kira stopajlı</Kutu>}
              {["isletme", "gelir"].includes(form.bolum) && <Kutu deger={form.artis} onDegis={v => setForm(f => ({ ...f, artis: v }))}>Aylık fiyat artışı uygula</Kutu>}
              <Kutu deger={form.dahil !== false} onDegis={v => setForm(f => ({ ...f, dahil: v }))}>Hesaba kat</Kutu>
            </div>
            <Alan etiket="Not"><Giris value={form.notlar || ""} onChange={e => setForm(f => ({ ...f, notlar: e.target.value }))} /></Alan>
            {form.id && <p style={{ margin: 0, fontSize: T.yazi.sm, color: T.renk.metinPasif }}>
              Tek bir ayı farklı yapmak için tablodaki hücreye tıklayıp tutarı yaz; boş bırakınca hesaplanan değere döner.</p>}
          </div>
        )}
      </Modal>

      {/* Varsayımlar */}
      <Modal acik={!!ayarForm} onKapat={() => setAyarForm(null)} baslik="Varsayımlar" genislik={720}
        aciklama="Yasal oranlar her Ocak değişir. Yüzde alanlarına yalnız sayıyı yaz (ör. 19,75)."
        altBar={<><Btn onClick={() => setAyarForm(null)}>Vazgeç</Btn><Btn tur="birincil" onClick={ayarKaydet} disabled={bekle}>Kaydet</Btn></>}>
        {ayarForm && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>
            {AYAR_ALANLARI.map(([k, etiket, tur, ipucu]) => (
              <Alan key={k} etiket={etiket + (tur === "yuzde" ? " (%)" : tur === "tl" ? " (TL)" : "")} ipucu={ipucu}>
                <Giris type={tur === "tarih" ? "month" : "text"} inputMode={tur === "tarih" ? undefined : "decimal"}
                  value={ayarForm[k]} onChange={e => setAyarForm(f => ({ ...f, [k]: e.target.value }))} />
              </Alan>
            ))}
          </div>
        )}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike baslik="Kalemi sil" mesaj={`“${silinecek?.ad}” ve elle girilmiş ay tutarları silinsin mi?`}
        onEvet={satirSil} onHayir={() => setSil(null)} />
    </>
  );
}

// ── Yardımcı bileşenler (modül düzeyinde: odak kaybı olmasın) ───────────────
const th = (hizala, genislik) => ({ padding: "9px 10px", textAlign: hizala, fontSize: 11, fontWeight: 700,
  letterSpacing: ".04em", textTransform: "uppercase", color: T.renk.metinSoluk, width: genislik,
  borderBottom: `1px solid ${T.renk.cizgi}`, whiteSpace: "nowrap" });
const td = hizala => ({ padding: "4px 10px", textAlign: hizala, borderBottom: `1px solid ${T.renk.cizgi}`, whiteSpace: "nowrap" });

function TutarHucre({ deger, onKaydet, salt, elle, temizlenebilir, ipucu }) {
  const [duz, setDuz] = useState(null);
  if (duz != null) {
    const bitir = kaydet => { const v = duz; setDuz(null); if (kaydet) onKaydet(v); };
    return (
      <input autoFocus value={duz} inputMode="decimal" placeholder={temizlenebilir ? "boş = hesapla" : "0"}
        onChange={e => setDuz(e.target.value)} onBlur={() => bitir(true)}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") bitir(false); }}
        style={{ width: "100%", textAlign: "right", padding: "4px 6px", fontSize: 12.5, border: `1px solid ${T.renk.marka}`,
          borderRadius: 6, outline: "none" }} />
    );
  }
  return (
    <div onClick={() => !salt && setDuz(elle || !temizlenebilir ? sayiMetni(deger || "") : "")} title={salt ? undefined : ipucu || "Tıkla ve tutar yaz"}
      style={{ cursor: salt ? "default" : "text", padding: "4px 0", minHeight: 18,
        color: elle ? T.renk.marka : deger ? T.renk.metin : T.renk.metinPasif, fontStyle: elle ? "italic" : "normal" }}>
      {kisa(deger)}
    </div>
  );
}

function OtoSatir({ ad, degerler, toplamYok }) {
  return (
    <tr style={{ color: T.renk.metinSoluk }}>
      <td style={{ ...td("left"), paddingLeft: 32, fontStyle: "italic" }}>{ad}</td>
      <td style={td("right")}><span style={{ fontSize: 11, color: T.renk.metinPasif }}>otomatik</span></td>
      {degerler.map((v, i) => <td key={i} style={td("right")}>{kisa(v)}</td>)}
      <td style={td("right")}>{toplamYok ? "" : kisa(degerler.reduce((t, v) => t + v, 0))}</td>
    </tr>
  );
}

function ToplamSatir({ ad, degerler, renk, isaretli, toplamYok, vurgu }) {
  const top = degerler.reduce((t, v) => t + v, 0);
  const rnk = v => (isaretli ? (v < 0 ? T.renk.hata : T.renk.basari) : renk || T.renk.metin);
  return (
    <tr style={{ background: "#f8fafc", fontWeight: 650 }}>
      <td style={td("left")}>{ad}</td>
      <td style={td("right")} />
      {degerler.map((v, i) => (
        <td key={i} style={{ ...td("right"), color: rnk(v), boxShadow: vurgu === i + 1 ? `inset 0 0 0 2px ${T.renk.uyari}` : undefined }}
          title={vurgu === i + 1 ? "En düşük kasa" : undefined}>{v ? fmtPara(v, "TRY", 0).replace(" ₺", "") : "—"}</td>
      ))}
      <td style={{ ...td("right"), color: rnk(top) }}>{toplamYok ? "" : (top ? fmtPara(top, "TRY", 0).replace(" ₺", "") : "—")}</td>
    </tr>
  );
}

function KarsilastirmaSatir({ ad, d, kalin, isaretli, ters }) {
  const top = d.reduce((t, v) => t + v, 0);
  const rnk = v => (!isaretli || !v ? T.renk.metin : (ters ? v > 0 : v < 0) ? T.renk.hata : T.renk.basari);
  return (
    <tr style={{ fontWeight: kalin ? 650 : 450 }}>
      <td style={td("left")}>{ad}</td>
      {d.map((v, i) => <td key={i} style={{ ...td("right"), color: rnk(v) }}>{v ? fmtPara(v, "TRY", 0).replace(" ₺", "") : "—"}</td>)}
      <td style={{ ...td("right"), color: rnk(top) }}>{top ? fmtPara(top, "TRY", 0).replace(" ₺", "") : "—"}</td>
    </tr>
  );
}

function Kutu({ deger, onDegis, children }) {
  return (
    <label style={{ display: "flex", gap: 7, alignItems: "center", cursor: "pointer" }}>
      <input type="checkbox" checked={!!deger} onChange={e => onDegis(e.target.checked)} />{children}
    </label>
  );
}

// Basit SVG grafik: gelir/gider çubukları + kasa çizgisi
function NakitGrafik({ basliklar, gelir, gider, kasa, enDusukAy }) {
  const W = 640, H = 260, P = { l: 56, r: 14, t: 14, b: 30 };
  const degerler = [...gelir, ...gider, ...kasa, 0];
  const maks = Math.max(...degerler), min = Math.min(...degerler);
  const ust = maks === min ? maks + 1 : maks, alt = min;
  const y = v => P.t + (ust - v) / (ust - alt) * (H - P.t - P.b);
  const gw = (W - P.l - P.r) / 6;
  const bw = Math.min(22, gw / 3.2);
  const x0 = i => P.l + gw * i + gw / 2;
  const kisaltma = v => Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} M`
    : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)} B` : String(Math.round(v));
  const izgara = [0, .25, .5, .75, 1].map(k => alt + (ust - alt) * k);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", marginTop: 10 }}>
      {izgara.map((v, i) => <g key={i}>
        <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={T.renk.cizgi} />
        <text x={P.l - 6} y={y(v) + 4} textAnchor="end" fontSize="10" fill={T.renk.metinPasif}>{kisaltma(v)}</text>
      </g>)}
      <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} stroke={T.renk.cizgiKoyu} />
      {basliklar.map((b, i) => <g key={b.bas}>
        <rect x={x0(i) - bw - 1} y={Math.min(y(gelir[i]), y(0))} width={bw} height={Math.abs(y(0) - y(gelir[i]))} fill={T.renk.basari} rx="2" />
        <rect x={x0(i) + 1} y={Math.min(y(gider[i]), y(0))} width={bw} height={Math.abs(y(0) - y(gider[i]))} fill={T.renk.hata} opacity=".8" rx="2" />
        <text x={x0(i)} y={H - 10} textAnchor="middle" fontSize="11" fill={T.renk.metinSoluk}>{b.ad}</text>
      </g>)}
      <polyline points={kasa.map((v, i) => `${x0(i)},${y(v)}`).join(" ")} fill="none" stroke={T.renk.marka} strokeWidth="2.5" />
      {kasa.map((v, i) => <circle key={i} cx={x0(i)} cy={y(v)} r={i + 1 === enDusukAy ? 5.5 : 3.5}
        fill={i + 1 === enDusukAy ? T.renk.uyari : T.renk.marka} stroke="#fff" strokeWidth="1.5" />)}
      <g fontSize="11" fill={T.renk.metinSoluk}>
        <rect x={P.l} y={2} width="9" height="9" fill={T.renk.basari} /><text x={P.l + 13} y={10}>Gelir</text>
        <rect x={P.l + 58} y={2} width="9" height="9" fill={T.renk.hata} /><text x={P.l + 71} y={10}>Gider</text>
        <line x1={P.l + 116} x2={P.l + 130} y1={6} y2={6} stroke={T.renk.marka} strokeWidth="2.5" /><text x={P.l + 134} y={10}>Kasa</text>
        <circle cx={P.l + 178} cy={6} r="4" fill={T.renk.uyari} /><text x={P.l + 186} y={10}>En düşük kasa</text>
      </g>
    </svg>
  );
}
