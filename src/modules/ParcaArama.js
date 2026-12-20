// ─────────────────────────────────────────────────────────────────────────────
// PARÇA ARAMA — üretici parça numarasıyla distribütör arama.
//
// · Kaynaklar (Edge Function supabase/functions/parca-ara):
//     Mouser + DigiKey  → ücretsiz, her aramada (günde yüzlerce sorgu)
//     Octopart (Nexar)  → ücretsiz kota çok sınırlı; yalnız düğmeyle, 3'er sonuç
// · Aynı parça tek kartta birleşir: satıcı stok/fiyat (1 / 100 / 1000), yaşam döngüsü, datasheet.
// · Bu MPN'in Malzeme kartı varsa gösterir; yoksa "Kart aç" formu doldurur.
// · Son aramalar tarayıcıda saklanır.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useMemo } from "react";
import { api, edgeFn } from "../services/api";
import { T } from "../ui/theme";
import { Baslik, Btn, Giris, Bos, Rozet, fmtSayi } from "../ui/kit";
import { aramaBaglantilari } from "./Malzeme";

const SON_KEY = "parca_son_aramalar";
const sonlariOku = () => { try { return JSON.parse(localStorage.getItem(SON_KEY)) || []; } catch { return []; } };
const normal = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const para = f => (f ? `${f.fiyat.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} ${f.para === "USD" ? "$" : f.para === "EUR" ? "€" : f.para}` : "—");

// Satıcılar arasında en düşük birim fiyat (aynı para birimi varsayımıyla, USD)
const enIyi = (saticilar = [], alan) => saticilar.map(x => x[alan]).filter(Boolean)
  .sort((a, b) => a.fiyat - b.fiyat)[0] || null;
const KAYNAK_AD = { mouser: "Mouser", digikey: "DigiKey", octopart: "Octopart" };
const OCT_ADIM = 3;

// Aynı MPN + üretici → tek kart; satıcılar birleşir (sunucudaki birleştirmenin eşi)
function birlestir(eski, yeni, aranan) {
  const m = new Map();
  [...eski, ...yeni].forEach(p => {
    const k = normal(p.mpn) + "|" + normal(String(p.uretici || "").split(/\s+/)[0]);
    const e = m.get(k);
    if (!e) { m.set(k, { ...p, saticilar: [...(p.saticilar || [])], kaynak: [...(p.kaynak || [])] }); return; }
    (p.saticilar || []).forEach(sa => { if (!e.saticilar.some(x => normal(x.ad) === normal(sa.ad))) e.saticilar.push(sa); });
    ["aciklama", "kategori", "datasheet", "url", "yasam", "kilif", "medyanFiyat"].forEach(a => { e[a] = e[a] || p[a]; });
    if ((p.ozellikler || []).length > (e.ozellikler || []).length) e.ozellikler = p.ozellikler;
    e.kaynak = [...new Set([...e.kaynak, ...(p.kaynak || [])])];
    e.stok = Math.max(e.stok || 0, p.stok || 0, e.saticilar.reduce((t, x) => t + (x.stok || 0), 0));
  });
  const a = normal(aranan);
  return [...m.values()].sort((x, y) => (Number(normal(y.mpn) === a) - Number(normal(x.mpn) === a))
    || (Number(normal(y.mpn).startsWith(a)) - Number(normal(x.mpn).startsWith(a))) || ((y.stok || 0) - (x.stok || 0)));
}

const YASAM_RENK = { Production: [T.renk.basari, T.renk.basariAcik], Active: [T.renk.basari, T.renk.basariAcik],
  NRND: [T.renk.uyari, T.renk.uyariAcik], "Not Recommended for New Designs": [T.renk.uyari, T.renk.uyariAcik],
  EOL: [T.renk.hata, T.renk.hataAcik], Obsolete: [T.renk.hata, T.renk.hataAcik] };

export default function ParcaArama({ yetkiVar, goster, git }) {
  const [q, setQ] = useState("");
  const [sonuc, setSonuc] = useState(null);       // { aranan, kaynaklar, parcalar, octopartToplam, octSonraki }
  const [octBekle, setOctBekle] = useState(false);
  const [durum, setDurum] = useState("bos");      // bos | yukleniyor | tamam | kurulu_degil | hata
  const [hata, setHata] = useState("");
  const [acik, setAcik] = useState(null);
  const [son, setSon] = useState(sonlariOku);
  const [kartlar, setKartlar] = useState([]);

  useEffect(() => {
    if (!yetkiVar("malzeme")) return;
    api.list("materials", { select: "id,malzeme_kodu,malzeme_adi,uretici_parca_no", limit: 10000 })
      .then(setKartlar).catch(() => {});
  }, [yetkiVar]);
  const kartMap = useMemo(() => {
    const m = {}; kartlar.forEach(k => { if (k.uretici_parca_no) m[normal(k.uretici_parca_no)] = k; }); return m;
  }, [kartlar]);

  async function ara(metin) {
    const aranan = (metin ?? q).trim();
    if (aranan.length < 2) return;
    setQ(aranan); setDurum("yukleniyor"); setHata(""); setAcik(null);
    const yeniSon = [aranan, ...son.filter(s => s.toUpperCase() !== aranan.toUpperCase())].slice(0, 8);
    setSon(yeniSon); localStorage.setItem(SON_KEY, JSON.stringify(yeniSon));
    try {
      const d = await edgeFn("parca-ara", { q: aranan });
      const k = d.kaynaklar || {};
      const hicKaynakYok = Object.values(k).every(x => ["anahtar_yok", "sorulmadi"].includes(x?.durum));
      if (hicKaynakYok && !d.parcalar?.length) { setSonuc({ aranan, parcalar: [] }); setDurum("kurulu_degil"); return; }
      setSonuc({ aranan, kaynaklar: k, parcalar: d.parcalar || [], octopartToplam: d.octopartToplam || 0,
        octSonraki: k.octopart?.durum === "tamam" ? (d.octopartStart || 0) + (k.octopart.sayi || 0) : 0 });
      setDurum("tamam");
      if (d.parcalar?.length) setAcik(0);
    } catch (e) {
      setSonuc({ aranan, parcalar: [] });
      if (e.kod === "kurulu_degil" || e.kod === "anahtar_yok") setDurum("kurulu_degil");
      else { setDurum("hata"); setHata(e.message); }
    }
  }

  // Octopart'tan 3'er sonuç (ücretsiz kota parça başına düşer)
  async function octopartGetir() {
    setOctBekle(true);
    try {
      const d = await edgeFn("parca-ara", { q: sonuc.aranan, octopart: { start: sonuc.octSonraki || 0, limit: OCT_ADIM } });
      const op = d.kaynaklar?.octopart || {};
      const yeniOct = (d.parcalar || []).filter(p => (p.kaynak || []).includes("octopart"))
        .map(p => ({ ...p, saticilar: p.saticilar, kaynak: ["octopart"] }));
      setSonuc(s => ({ ...s, kaynaklar: { ...s.kaynaklar, octopart: op },
        octopartToplam: d.octopartToplam || s.octopartToplam,
        octSonraki: (s.octSonraki || 0) + (op.sayi || 0),
        parcalar: birlestir(s.parcalar, yeniOct, s.aranan) }));
      if (op.durum !== "tamam") goster?.(`Octopart: ${op.mesaj || op.durum}`, "hata");
    } catch (e) { goster?.("Octopart sorgusu başarısız: " + e.message, "hata"); }
    finally { setOctBekle(false); }
  }

  function kartAc(p) {
    git?.("malzeme", { yeni: {
      malzeme_adi: (p.aciklama || p.mpn).slice(0, 120), uretici: p.uretici || "", marka: p.uretici || "",
      uretici_parca_no: p.mpn, datasheet_url: p.datasheet || "", kilif: p.kilif || "",
      aciklama: p.kategori ? `${p.kategori}${p.aciklama ? " · " + p.aciklama : ""}` : (p.aciklama || ""),
      yasam_dongusu: /obsolete/i.test(p.yasam || "") ? "obsolete" : /eol|end of life/i.test(p.yasam || "") ? "eol"
        : /nrnd|not recommended/i.test(p.yasam || "") ? "nrnd" : "aktif",
    } });
  }

  return (
    <>
      <Baslik ust="Ana veri" aciklama="Mouser ve DigiKey'de (isteğe bağlı Octopart) üretici parça numarası ara: stok, fiyat, yaşam döngüsü, datasheet">
        Parça Arama
      </Baslik>

      <div style={{ background: T.renk.yan, borderRadius: T.r.lg, padding: "20px 22px", marginBottom: 16,
        backgroundImage: "radial-gradient(rgba(255,255,255,.06) 1px, transparent 1.2px)", backgroundSize: "18px 18px" }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 320px" }}>
            <Giris value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && ara()}
              placeholder="Üretici parça numarası (ör. STM32F103C8T6, LM358, 1N4148W)" autoFocus
              style={{ fontSize: 16, padding: "12px 14px", fontFamily: T.font.mono }} />
          </div>
          <Btn tur="birincil" boyut="lg" onClick={() => ara()} disabled={durum === "yukleniyor" || q.trim().length < 2}
            style={{ background: T.renk.bakir, borderColor: T.renk.bakir }}>
            {durum === "yukleniyor" ? "Aranıyor…" : "Ara"}</Btn>
        </div>
        {son.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
            <span style={{ fontSize: 11, color: "#9fb8b0", fontFamily: T.font.mono }}>SON:</span>
            {son.map(s => (
              <button key={s} onClick={() => ara(s)} style={{ border: "1px solid rgba(255,255,255,.15)", background: "rgba(255,255,255,.06)",
                color: "#e2ece8", borderRadius: T.r.tam, padding: "3px 10px", fontSize: 12, cursor: "pointer", fontFamily: T.font.mono }}>{s}</button>
            ))}
          </div>
        )}
      </div>

      {durum === "bos" && (
        <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg }}>
          <Bos ikon="⌕" baslik="Bir parça numarası ara"
            aciklama="Sonuçta distribütörlerin stok ve fiyatlarını, yaşam döngüsünü ve datasheet'i görürsün. Beğendiğin parçadan tek tıkla Malzeme kartı açabilirsin." />
        </div>
      )}

      {durum === "kurulu_degil" && (
        <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, padding: "18px 22px" }}>
          <div style={{ fontWeight: 650, fontSize: 15, marginBottom: 6 }}>Parça arama bağlantısı henüz kurulmadı</div>
          <div style={{ fontSize: T.yazi.md, color: T.renk.metinSoluk, lineHeight: 1.65, marginBottom: 12 }}>
            Sonuçları bu sayfada görmek için Supabase'de <code>parca-ara</code> fonksiyonu ve en az bir kaynağın anahtarı (Mouser ya da DigiKey ücretsiz) gerekiyor
            (kurulum adımları <code>supabase/functions/parca-ara/index.ts</code> dosyasının başında). O zamana kadar
            “{sonuc?.aranan}” için doğrudan distribütörlere bakabilirsin:
          </div>
          <Baglantilar mpn={sonuc?.aranan} />
          {kartMap[normal(sonuc?.aranan)] && <KartVar k={kartMap[normal(sonuc?.aranan)]} git={git} />}
        </div>
      )}

      {durum === "hata" && (
        <div style={{ background: T.renk.hataAcik, color: T.renk.hata, borderRadius: T.r.lg, padding: "14px 18px", fontSize: T.yazi.md }}>
          Arama başarısız: {hata}
          <div style={{ marginTop: 10 }}><Baglantilar mpn={sonuc?.aranan} /></div>
        </div>
      )}

      {durum === "tamam" && sonuc && (
        <>
          <div style={{ fontSize: T.yazi.sm, color: T.renk.metinSoluk, margin: "0 2px 10px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span>“{sonuc.aranan}” · {sonuc.parcalar.length} parça</span>
            {Object.entries(sonuc.kaynaklar || {}).map(([k, v]) => <KaynakCip key={k} ad={KAYNAK_AD[k] || k} v={v} />)}
            <span style={{ marginLeft: "auto" }}><Baglantilar mpn={sonuc.aranan} kucuk /></span>
          </div>
          {sonuc.kaynaklar?.octopart?.durum !== "anahtar_yok" && (sonuc.kaynaklar?.octopart?.durum === "sorulmadi"
            || sonuc.octSonraki < (sonuc.octopartToplam || 0)) && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: T.renk.bakirAcik,
              borderRadius: T.r.md, padding: "9px 14px", marginBottom: 10, fontSize: T.yazi.md }}>
              <span style={{ flex: 1, minWidth: 220 }}>
                {sonuc.kaynaklar?.octopart?.durum === "sorulmadi"
                  ? "Bulamadığın ya da daha çok satıcı görmek istediğin parça için Octopart'a da sorabilirsin."
                  : `Octopart'ta ${fmtSayi(sonuc.octopartToplam)} eşleşme var, ${sonuc.octSonraki} tanesi getirildi.`}
                <span style={{ color: T.renk.metinSoluk }}> Her sonuç ücretsiz Octopart kotasından 1 parça düşer.</span>
              </span>
              <Btn boyut="sm" onClick={octopartGetir} disabled={octBekle}>
                {octBekle ? "Getiriliyor…" : sonuc.kaynaklar?.octopart?.durum === "sorulmadi" ? `Octopart'tan ${OCT_ADIM} sonuç getir` : `${OCT_ADIM} tane daha`}</Btn>
            </div>
          )}
          {!sonuc.parcalar.length && <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg }}>
            <Bos ikon="∅" baslik="Sonuç yok" aciklama="Numarayı kısaltmayı dene (ör. paket/sarım eki olmadan)." /></div>}
          {sonuc.parcalar.map((p, i) => (
            <ParcaKarti key={`${p.mpn}-${i}`} p={p} acik={acik === i} onAc={() => setAcik(acik === i ? null : i)}
              kart={kartMap[normal(p.mpn)]} onKartAc={yetkiVar("malzeme", "ekle") ? () => kartAc(p) : null} git={git} />
          ))}
          <div style={{ fontSize: 11, color: T.renk.metinPasif, marginTop: 8 }}>Veri: Mouser, DigiKey{sonuc.kaynaklar?.octopart?.durum === "tamam" ? ", Octopart / Altium Nexar" : ""}. Fiyatlar distribütör liste fiyatıdır (USD, KDV hariç).</div>
        </>
      )}
    </>
  );
}

function KaynakCip({ ad, v }) {
  const [r, z, m] = v?.durum === "tamam" ? [T.renk.basari, T.renk.basariAcik, `${ad} ✓ ${v.sayi}`]
    : v?.durum === "anahtar_yok" ? [T.renk.metinPasif, T.renk.yuzey, `${ad}: anahtar yok`]
    : v?.durum === "sorulmadi" ? [T.renk.metinPasif, T.renk.yuzey, `${ad}: sorulmadı`]
    : v?.durum === "kota" ? [T.renk.uyari, T.renk.uyariAcik, `${ad}: kota doldu`]
    : [T.renk.hata, T.renk.hataAcik, `${ad}: hata`];
  return <span title={v?.mesaj || ""} style={{ fontSize: 11.5, fontWeight: 600, padding: "2px 9px", borderRadius: T.r.tam, color: r, background: z }}>{m}</span>;
}

function Baglantilar({ mpn, kucuk }) {
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {aramaBaglantilari(mpn).map(([ad, url]) => (
        <a key={ad} href={url} target="_blank" rel="noreferrer" style={{ fontSize: kucuk ? 12 : 13, padding: kucuk ? "2px 8px" : "6px 12px",
          borderRadius: T.r.tam, border: `1px solid ${T.renk.cizgi}`, color: T.renk.marka, textDecoration: "none", background: "#fff", fontWeight: 600 }}>{ad} ↗</a>
      ))}
    </span>
  );
}

function KartVar({ k, git }) {
  return (
    <span onClick={() => git?.("malzeme")} style={{ display: "inline-block", marginTop: 10, fontSize: 12.5, cursor: "pointer",
      color: T.renk.basari, background: T.renk.basariAcik, borderRadius: T.r.tam, padding: "3px 10px", fontWeight: 600 }}>
      ✓ Malzeme kartı var: {k.malzeme_kodu}</span>
  );
}

function ParcaKarti({ p, acik, onAc, kart, onKartAc, git }) {
  const [yr, yz] = Object.entries(YASAM_RENK).find(([k]) => (p.yasam || "").toLowerCase().includes(k.toLowerCase()))?.[1]
    || [T.renk.metinSoluk, T.renk.yuzey];
  return (
    <div style={{ background: "#fff", border: `1px solid ${acik ? T.renk.marka : T.renk.cizgi}`, borderRadius: T.r.lg, marginBottom: 10, overflow: "hidden" }}>
      <div onClick={onAc} style={{ display: "flex", gap: 14, alignItems: "center", padding: "14px 18px", cursor: "pointer", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontFamily: T.font.mono, fontWeight: 650, fontSize: 15 }}>{p.mpn}</span>
            <span style={{ fontSize: T.yazi.md, color: T.renk.metinSoluk }}>{p.uretici}</span>
            {p.yasam && <Rozet renk={yr} zemin={yz}>{p.yasam}</Rozet>}
            {kart && <Rozet renk={T.renk.basari} zemin={T.renk.basariAcik}>Kartı var · {kart.malzeme_kodu}</Rozet>}
            <span style={{ fontSize: 11, color: T.renk.metinPasif }}>{(p.kaynak || []).map(k => KAYNAK_AD[k] || k).join(" · ")}</span>
          </div>
          <div style={{ fontSize: T.yazi.md, color: T.renk.metinSoluk, marginTop: 3 }}>{p.aciklama || "—"}</div>
        </div>
        <Kpi etiket="Toplam stok" deger={p.stok != null ? fmtSayi(p.stok) : "—"} renk={p.stok > 0 ? T.renk.basari : T.renk.hata} />
        <Kpi etiket="En iyi fiyat · 100 ad." deger={para(enIyi(p.saticilar, "f100") || enIyi(p.saticilar, "f1"))} />
        <div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
          {p.datasheet && /^https?:/.test(p.datasheet) && <a href={p.datasheet} target="_blank" rel="noreferrer"
            style={{ fontSize: 12.5, color: T.renk.marka, fontWeight: 600, padding: "6px 10px", textDecoration: "none" }}>Datasheet ↗</a>}
          {kart ? <Btn boyut="sm" onClick={() => git?.("malzeme")}>Karta git</Btn>
            : onKartAc && <Btn boyut="sm" tur="birincil" onClick={onKartAc}>+ Kart aç</Btn>}
        </div>
      </div>
      {acik && (
        <div style={{ borderTop: `1px solid ${T.renk.cizgi}`, padding: "12px 18px 16px", display: "grid", gap: 18,
          gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))" }}>
          <div>
            <div style={altBaslik}>Distribütörler</div>
            {!p.saticilar?.length ? <div style={{ fontSize: T.yazi.md, color: T.renk.metinPasif }}>Teklif yok.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead><tr style={{ color: T.renk.metinPasif, textAlign: "right" }}>
                  <th style={{ textAlign: "left", fontWeight: 600, padding: "4px 0" }}>Satıcı</th>
                  <th style={th}>Stok</th><th style={th}>1 ad.</th><th style={th}>100</th><th style={th}>1000</th></tr></thead>
                <tbody>{p.saticilar.map((s, i) => (
                  <tr key={i} style={{ borderTop: `1px solid ${T.renk.cizgi}` }}>
                    <td style={{ padding: "6px 0" }}>
                      {s.url && /^https?:/.test(s.url) ? <a href={s.url} target="_blank" rel="noreferrer" style={{ color: T.renk.metin }}>{s.ad}</a> : s.ad}
                      {s.yetkili && <span title="Yetkili distribütör" style={{ color: T.renk.basari, marginLeft: 4 }}>✓</span>}
                      {s.moq > 1 && <span style={{ color: T.renk.metinPasif, marginLeft: 6 }}>MOQ {fmtSayi(s.moq)}</span>}
                    </td>
                    <td style={{ ...td, color: s.stok > 0 ? T.renk.basari : T.renk.hata }}>{fmtSayi(s.stok)}</td>
                    <td style={td}>{para(s.f1)}</td><td style={td}>{para(s.f100)}</td><td style={td}>{para(s.f1000)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
          <div>
            <div style={altBaslik}>Özellikler</div>
            {!p.ozellikler?.length ? <div style={{ fontSize: T.yazi.md, color: T.renk.metinPasif }}>—</div>
              : p.ozellikler.map((o, i) => (
                <div key={i} style={{ display: "flex", gap: 10, fontSize: 12.5, padding: "4px 0", borderTop: i ? `1px dashed ${T.renk.cizgi}` : "none" }}>
                  <span style={{ color: T.renk.metinSoluk, flex: 1 }}>{o.ad}</span><b style={{ fontWeight: 550, textAlign: "right" }}>{o.deger}</b>
                </div>
              ))}
            {p.octopartUrl && /^https?:/.test(p.octopartUrl) && <a href={p.octopartUrl} target="_blank" rel="noreferrer"
              style={{ display: "inline-block", marginTop: 10, fontSize: 12.5, color: T.renk.marka, fontWeight: 600 }}>Octopart'ta aç ↗</a>}
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ etiket, deger, renk }) {
  return (
    <div style={{ minWidth: 110, textAlign: "right" }}>
      <div style={{ fontSize: 10.5, color: T.renk.metinPasif, fontFamily: T.font.mono, textTransform: "uppercase" }}>{etiket}</div>
      <div style={{ fontFamily: T.font.sayi, fontWeight: 650, fontSize: 17, color: renk || T.renk.metin }}>{deger}</div>
    </div>
  );
}

const altBaslik = { fontSize: 11, fontWeight: 700, color: T.renk.metinPasif, fontFamily: T.font.mono,
  textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 8 };
const th = { fontWeight: 600, padding: "4px 0 4px 10px" };
const td = { textAlign: "right", padding: "6px 0 6px 10px", whiteSpace: "nowrap" };
