// ─────────────────────────────────────────────────────────────────────────────
// GÖRÜŞME EKRANI — satışçının "kopya kâğıdı".
//
// Firmayı seç → üstte iletişim, istekler, son görüşmeler; altında o firmaya
// bağlanmış teknik bilgiler (tek tıkla tam metin). Teknik bilgisi az olan
// satışçı konuşma sırasında buradan okur.
//   · Bağla: tüm teknik bilgilerde ara, "neden önemli" notuyla bağla.
//   · Önerilen: firmanın istek/notlarında geçen kelimelerle eşleşen bilgiler.
//   · Görüşme notu: konuşurken yazılır, takip günlüğüne düşer.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useMemo, useCallback } from "react";
import { api } from "../services/api";
import { T } from "../ui/theme";
import { Btn, Giris, Metin, Secim, Bos, Arama, fmtTarih, bugun, eslesir } from "../ui/kit";
import { Markdown } from "../ui/md";
import { BILGI_KATEGORI } from "./TeknikBilgi";
import { firmaBaglantilari, baglantiEkle } from "./bilgiBag";

const KAT_AD = Object.fromEntries(BILGI_KATEGORI);
const NOT_TIPLERI = [["telefon", "Telefon"], ["toplanti", "Toplantı"], ["ziyaret", "Ziyaret"], ["eposta", "E-posta"], ["not", "Not"]];
const DURAK = new Set(["ve", "ile", "için", "bir", "bu", "da", "de", "mi", "ne", "çok", "daha", "gibi", "olan", "olarak",
  "the", "and", "for", "var", "yok", "ama", "veya", "ya", "kadar", "sonra", "önce", "ise"]);

const kelimeler = metin => new Set((metin || "").toLocaleLowerCase("tr-TR")
  .split(/[^0-9a-zçğıöşü]+/i).filter(w => w.length >= 3 && !DURAK.has(w)));

export default function Gorusme({ adaylar, musteriler, baglar, setBaglar, tabloHazir, yetkiVar, goster, git, profil, baslangic }) {
  const [makaleler, setMakaleler] = useState([]);
  const [secim, setSecim] = useState(baslangic || "");
  const [ara, setAra] = useState("");
  const [detay, setDetay] = useState(null);       // { istekler, icerik, notlar[] }
  const [acik, setAcik] = useState({});           // makale id → tam metin açık mı
  const [bagAra, setBagAra] = useState("");
  const [bagNot, setBagNot] = useState("");
  const [gNot, setGNot] = useState({ tip: "telefon", icerik: "" });
  const [bekle, setBekle] = useState(false);

  const baglayabilir = yetkiVar("crm", "duzenle") || yetkiVar("bilgi", "duzenle");
  const notYazabilir = yetkiVar("crm", "duzenle");

  useEffect(() => { if (baslangic) setSecim(baslangic); }, [baslangic]);

  useEffect(() => {
    if (!yetkiVar("bilgi")) return;
    api.list("bilgi_makaleleri", { select: "id,baslik,kategori,etiketler,icerik,sabit,updated_at", order: "baslik.asc", limit: 3000 })
      .then(setMakaleler).catch(e => goster("Teknik bilgiler yüklenemedi: " + e.message, "hata"));
  }, [yetkiVar, goster]);

  // Firma listesi: aktif potansiyeller, müşteriler, kayıplar
  const firmalar = useMemo(() => {
    const bagliCari = new Set(adaylar.filter(l => l.company_id).map(l => l.company_id));
    const say = (lid, cid) => firmaBaglantilari(baglar, lid, cid).length;
    const l = adaylar.map(x => ({ anahtar: `l:${x.id}`, ad: x.ad, lead: x, companyId: x.company_id,
      tur: x.company_id || x.sonuc === "olumlu" ? "musteri" : x.sonuc === "olumsuz" ? "kayip" : "potansiyel",
      bilgi: say(x.id, x.company_id) }));
    const c = musteriler.filter(m => !bagliCari.has(m.id)).map(m => ({ anahtar: `c:${m.id}`, ad: m.unvan, cari: m,
      companyId: m.id, tur: "musteri", bilgi: say(null, m.id) }));
    const sira = { potansiyel: 0, musteri: 1, kayip: 2 };
    return [...l, ...c].sort((a, b) => sira[a.tur] - sira[b.tur] || a.ad.localeCompare(b.ad, "tr"));
  }, [adaylar, musteriler, baglar]);

  const gorunen = firmalar.filter(f => !ara || eslesir(`${f.ad} ${f.lead?.yetkili || ""} ${f.lead?.il || f.cari?.il || ""}`, ara));
  const f = firmalar.find(x => x.anahtar === secim) || null;
  const leadId = f?.lead?.id || null;

  // Seçili firmanın istekleri ve son görüşmeleri
  const detayYukle = useCallback(async () => {
    if (!leadId) { setDetay(null); return; }
    try {
      const [[l], n] = await Promise.all([
        api.list("leads", { select: "istekler,icerik", eq: { id: leadId }, limit: 1 }),
        api.list("lead_notes", { eq: { lead_id: leadId }, order: "tarih.desc,id.desc", limit: 5 }),
      ]);
      setDetay({ istekler: l?.istekler || "", icerik: l?.icerik || "", notlar: n });
    } catch { setDetay(null); }
  }, [leadId]);
  useEffect(() => { detayYukle(); setAcik({}); setBagAra(""); }, [detayYukle]);

  const companyId = f?.companyId || null;
  const bagli = useMemo(() => (f ? firmaBaglantilari(baglar, leadId, companyId) : []), [f, baglar, leadId, companyId]);
  const bagliIds = useMemo(() => new Set(bagli.map(b => b.makale_id)), [bagli]);
  const makaleMap = useMemo(() => Object.fromEntries(makaleler.map(m => [m.id, m])), [makaleler]);

  // Öneri: firmanın metnindeki kelimeler ↔ bilgi başlık/etiketleri
  const oneriler = useMemo(() => {
    if (!f) return [];
    const k = kelimeler([f.ad, f.lead?.sonraki_adim, detay?.istekler, detay?.icerik,
      ...(detay?.notlar || []).map(n => n.icerik)].join(" "));
    if (!k.size) return [];
    return makaleler.filter(m => !bagliIds.has(m.id)).map(m => {
      const mk = kelimeler(`${m.baslik} ${(m.etiketler || []).join(" ")}`);
      const ortak = [...mk].filter(w => k.has(w));
      return { m, ortak };
    }).filter(x => x.ortak.length).sort((a, b) => b.ortak.length - a.ortak.length).slice(0, 4);
  }, [f, detay, makaleler, bagliIds]);

  const aramaSonuc = bagAra.trim()
    ? makaleler.filter(m => !bagliIds.has(m.id) && eslesir(`${m.baslik} ${(m.etiketler || []).join(" ")} ${m.icerik}`, bagAra)).slice(0, 8)
    : [];

  async function bagla(m) {
    setBekle(true);
    try {
      const hedef = leadId ? `l:${leadId}` : `c:${f.companyId}`;
      const b = await baglantiEkle(m.id, hedef, bagNot.trim());
      setBaglar(x => [...x, b]); setBagNot(""); setBagAra("");
      setAcik(a => ({ ...a, [m.id]: true }));
    } catch (e) { goster("Bağlanamadı: " + e.message, "hata"); }
    finally { setBekle(false); }
  }
  async function kopar(b) {
    try { await api.remove("bilgi_baglantilari", b.id); setBaglar(x => x.filter(y => y.id !== b.id)); }
    catch (e) { goster(e.message, "hata"); }
  }
  async function notKaydet() {
    if (!gNot.icerik.trim()) return;
    setBekle(true);
    try {
      await api.insert("lead_notes", { lead_id: leadId, tarih: bugun(), tip: gNot.tip, icerik: gNot.icerik.trim(), yazan_id: profil?.id || null });
      setGNot(g => ({ ...g, icerik: "" })); await detayYukle();
      goster("Görüşme notu kaydedildi", "basari");
    } catch (e) { goster("Not kaydedilemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  const iletisim = f?.lead || f?.cari || {};

  return (
    <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
      {/* SOL: firma seçici */}
      <div style={{ width: 290, flexShrink: 0, flexGrow: 1, maxWidth: 360 }}>
        <Arama deger={ara} onDegisim={setAra} yer="Kiminle görüşeceksin?" genislik="100%" />
        <div style={{ marginTop: 10, background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg,
          maxHeight: "calc(100vh - 290px)", minHeight: 200, overflowY: "auto" }}>
          {!gorunen.length && <div style={{ padding: 20, textAlign: "center", color: T.renk.metinPasif, fontSize: T.yazi.md }}>Firma yok</div>}
          {gorunen.map((x, i) => (
            <div key={x.anahtar} onClick={() => setSecim(x.anahtar)}
              style={{ padding: "10px 13px", cursor: "pointer", borderTop: i ? `1px solid ${T.renk.cizgi}` : "none",
                background: x.anahtar === secim ? T.renk.markaAcik : "#fff", display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: 4, flexShrink: 0,
                background: x.tur === "potansiyel" ? T.renk.mor : x.tur === "musteri" ? T.renk.basari : T.renk.metinPasif }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: T.yazi.md, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.ad}</div>
                <div style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif }}>
                  {x.tur === "potansiyel" ? "Potansiyel" : x.tur === "musteri" ? "Müşteri" : "Kaybedildi"}
                  {x.lead?.sonraki_tarih && x.tur === "potansiyel" ? ` · ${fmtTarih(x.lead.sonraki_tarih)}` : ""}
                </div>
              </div>
              {x.bilgi > 0 && <span title="Bağlı teknik bilgi" style={{ fontSize: 11, fontWeight: 700, color: T.renk.bakir,
                background: T.renk.bakirAcik, borderRadius: T.r.tam, padding: "2px 7px" }}>📘 {x.bilgi}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* SAĞ: görüşme kartı */}
      <div style={{ flex: "999 1 520px", minWidth: 0 }}>
        {!f ? (
          <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg }}>
            <Bos ikon="☎" baslik="Görüşmeden önce firmayı seç"
              aciklama="Firmanın iletişim bilgileri, istekleri, son görüşmeleri ve konuşmada lazım olacak teknik bilgiler tek ekranda açılır." />
          </div>
        ) : (
          <>
            {/* Firma kartı */}
            <div style={{ background: T.renk.yan, color: "#fff", borderRadius: T.r.lg, padding: "18px 22px", marginBottom: 14,
              backgroundImage: "radial-gradient(rgba(255,255,255,.06) 1px, transparent 1.2px)", backgroundSize: "18px 18px" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontFamily: T.font.baslik, fontSize: 24, fontWeight: 650 }}>{f.ad}</div>
                  <div style={{ fontSize: 13, color: "#b9d0c8", marginTop: 4 }}>
                    {[iletisim.yetkili || iletisim.ilgili_kisi, iletisim.il].filter(Boolean).join(" · ") || "Yetkili bilgisi yok"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {iletisim.telefon && <a href={`tel:${iletisim.telefon.replace(/[^\d+]/g, "")}`} style={koyuBtn}>☎ {iletisim.telefon}</a>}
                  {iletisim.email && <a href={`mailto:${iletisim.email}`} style={koyuBtn}>✉ {iletisim.email}</a>}
                  {leadId && <button onClick={() => git?.("musteriler", { leadId })} style={{ ...koyuBtn, cursor: "pointer" }}>Not sayfası →</button>}
                </div>
              </div>
              {f.lead?.sonraki_adim && f.tur === "potansiyel" && (
                <div style={{ marginTop: 12, fontSize: 13, background: "rgba(255,255,255,.08)", borderRadius: T.r.md, padding: "8px 12px" }}>
                  <span style={{ color: T.renk.bakir, fontWeight: 700 }}>Sonraki adım:</span> {f.lead.sonraki_adim}
                  {f.lead.sonraki_tarih && <span style={{ color: "#b9d0c8" }}> · {fmtTarih(f.lead.sonraki_tarih)}</span>}
                </div>
              )}
            </div>

            <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", marginBottom: 14 }}>
              <Kutu baslik="Müşterinin istekleri">
                {detay?.istekler ? <div style={{ fontSize: 13.5, lineHeight: 1.6 }}><Markdown metin={detay.istekler} /></div>
                  : <span style={{ fontSize: T.yazi.md, color: T.renk.metinPasif }}>{leadId ? "Yazılmamış." : "Takip kaydı yok."}</span>}
              </Kutu>
              <Kutu baslik="Son görüşmeler">
                {!detay?.notlar?.length ? <span style={{ fontSize: T.yazi.md, color: T.renk.metinPasif }}>Kayıt yok.</span>
                  : detay.notlar.slice(0, 3).map(n => (
                    <div key={n.id} style={{ fontSize: 12.5, padding: "5px 0", borderBottom: `1px dashed ${T.renk.cizgi}` }}>
                      <b style={{ color: T.renk.metinSoluk }}>{fmtTarih(n.tarih)}</b>{" "}
                      <span style={{ color: T.renk.metinPasif }}>{NOT_TIPLERI.find(t => t[0] === n.tip)?.[1]}</span>
                      <div style={{ marginTop: 2, whiteSpace: "pre-wrap" }}>{n.icerik.length > 220 ? n.icerik.slice(0, 220) + "…" : n.icerik}</div>
                    </div>
                  ))}
              </Kutu>
            </div>

            {/* Teknik bilgiler */}
            <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, padding: "16px 18px", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <b style={{ fontFamily: T.font.baslik, fontSize: 17, flex: 1 }}>Konuşmada lazım olacak teknik bilgiler</b>
                <span style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif }}>{bagli.length} bağlı</span>
              </div>
              {!tabloHazir ? (
                <div style={{ fontSize: T.yazi.md, color: T.renk.uyari }}>Bu özellik için veritabanında db/08_bilgi_baglanti.sql çalıştırılmalı.</div>
              ) : !bagli.length ? (
                <div style={{ fontSize: T.yazi.md, color: T.renk.metinPasif, padding: "6px 0 10px" }}>
                  Bu firmaya henüz teknik bilgi bağlanmadı. Aşağıdan ara ve bağla.</div>
              ) : bagli.map(b => {
                const m = makaleMap[b.makale_id];
                if (!m) return null;
                const ac = !!acik[m.id];
                return (
                  <div key={b.id} style={{ border: `1px solid ${ac ? T.renk.marka : T.renk.cizgi}`, borderRadius: T.r.md, marginBottom: 8, overflow: "hidden" }}>
                    <div onClick={() => setAcik(a => ({ ...a, [m.id]: !ac }))} style={{ display: "flex", alignItems: "center", gap: 10,
                      padding: "10px 12px", cursor: "pointer", background: ac ? T.renk.markaAcik : "#fff" }}>
                      <span style={{ fontSize: 12, color: T.renk.marka, width: 12 }}>{ac ? "▾" : "▸"}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{m.baslik}</div>
                        <div style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif }}>
                          {KAT_AD[m.kategori] || m.kategori}{(m.etiketler || []).map(e => ` #${e}`).join("")}</div>
                        {b.notu && <div style={{ fontSize: 12.5, color: T.renk.bakir, marginTop: 3 }}>💡 {b.notu}</div>}
                      </div>
                      <button onClick={e => { e.stopPropagation(); git?.("bilgi", { makaleId: m.id }); }} title="Teknik Bilgiler'de aç"
                        style={{ border: "none", background: "none", cursor: "pointer", color: T.renk.marka, fontSize: 12.5 }}>Aç ↗</button>
                      {baglayabilir && <button onClick={e => { e.stopPropagation(); kopar(b); }} title="Bağlantıyı kaldır"
                        style={{ border: "none", background: "none", cursor: "pointer", color: T.renk.metinPasif, fontSize: 15 }}>×</button>}
                    </div>
                    {ac && <div style={{ padding: "4px 18px 14px 34px", fontSize: 14, lineHeight: 1.7, borderTop: `1px solid ${T.renk.cizgi}` }}>
                      <Markdown metin={m.icerik} bosMetin="Bu bilgi boş." /></div>}
                  </div>
                );
              })}

              {tabloHazir && baglayabilir && (
                <div style={{ marginTop: 12, borderTop: `1px dashed ${T.renk.cizgi}`, paddingTop: 12 }}>
                  {oneriler.length > 0 && (
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: T.renk.metinPasif, fontFamily: T.font.mono, textTransform: "uppercase", marginBottom: 6 }}>
                        Önerilen (firmanın notlarındaki kelimelerden)</div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {oneriler.map(({ m, ortak }) => (
                          <button key={m.id} onClick={() => bagla(m)} disabled={bekle} title={`Eşleşen: ${ortak.join(", ")}`}
                            style={{ border: `1px dashed ${T.renk.bakir}`, background: T.renk.bakirAcik, color: T.renk.metin,
                              borderRadius: T.r.tam, padding: "5px 11px", fontSize: 12.5, cursor: "pointer" }}>+ {m.baslik}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ flex: "2 1 240px" }}><Giris value={bagAra} onChange={e => setBagAra(e.target.value)}
                      placeholder="Teknik bilgi ara ve bağla (ör. harness, kablaj, test)" /></div>
                    <div style={{ flex: "1 1 200px" }}><Giris value={bagNot} onChange={e => setBagNot(e.target.value)}
                      placeholder="Satışçıya not (isteğe bağlı): neden önemli?" /></div>
                  </div>
                  {bagAra.trim() && (
                    <div style={{ marginTop: 6, border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.md, overflow: "hidden" }}>
                      {!aramaSonuc.length ? <div style={{ padding: 12, fontSize: T.yazi.md, color: T.renk.metinPasif }}>
                        Eşleşen bilgi yok. <span style={{ color: T.renk.marka, cursor: "pointer" }}
                          onClick={() => git?.("bilgi", { yeni: true })}>Yeni teknik bilgi yaz →</span></div>
                        : aramaSonuc.map(m => (
                          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderTop: `1px solid ${T.renk.cizgi}` }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 550, fontSize: T.yazi.md }}>{m.baslik}</div>
                              <div style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif }}>{KAT_AD[m.kategori] || m.kategori}</div>
                            </div>
                            <Btn boyut="sm" tur="birincil" onClick={() => bagla(m)} disabled={bekle}>Bağla</Btn>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Konuşurken not */}
            {leadId && notYazabilir && (
              <Kutu baslik="Görüşme notu (konuşurken yaz)">
                <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                  <div style={{ width: 150 }}><Secim bos={false} value={gNot.tip} secenekler={NOT_TIPLERI}
                    onChange={e => setGNot(g => ({ ...g, tip: e.target.value }))} /></div>
                  <span style={{ fontSize: T.yazi.sm, color: T.renk.metinPasif, alignSelf: "center" }}>{fmtTarih(bugun())}</span>
                </div>
                <Metin value={gNot.icerik} satir={4} placeholder="Ne konuşuldu, ne istedi, ne sözü verildi?"
                  onChange={e => setGNot(g => ({ ...g, icerik: e.target.value }))} />
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                  <Btn tur="birincil" onClick={notKaydet} disabled={bekle || !gNot.icerik.trim()}>Notu kaydet</Btn>
                </div>
              </Kutu>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const koyuBtn = { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: T.r.tam,
  background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.16)", color: "#fff", fontSize: 12.5, textDecoration: "none" };

function Kutu({ baslik, children }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, padding: "14px 16px" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: T.renk.metinPasif, fontFamily: T.font.mono,
        textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 8 }}>{baslik}</div>
      {children}
    </div>
  );
}
