// ─────────────────────────────────────────────────────────────────────────────
// KASA — nakit kasa defteri: para ekle, açıklamalı gider düş, bakiye ve hareketler.
// Gider "muhasebeye işle" açıkken veritabanı trigger'ı (db/09_kasa.sql) aynı
// gideri Muhasebe'ye 'masraf' olarak yazar; Mali Tablo onu bir kez sayar.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, uploadFile, logAudit } from "../services/api";
import { T } from "../ui/theme";
import { Kart, Baslik, Btn, Rozet, Tablo, Modal, Alan, Giris, Secim, Satir, Arama,
         OnayModal, SecimAra, Olcum, Bos,
         fmtPara, fmtTarih, parseSayi, sayiMetni, bugun, eslesir } from "../ui/kit";

export const GIDER_KAT = ["Ofis & kira", "Malzeme", "Yol & ulaşım", "Yemek & ikram", "Kargo",
  "Kırtasiye", "Vergi & harç", "Fatura (elektrik, internet…)", "Diğer"];
export const GIRIS_KAT = ["Ortak koydu", "Nakit tahsilat", "Bankadan çekildi", "Açılış bakiyesi", "Diğer"];
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
               "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const TABLO_YOK = /kasa_hareketleri|42P01|PGRST205|schema cache/i;

const bos = yon => ({ yon, tutar: "", aciklama: "", kategori: yon === "giris" ? GIRIS_KAT[0] : "",
  tarih: bugun(), project_id: "", muhasebeye: true, dosya: null, belge_url: null });

// Tarih sırasıyla yürüyen bakiye (eski → yeni). Saf fonksiyon: test edilir.
export function bakiyeHesapla(hareketler) {
  const sirali = [...hareketler].sort((a, b) =>
    String(a.tarih).localeCompare(String(b.tarih)) || Number(a.id) - Number(b.id));
  let b = 0;
  const yuruyen = {};
  sirali.forEach(h => {
    b += (h.yon === "giris" ? 1 : -1) * (Number(h.tutar) || 0);
    yuruyen[h.id] = Math.round(b * 100) / 100;
  });
  return { bakiye: Math.round(b * 100) / 100, yuruyen };
}

export default function Kasa({ yetkiVar, goster, git, param }) {
  const [hareketler, setHareketler] = useState([]);
  const [projeler, setProjeler] = useState([]);
  const [yuk, setYuk] = useState(true);
  const [kurulu, setKurulu] = useState(true);
  const [hizli, setHizli] = useState(bos("cikis"));
  const [form, setForm] = useState(null);
  const [kay, setKay] = useState(false);
  const [silinecek, setSil] = useState(null);
  const [ara, setAra] = useState("");
  const [fAy, setFAy] = useState(bugun().slice(0, 7));
  const [fYon, setFYon] = useState("");

  const ekleyebilir = yetkiVar("muhasebe", "ekle");
  const duzenleyebilir = yetkiVar("muhasebe", "duzenle");
  const silebilir = yetkiVar("muhasebe", "sil");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const [h, p] = await Promise.all([
        api.list("kasa_hareketleri", { order: "tarih.desc,id.desc", limit: 5000 }),
        api.list("projects", { select: "id,proje_kodu,proje_adi", order: "proje_kodu.desc", limit: 1000 }).catch(() => []),
      ]);
      setHareketler(h); setProjeler(p); setKurulu(true);
    } catch (e) {
      if (TABLO_YOK.test(e.message || "")) setKurulu(false);
      else goster("Kasa yüklenemedi: " + e.message, "hata");
    } finally { setYuk(false); }
  }, [goster]);

  useEffect(() => { yukle(); }, [yukle]);
  useEffect(() => { if (param?.yon) setHizli(bos(param.yon)); }, [param]);

  const { bakiye, yuruyen } = useMemo(() => bakiyeHesapla(hareketler), [hareketler]);
  const projeAd = useMemo(() => Object.fromEntries(projeler.map(p => [p.id, `${p.proje_kodu} · ${p.proje_adi}`])), [projeler]);
  const projeSecenek = useMemo(() => projeler.map(p => ({ deger: p.id, etiket: projeAd[p.id] })), [projeler, projeAd]);

  const aylar = useMemo(() => {
    const s = new Set(hareketler.map(h => String(h.tarih).slice(0, 7)));
    s.add(bugun().slice(0, 7));
    return [...s].sort().reverse().map(a => [a, `${AYLAR[Number(a.slice(5, 7)) - 1]} ${a.slice(0, 4)}`]);
  }, [hareketler]);

  const ayOzet = useMemo(() => {
    const ay = fAy || bugun().slice(0, 7);
    let giren = 0, cikan = 0, islenen = 0;
    const kat = {};
    hareketler.forEach(h => {
      if (String(h.tarih).slice(0, 7) !== ay) return;
      const t = Number(h.tutar) || 0;
      if (h.yon === "giris") giren += t;
      else {
        cikan += t;
        if (h.muhasebeye) islenen += t;
        kat[h.kategori || "Diğer"] = (kat[h.kategori || "Diğer"] || 0) + t;
      }
    });
    return { giren, cikan, islenen, kat: Object.entries(kat).sort((a, b) => b[1] - a[1]) };
  }, [hareketler, fAy]);

  const gorunen = useMemo(() => hareketler.filter(h => {
    if (fAy && String(h.tarih).slice(0, 7) !== fAy) return false;
    if (fYon && h.yon !== fYon) return false;
    if (ara && !eslesir(`${h.aciklama} ${h.kategori || ""} ${projeAd[h.project_id] || ""}`, ara)) return false;
    return true;
  }).sort((a, b) => String(b.tarih).localeCompare(String(a.tarih)) || Number(b.id) - Number(a.id)),
  [hareketler, fAy, fYon, ara, projeAd]);

  async function kaydet(f, temizle) {
    const tutar = parseSayi(f.tutar);
    if (!tutar || tutar <= 0) return goster("Tutar sıfırdan büyük olmalı.", "hata");
    if (!f.aciklama.trim()) return goster("Açıklama yaz: ne için girdi ya da çıktı?", "hata");
    if (!f.tarih) return goster("Tarih seçilmeli.", "hata");
    setKay(true);
    try {
      let url = f.belge_url || null;
      if (f.dosya) url = await uploadFile(`kasa/${Date.now()}_${f.dosya.name.replace(/[^\w.-]/g, "_")}`, f.dosya);
      const govde = {
        yon: f.yon, tutar, aciklama: f.aciklama.trim(), kategori: f.kategori || null, tarih: f.tarih,
        project_id: f.yon === "cikis" && f.project_id ? Number(f.project_id) : null,
        muhasebeye: f.yon === "cikis" ? !!f.muhasebeye : false, belge_url: url,
      };
      if (f.id) await api.update("kasa_hareketleri", f.id, govde);
      else {
        const y = await api.insert("kasa_hareketleri", govde);
        logAudit({ tablo: "kasa_hareketleri", kayit_id: y?.id, islem: "insert",
          aciklama: `${f.yon === "giris" ? "Giriş" : "Gider"} · ${fmtPara(tutar)} · ${govde.aciklama}` });
      }
      goster(f.id ? "Kayıt güncellendi." : f.yon === "giris" ? "Kasaya para eklendi." : "Gider kasadan düşüldü.", "basari");
      temizle();
      await yukle();
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
    finally { setKay(false); }
  }

  async function sil() {
    try {
      await api.remove("kasa_hareketleri", silinecek.id);
      const kalan = await api.list("kasa_hareketleri", { select: "id", eq: { id: silinecek.id }, limit: 1 });
      if (kalan.length) throw new Error("Silme yetkin yok.");
      logAudit({ tablo: "kasa_hareketleri", kayit_id: silinecek.id, islem: "delete", aciklama: silinecek.aciklama });
      goster("Kayıt silindi.", "basari");
      setSil(null); setForm(null); await yukle();
    } catch (e) { goster(e.message, "hata"); setSil(null); }
  }

  if (!yuk && !kurulu) {
    return (
      <>
        <Baslik ust="Finans">Kasa</Baslik>
        <Kart><Bos ikon="₺" baslik="Kasa tablosu henüz kurulmamış"
          aciklama="Supabase → SQL Editor'de db/09_kasa.sql dosyasını bir kez çalıştır, sonra sayfayı yenile." /></Kart>
      </>
    );
  }

  const enBuyukKat = ayOzet.kat[0]?.[1] || 1;
  const ayAd = aylar.find(([a]) => a === (fAy || bugun().slice(0, 7)))?.[1] || "Bu ay";

  return (
    <>
      <Baslik ust="Finans" aciklama="Kasaya giren nakit ve açıklamalı giderler. Giderler Muhasebe'ye ve Mali Tablo'ya kendiliğinden işlenir.">
        Kasa
      </Baslik>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12, marginBottom: 16 }}>
        <Olcum etiket="Kasada şu an" deger={fmtPara(bakiye)} vurgu ikon="₺"
          renk={bakiye < 0 ? T.renk.hata : T.renk.marka} zemin={bakiye < 0 ? T.renk.hataAcik : T.renk.markaAcik}
          alt={bakiye < 0 ? "Kasa eksiye düştü" : `${hareketler.length} hareket`} />
        <Olcum etiket={`${ayAd} giren`} deger={fmtPara(ayOzet.giren)} ikon="＋" renk={T.renk.basari} zemin={T.renk.basariAcik} />
        <Olcum etiket={`${ayAd} çıkan`} deger={fmtPara(ayOzet.cikan)} ikon="−" renk={T.renk.hata} zemin={T.renk.hataAcik}
          alt={ayOzet.cikan ? `${fmtPara(ayOzet.islenen)} muhasebeye işlendi` : null} />
      </div>

      {ekleyebilir && (
        <HizliGiris f={hizli} setF={setHizli} kay={kay} projeSecenek={projeSecenek}
          onKaydet={() => kaydet(hizli, () => setHizli(h => ({ ...bos(h.yon), tarih: h.tarih })))} />
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: "3 1 560px", minWidth: 0 }}>
          <Satir style={{ alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
            <Arama deger={ara} onDegisim={setAra} yer="Açıklamada ara…" genislik={220} />
            <Secim value={fAy} onChange={e => setFAy(e.target.value)} secenekler={aylar} bos="Tüm aylar" style={{ width: 150 }} />
            <Secim value={fYon} onChange={e => setFYon(e.target.value)}
              secenekler={[["giris", "Yalnız girişler"], ["cikis", "Yalnız giderler"]]} bos="Giriş + gider" style={{ width: 160 }} />
          </Satir>
          <Tablo yukleniyor={yuk} veri={gorunen}
            bosMesaj={hareketler.length ? "Bu filtreye uyan hareket yok" : "Henüz hareket yok. Yukarıdan ilk girişi yap."}
            onSatirTikla={duzenleyebilir ? h => setForm({ ...bos(h.yon), ...h, tutar: sayiMetni(h.tutar),
              project_id: h.project_id || "", kategori: h.kategori || "", dosya: null }) : undefined}
            sutunlar={[
              { anahtar: "tarih", baslik: "Tarih", genislik: 96, render: h => <span style={{ whiteSpace: "nowrap" }}>{fmtTarih(h.tarih)}</span> },
              { anahtar: "aciklama", baslik: "Açıklama", render: h => (
                <div>
                  <div style={{ fontWeight: 550 }}>{h.aciklama}</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 3, fontSize: 11.5, color: T.renk.metinPasif }}>
                    {h.kategori && <span>{h.kategori}</span>}
                    {h.project_id && <span style={{ fontFamily: T.font.mono }}>· {projeAd[h.project_id] || "proje"}</span>}
                    {h.yon === "cikis" && h.muhasebeye && <Rozet renk={T.renk.bakir} zemin={T.renk.bakirAcik}>muhasebede</Rozet>}
                    {h.belge_url && <a href={h.belge_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
                      style={{ color: T.renk.marka, fontWeight: 600 }}>fiş ↗</a>}
                  </div>
                </div>) },
              { anahtar: "giris", baslik: "Giren", hizala: "right", genislik: 120, render: h => h.yon === "giris"
                ? <b style={{ color: T.renk.basari, fontVariantNumeric: "tabular-nums" }}>+{fmtPara(h.tutar)}</b>
                : <span style={{ color: T.renk.metinPasif }}>—</span> },
              { anahtar: "cikis", baslik: "Çıkan", hizala: "right", genislik: 120, render: h => h.yon === "cikis"
                ? <b style={{ color: T.renk.hata, fontVariantNumeric: "tabular-nums" }}>−{fmtPara(h.tutar)}</b>
                : <span style={{ color: T.renk.metinPasif }}>—</span> },
              { anahtar: "bakiye", baslik: "Kasa", hizala: "right", genislik: 120, render: h =>
                <span style={{ fontFamily: T.font.mono, fontSize: 12.5, color: yuruyen[h.id] < 0 ? T.renk.hata : T.renk.metinSoluk }}>
                  {fmtPara(yuruyen[h.id])}</span> },
            ]} />
        </div>

        <Kart style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div style={{ fontSize: 10.5, fontFamily: T.font.mono, textTransform: "uppercase", letterSpacing: ".04em",
            color: T.renk.metinSoluk, fontWeight: 600, marginBottom: 12 }}>{ayAd} · giderler nereye gitti</div>
          {!ayOzet.kat.length ? <div style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif }}>Bu ay gider yok.</div>
            : ayOzet.kat.map(([k, t]) => (
              <div key={k} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: T.yazi.sm, marginBottom: 4 }}>
                  <span>{k}</span><b style={{ fontVariantNumeric: "tabular-nums" }}>{fmtPara(t)}</b>
                </div>
                <div style={{ height: 6, background: T.renk.yuzey, borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${(t / enBuyukKat) * 100}%`, height: "100%", background: T.renk.bakir, borderRadius: 3 }} />
                </div>
              </div>
            ))}
          {git && <div style={{ marginTop: 14, fontSize: 12, color: T.renk.metinPasif, lineHeight: 1.5 }}>
            Muhasebeye işlenen giderler <a href="#malitablo" onClick={e => { e.preventDefault(); git("malitablo"); }}
              style={{ color: T.renk.marka, fontWeight: 600 }}>Mali Tablo</a>'da gerçekleşen gider olarak görünür.
          </div>}
        </Kart>
      </div>

      <Modal acik={!!form} onKapat={() => setForm(null)} genislik={560}
        baslik={form?.yon === "giris" ? "Kasa girişini düzenle" : "Gideri düzenle"}
        altBar={<>
          {silebilir && form?.id && <Btn tur="tehlike" onClick={() => setSil(form)}>Sil</Btn>}
          <div style={{ flex: 1 }} />
          <Btn onClick={() => setForm(null)}>Vazgeç</Btn>
          <Btn tur="birincil" disabled={kay} onClick={() => kaydet(form, () => setForm(null))}>{kay ? "Kaydediliyor…" : "Kaydet"}</Btn>
        </>}>
        {form && <HareketAlanlari f={form} setF={setForm} projeSecenek={projeSecenek} />}
      </Modal>

      <OnayModal acik={!!silinecek} tehlike onHayir={() => setSil(null)} onEvet={sil}
        baslik="Kayıt silinsin mi?"
        mesaj={silinecek?.yon === "cikis" && silinecek?.muhasebeye
          ? "Kasa kaydı ve Muhasebe'deki aynı gider birlikte silinecek." : "Bu kasa kaydı kalıcı olarak silinecek."} />
    </>
  );
}

// ── Hızlı giriş şeridi: Para ekle / Gider düş ────────────────────────────────
function HizliGiris({ f, setF, kay, projeSecenek, onKaydet }) {
  const gider = f.yon === "cikis";
  const renk = gider ? T.renk.hata : T.renk.basari;
  const sec = yon => setF(h => (h.yon === yon ? h : { ...bos(yon), tarih: h.tarih }));
  return (
    <Kart style={{ marginBottom: 16, borderTop: `3px solid ${renk}` }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {[["giris", "＋ Kasaya para ekle", T.renk.basari, T.renk.basariAcik], ["cikis", "− Gider düş", T.renk.hata, T.renk.hataAcik]].map(([y, ad, r, z]) => (
          <button key={y} type="button" onClick={() => sec(y)} style={{
            padding: "8px 14px", borderRadius: T.r.tam, cursor: "pointer", fontWeight: 650, fontSize: T.yazi.md,
            border: `1px solid ${f.yon === y ? r : T.renk.cizgi}`, background: f.yon === y ? z : "#fff",
            color: f.yon === y ? r : T.renk.metinSoluk }}>{ad}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
        <div style={{ flex: "1 1 130px", minWidth: 0 }}>
          <Alan etiket="Tutar (₺)" zorunlu>
            <Giris inputMode="decimal" value={f.tutar} placeholder="0,00" autoFocus
              onChange={e => setF(h => ({ ...h, tutar: e.target.value }))}
              onKeyDown={e => e.key === "Enter" && onKaydet()}
              style={{ fontFamily: T.font.sayi, fontWeight: 650, fontSize: 16, color: renk }} />
          </Alan>
        </div>
        <div style={{ flex: "4 1 260px", minWidth: 0 }}>
          <Alan etiket={gider ? "Ne için harcandı?" : "Nereden geldi?"} zorunlu>
            <Giris value={f.aciklama} placeholder={gider ? "ör. Ostim'e kargo, lehim teli, öğle yemeği…" : "ör. Musa kasaya koydu"}
              onChange={e => setF(h => ({ ...h, aciklama: e.target.value }))}
              onKeyDown={e => e.key === "Enter" && onKaydet()} />
          </Alan>
        </div>
        <div style={{ flex: "1 1 160px", minWidth: 0 }}>
          <Alan etiket="Kategori">
            <Secim value={f.kategori} onChange={e => setF(h => ({ ...h, kategori: e.target.value }))}
              secenekler={(gider ? GIDER_KAT : GIRIS_KAT).map(k => [k, k])} bos={gider ? "Seç…" : false} />
          </Alan>
        </div>
        <div style={{ flex: "1 1 150px", minWidth: 0 }}>
          <Alan etiket="Tarih">
            <Giris type="date" value={f.tarih} onChange={e => setF(h => ({ ...h, tarih: e.target.value }))} />
          </Alan>
        </div>
        <div style={{ flex: "1 0 130px" }}>
          <Btn tur="basari" disabled={kay} onClick={onKaydet}
            style={{ height: 38, width: "100%", ...(gider ? { background: T.renk.hata, borderColor: T.renk.hata } : {}) }}>
            {kay ? "Kaydediliyor…" : gider ? "Gideri düş" : "Kasaya ekle"}
          </Btn>
        </div>
      </div>
      {gider && (
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
          <div style={{ width: 260, maxWidth: "100%" }}>
            <SecimAra deger={f.project_id} secenekler={projeSecenek} yer="Proje ara…" bos="Projeye bağlama (isteğe bağlı)"
              onSec={v => setF(h => ({ ...h, project_id: v }))} />
          </div>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: T.yazi.sm, color: T.renk.metinSoluk, cursor: "pointer" }}>
            <input type="checkbox" checked={f.muhasebeye} onChange={e => setF(h => ({ ...h, muhasebeye: e.target.checked }))} />
            Muhasebeye ve Mali Tablo'ya işle
          </label>
          <label style={{ fontSize: T.yazi.sm, color: T.renk.marka, cursor: "pointer", fontWeight: 600 }}>
            {f.dosya ? `📎 ${f.dosya.name}` : "📎 Fiş fotoğrafı ekle"}
            <input type="file" accept="image/*,application/pdf" style={{ display: "none" }}
              onChange={e => setF(h => ({ ...h, dosya: e.target.files?.[0] || null }))} />
          </label>
        </div>
      )}
    </Kart>
  );
}

// ── Düzenleme formu alanları ────────────────────────────────────────────────
function HareketAlanlari({ f, setF, projeSecenek }) {
  const gider = f.yon === "cikis";
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Satir>
        <Alan etiket="Tür">
          <Secim value={f.yon} bos={false} onChange={e => setF(h => ({ ...h, yon: e.target.value, kategori: "" }))}
            secenekler={[["giris", "Kasaya giriş"], ["cikis", "Gider (çıkış)"]]} />
        </Alan>
        <Alan etiket="Tutar (₺)" zorunlu>
          <Giris inputMode="decimal" value={f.tutar} onChange={e => setF(h => ({ ...h, tutar: e.target.value }))} />
        </Alan>
        <Alan etiket="Tarih">
          <Giris type="date" value={f.tarih} onChange={e => setF(h => ({ ...h, tarih: e.target.value }))} />
        </Alan>
      </Satir>
      <Alan etiket="Açıklama" zorunlu>
        <Giris value={f.aciklama} onChange={e => setF(h => ({ ...h, aciklama: e.target.value }))} />
      </Alan>
      <Alan etiket="Kategori">
        <Secim value={f.kategori} onChange={e => setF(h => ({ ...h, kategori: e.target.value }))}
          secenekler={(gider ? GIDER_KAT : GIRIS_KAT).map(k => [k, k])} bos="Seç…" />
      </Alan>
      {gider && <>
        <Alan etiket="Proje (isteğe bağlı)">
          <SecimAra deger={f.project_id} secenekler={projeSecenek} yer="Proje ara…" bos="Projeye bağlama"
            onSec={v => setF(h => ({ ...h, project_id: v }))} />
        </Alan>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: T.yazi.sm, cursor: "pointer" }}>
          <input type="checkbox" checked={!!f.muhasebeye} onChange={e => setF(h => ({ ...h, muhasebeye: e.target.checked }))} />
          Muhasebeye ve Mali Tablo'ya işle
        </label>
      </>}
      <Alan etiket="Fiş / belge">
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: T.yazi.sm }}>
          {f.belge_url && <a href={f.belge_url} target="_blank" rel="noreferrer" style={{ color: T.renk.marka, fontWeight: 600 }}>Mevcut fiş ↗</a>}
          <input type="file" accept="image/*,application/pdf" onChange={e => setF(h => ({ ...h, dosya: e.target.files?.[0] || null }))} />
        </div>
      </Alan>
    </div>
  );
}
