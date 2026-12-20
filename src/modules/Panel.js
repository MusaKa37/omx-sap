// ─────────────────────────────────────────────────────────────────────────────
// PANEL — "bugün neye bakmalıyım?" ekranı.
//
// Üst sıra: bugün/gecikmiş işler · takip bekleyen müşteriler · aktif projeler ·
//           vadesi geçen alacak · bu ayın nakit planı.
// Altta: bugünkü işler (tek tıkla tamamla), müşteri takipleri, aktif projeler,
//        6 aylık kasa eğrisi, kritik stok.
// Her kart yetkiye göre görünür; veri yoksa sessizce gizlenir.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api } from "../services/api";
import { T, PROJE_TIPI_ETIKET } from "../ui/theme";
import { Kart, Baslik, Olcum, Tablo, Rozet, Ilerleme, Btn, Bos,
         fmtPara, fmtTarih, fmtSayi } from "../ui/kit";
import { hesapla, ayBasliklari } from "./nakitHesap";
import { gunEkle, bugunIso } from "./gorevSablon";

const AKTIF = ["devam", "beklemede", "onay_bekliyor"];

export default function Panel({ profil, yetkiVar, goster, git }) {
  const [yuk, setYuk] = useState(true);
  const [v, setV] = useState({ gorev: [], lead: [], proje: [], tx: [], malz: [], ayar: null, satir: [], hucre: [] });

  const yukle = useCallback(async () => {
    setYuk(true);
    const iste = (izin, t, q) => (izin ? api.list(t, q).catch(() => []) : Promise.resolve([]));
    const fin = yetkiVar("muhasebe");
    try {
      const [gorev, lead, proje, tx, malz, ayar, satir, hucre] = await Promise.all([
        iste(yetkiVar("gorev"), "gorevler", { eq: { durum: "acik" }, order: "son_tarih.asc.nullslast", limit: 500 }),
        iste(yetkiVar("crm"), "leads", { select: "id,ad,asama,tahmini_deger,cur,sonraki_adim,sonraki_tarih,son_gorusme,sonuc,company_id",
          eq: { sonuc: "potansiyel" }, limit: 2000 }),
        iste(yetkiVar("proje"), "projects", { select: "id,proje_kodu,proje_adi,tip,durum,termin,ilerleme_yuzde,musteri:companies(unvan)",
          order: "termin.asc.nullslast", limit: 300 }),
        iste(fin, "transactions", { select: "id,tip,yon,tarih,vade,tutar,tutar_try,odendi,company_id",
          in: { tip: ["fatura", "odeme", "tahsilat"] }, limit: 10000 }),
        iste(yetkiVar("malzeme"), "materials", { select: "id,malzeme_kodu,malzeme_adi,birim,stok_miktar,kritik_stok",
          gte: { kritik_stok: 0.0001 }, eq: { aktif: true }, limit: 2000 }),
        iste(fin, "nakit_ayarlar", { eq: { id: 1 }, limit: 1 }),
        iste(fin, "nakit_satirlari", { limit: 1000 }),
        iste(fin, "nakit_hucreleri", { limit: 10000 }),
      ]);
      setV({ gorev, lead: lead.filter(l => !l.company_id), proje, tx, malz, ayar: ayar[0] || null, satir, hucre });
    } catch (e) {
      goster("Panel verisi okunamadı: " + e.message, "hata");
    } finally { setYuk(false); }
  }, [yetkiVar, goster]);

  useEffect(() => { yukle(); }, [yukle]);

  const bugun = bugunIso();
  const d = useMemo(() => {
    const gecikmis = v.gorev.filter(g => g.son_tarih && g.son_tarih < bugun);
    const bugunku = v.gorev.filter(g => g.son_tarih === bugun);
    const yaklasan = v.gorev.filter(g => g.son_tarih && g.son_tarih > bugun
      && g.son_tarih <= gunEkle(bugun, Math.max(3, Number(g.hatirlat_gun) || 0)));
    const takip = v.lead.filter(l => !l.sonraki_tarih || l.sonraki_tarih <= gunEkle(bugun, 2))
      .sort((a, b) => String(a.sonraki_tarih || "0").localeCompare(String(b.sonraki_tarih || "0")));
    const deger = {};
    v.lead.forEach(l => { if (l.tahmini_deger) deger[l.cur || "TRY"] = (deger[l.cur || "TRY"] || 0) + Number(l.tahmini_deger); });
    const aktifProje = v.proje.filter(p => AKTIF.includes(p.durum));
    const gecikenProje = aktifProje.filter(p => p.termin && p.termin < bugun);
    // Cari bakiye (Muhasebe ile aynı kural): satış faturası alacak, tahsilat düşer;
    // alış faturası borç, ödeme düşer. Firma bazında net, yalnız pozitifler toplanır.
    const tl = t => Number(t.tutar_try ?? t.tutar) || 0;
    const bakiye = {};
    v.tx.forEach(t => {
      const b = (bakiye[t.company_id] ||= { alacak: 0, borc: 0 });
      if (t.yon === "satis") b.alacak += t.tip === "fatura" ? tl(t) : -tl(t);
      else b.borc += t.tip === "fatura" ? tl(t) : -tl(t);
    });
    const alacak = Object.values(bakiye).map(b => ({ tutar: Math.max(0, b.alacak) }));
    // Vadesi geçen: bakiyesi olan firmaların, "ödendi" işaretlenmemiş vadesi geçmiş faturaları
    const vadesiGecen = v.tx.filter(t => t.tip === "fatura" && t.yon === "satis" && !t.odendi
      && t.vade && t.vade < bugun && (bakiye[t.company_id]?.alacak || 0) > 0);
    // Firma başına vadesi geçen tutar, o firmanın açık bakiyesini aşamaz
    const gecenFirma = {};
    vadesiGecen.forEach(t => { gecenFirma[t.company_id] = (gecenFirma[t.company_id] || 0) + (Number(t.tutar_try ?? t.tutar) || 0); });
    const gecenToplam = Object.entries(gecenFirma).reduce((top, [c, x]) => top + Math.min(x, bakiye[c].alacak), 0);
    const borc = Object.values(bakiye).map(b => ({ tutar: Math.max(0, b.borc) }));
    const kritik = v.malz.filter(m => Number(m.stok_miktar || 0) <= Number(m.kritik_stok));

    // Nakit planı: içinde bulunulan ayın planı ve 6 aylık kasa
    let nakit = null;
    if (v.ayar && v.satir.length) {
      const hh = {}; v.hucre.forEach(r => { (hh[r.satir_id] ||= {})[r.ay] = Number(r.tutar); });
      const h = hesapla(v.satir, hh, v.ayar);
      const bas = ayBasliklari(v.ayar.donem_baslangic);
      const i = bas.findIndex(b => b.bas.slice(0, 7) === bugun.slice(0, 7));
      nakit = { h, bas, i };
    }
    return {
      gecikmis, bugunku, yaklasan, takip, deger, aktifProje, gecikenProje, kritik, nakit,
      alacakTop: alacak.reduce((t, x) => t + x.tutar, 0), gecenTop: gecenToplam,
      gecenSay: vadesiGecen.length, borcTop: borc.reduce((t, x) => t + x.tutar, 0),
    };
  }, [v, bugun]);

  async function tamamla(g) {
    try {
      await api.update("gorevler", g.id, { durum: "tamamlandi" });
      setV(x => ({ ...x, gorev: x.gorev.filter(y => y.id !== g.id) }));
      if (g.tekrar !== "yok") yukle();
    } catch (e) { goster("Güncellenemedi: " + e.message, "hata"); }
  }

  const degerMetni = Object.entries(d.deger).map(([c, x]) => fmtPara(x, c, 0)).join(" + ");
  const isler = [...d.gecikmis, ...d.bugunku];
  const n = d.nakit;

  return (
    <>
      <Baslik ust={`Hoş geldin${profil?.ad_soyad ? ", " + profil.ad_soyad.split(" ")[0] : ""}`}
        aciklama={new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        sag={<Btn onClick={yukle} disabled={yuk}>{yuk ? "Yenileniyor…" : "Yenile"}</Btn>}>
        Panel
      </Baslik>

      <div style={{ display: "grid", gap: 12, marginBottom: 20, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        {yetkiVar("gorev") && <Olcum etiket="Bugünkü işler" deger={isler.length} ikon="✓"
          renk={d.gecikmis.length ? T.renk.hata : T.renk.marka} zemin={d.gecikmis.length ? T.renk.hataAcik : T.renk.markaAcik}
          alt={d.gecikmis.length ? `${d.gecikmis.length} tanesi gecikmiş` : `${d.yaklasan.length} iş yaklaşıyor`} />}
        {yetkiVar("crm") && <Olcum etiket="Potansiyel müşteri" deger={v.lead.length} ikon="◎" renk={T.renk.mor} zemin={T.renk.morAcik}
          alt={d.takip.length ? `${d.takip.length} tanesi takip bekliyor` : degerMetni || "takipler güncel"} />}
        {yetkiVar("proje") && <Olcum etiket="Aktif proje" deger={d.aktifProje.length} ikon="◈"
          renk={d.gecikenProje.length ? T.renk.hata : T.renk.marka} zemin={d.gecikenProje.length ? T.renk.hataAcik : T.renk.markaAcik}
          alt={d.gecikenProje.length ? `${d.gecikenProje.length} tanesinin termini geçti` : "terminler yolunda"} />}
        {yetkiVar("muhasebe") && <Olcum etiket="Açık alacak" deger={fmtPara(d.alacakTop, "TRY", 0)} ikon="₺"
          renk={d.gecenTop ? T.renk.hata : T.renk.basari} zemin={d.gecenTop ? T.renk.hataAcik : T.renk.basariAcik}
          alt={d.gecenTop ? `${fmtPara(d.gecenTop, "TRY", 0)} vadesi geçmiş (${d.gecenSay})` : `tedarikçiye borç: ${fmtPara(d.borcTop, "TRY", 0)}`} />}
        {yetkiVar("muhasebe") && n && <Olcum etiket={n.i >= 0 ? `${n.bas[n.i].ad} planı` : "Nakit planı"} ikon="▥"
          deger={fmtPara(n.i >= 0 ? n.h.net[n.i] : n.h.ozet.net, "TRY", 0)}
          renk={(n.i >= 0 ? n.h.net[n.i] : n.h.ozet.net) >= 0 ? T.renk.basari : T.renk.hata}
          zemin={(n.i >= 0 ? n.h.net[n.i] : n.h.ozet.net) >= 0 ? T.renk.basariAcik : T.renk.hataAcik}
          alt={`en düşük kasa ${fmtPara(n.h.ozet.enDusuk, "TRY", 0)} · ${n.bas[n.h.ozet.enDusukAy - 1]?.ad}`} />}
      </div>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", marginBottom: 20 }}>
        {yetkiVar("gorev") && (
          <Kart pad={0}>
            <KartBaslik baslik="Bugün ve gecikmiş" sayi={isler.length} onGit={() => git("yapilacaklar")} />
            <div style={{ maxHeight: 330, overflowY: "auto" }}>
              {!isler.length ? <Bos ikon="✓" baslik="Bugün için iş yok"
                aciklama={d.yaklasan.length ? `Yaklaşan: ${d.yaklasan.slice(0, 2).map(g => g.baslik).join(", ")}` : null} />
                : isler.slice(0, 10).map(g => (
                  <div key={g.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 16px",
                    borderBottom: `1px solid ${T.renk.cizgi}` }}>
                    <button onClick={() => tamamla(g)} title="Tamamla" disabled={!yetkiVar("gorev", "duzenle")}
                      style={{ width: 18, height: 18, borderRadius: 9, border: `2px solid ${T.renk.cizgiKoyu}`, background: "#fff",
                        cursor: "pointer", flexShrink: 0, padding: 0 }} />
                    <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 550, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {g.baslik}</div>
                    <span style={{ fontSize: 11.5, color: g.son_tarih < bugun ? T.renk.hata : T.renk.marka, fontWeight: 650 }}>
                      {g.son_tarih < bugun ? fmtTarih(g.son_tarih) : "bugün"}</span>
                  </div>
                ))}
              {d.yaklasan.length > 0 && isler.length > 0 && (
                <div style={{ padding: "8px 16px", fontSize: 12, color: T.renk.metinPasif }}>
                  Yaklaşan {d.yaklasan.length} iş: {d.yaklasan.slice(0, 3).map(g => `${g.baslik} (${fmtTarih(g.son_tarih)})`).join(" · ")}
                </div>
              )}
            </div>
          </Kart>
        )}

        {yetkiVar("crm") && (
          <Kart pad={0}>
            <KartBaslik baslik="Takip bekleyen müşteriler" sayi={d.takip.length} onGit={() => git("musteriler")} />
            <div style={{ maxHeight: 330, overflowY: "auto" }}>
              {!d.takip.length ? <Bos ikon="◎" baslik="Bekleyen takip yok" aciklama={v.lead.length ? null : "Müşteriler sayfasından potansiyel ekleyebilirsin"} />
                : d.takip.slice(0, 10).map(l => (
                  <SatirOge key={l.id} onClick={() => git("musteriler", { leadId: l.id })}
                    sol={l.ad} altSol={l.sonraki_adim || "Sonraki adım belirlenmedi"}
                    sag={l.tahmini_deger ? fmtPara(l.tahmini_deger, l.cur || "TRY", 0) : ""}
                    altSag={<span style={{ color: !l.sonraki_tarih ? T.renk.uyari : l.sonraki_tarih < bugun ? T.renk.hata : T.renk.metinSoluk, fontWeight: 600 }}>
                      {!l.sonraki_tarih ? "tarih yok" : l.sonraki_tarih < bugun ? `${fmtTarih(l.sonraki_tarih)} geçti` : fmtTarih(l.sonraki_tarih)}</span>} />
                ))}
            </div>
          </Kart>
        )}
      </div>

      {yetkiVar("proje") && d.aktifProje.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <BolumBasligi baslik="Aktif projeler" eylem={<Btn boyut="sm" onClick={() => git("projeler")}>Tümü →</Btn>} />
          <Tablo veri={d.aktifProje.slice(0, 8)} onSatirTikla={p => git("projeler", { projeId: p.id })}
            sutunlar={[
              { anahtar: "proje_kodu", baslik: "Kod", genislik: 130, render: r => <b style={{ color: T.renk.marka }}>{r.proje_kodu}</b> },
              { anahtar: "proje_adi", baslik: "Proje", render: r => (
                <div><div style={{ fontWeight: 550 }}>{r.proje_adi}</div>
                  <div style={{ fontSize: 11.5, color: T.renk.metinPasif }}>{r.musteri?.unvan || "—"} · {PROJE_TIPI_ETIKET[r.tip] || r.tip}</div></div>) },
              { anahtar: "durum", baslik: "Durum", genislik: 120, render: r => <Rozet durum={r.durum} /> },
              { anahtar: "termin", baslik: "Termin", genislik: 110, render: r => {
                const gec = r.termin && r.termin < bugun;
                return <span style={{ color: gec ? T.renk.hata : T.renk.metin, fontWeight: gec ? 650 : 400 }}>{fmtTarih(r.termin)}</span>; } },
              { anahtar: "ilerleme_yuzde", baslik: "İlerleme", genislik: 140, render: r => <Ilerleme yuzde={r.ilerleme_yuzde} /> },
            ]} />
        </div>
      )}

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))" }}>
        {yetkiVar("muhasebe") && (
          <Kart pad={0}>
            <KartBaslik baslik="6 aylık kasa planı" onGit={() => git("malitablo")} />
            {!n ? <Bos ikon="▥" baslik="Nakit planı boş" aciklama="6 Aylık Mali Tablo'ya gelir ve giderlerini girince burada kasa eğrisi görünür." />
              : <div style={{ padding: "12px 16px" }}>
                  <KasaEgrisi bas={n.bas} kasa={n.h.kasa} i={n.i} enDusukAy={n.h.ozet.enDusukAy} />
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: T.renk.metinSoluk, marginTop: 6 }}>
                    <span>6 ay gelir <b style={{ color: T.renk.basari }}>{fmtPara(n.h.ozet.gelir, "TRY", 0)}</b></span>
                    <span>gider <b style={{ color: T.renk.hata }}>{fmtPara(n.h.ozet.gider, "TRY", 0)}</b></span>
                    {n.h.ozet.sermaye > 0 && <span>gereken sermaye <b style={{ color: T.renk.uyari }}>{fmtPara(n.h.ozet.sermaye, "TRY", 0)}</b></span>}
                  </div>
                </div>}
          </Kart>
        )}

        {yetkiVar("malzeme") && d.kritik.length > 0 && (
          <Kart pad={0}>
            <KartBaslik baslik="Kritik stok" sayi={d.kritik.length} onGit={() => git("malzeme")} />
            <div style={{ maxHeight: 300, overflowY: "auto" }}>
              {d.kritik.slice(0, 8).map(k => (
                <SatirOge key={k.id} sol={k.malzeme_kodu} altSol={k.malzeme_adi}
                  sag={<span style={{ color: T.renk.hata, fontWeight: 700 }}>{fmtSayi(k.stok_miktar)} {k.birim}</span>}
                  altSag={`kritik: ${fmtSayi(k.kritik_stok)}`} />
              ))}
            </div>
          </Kart>
        )}
      </div>
    </>
  );
}

// ── Yardımcı görünüm parçaları ──────────────────────────────────────────────
function KasaEgrisi({ bas, kasa, i, enDusukAy }) {
  const W = 420, H = 110, P = 18;
  const min = Math.min(0, ...kasa), max = Math.max(0, ...kasa);
  const y = v => P / 2 + (max - v) / ((max - min) || 1) * (H - P * 1.6);
  const x = k => P + k * (W - 2 * P) / 5;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%" }}>
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke={T.renk.cizgiKoyu} strokeDasharray="3 3" />
      <polyline points={kasa.map((v, k) => `${x(k)},${y(v)}`).join(" ")} fill="none" stroke={T.renk.marka} strokeWidth="2.5" />
      {kasa.map((v, k) => <g key={k}>
        <circle cx={x(k)} cy={y(v)} r={k === i ? 5 : 3.5} fill={k + 1 === enDusukAy ? T.renk.uyari : v < 0 ? T.renk.hata : T.renk.marka}
          stroke="#fff" strokeWidth="1.5" />
        <text x={x(k)} y={H - 2} textAnchor="middle" fontSize="10" fill={k === i ? T.renk.marka : T.renk.metinPasif}
          fontWeight={k === i ? 700 : 400}>{bas[k].ad}</text>
      </g>)}
    </svg>
  );
}

function BolumBasligi({ baslik, aciklama, eylem }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 10, gap: 12 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 640 }}>{baslik}</h2>
        {aciklama && <p style={{ margin: "2px 0 0", fontSize: 12.5, color: T.renk.metinPasif }}>{aciklama}</p>}
      </div>
      {eylem}
    </div>
  );
}

function KartBaslik({ baslik, sayi, onGit }) {
  return (
    <div style={{ padding: "13px 16px", borderBottom: `1px solid ${T.renk.cizgi}`,
      display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 640 }}>{baslik}</span>
        {sayi != null && <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 999,
          background: "#f0eee8", color: T.renk.metinSoluk }}>{sayi}</span>}
      </div>
      <button onClick={onGit} style={{ border: "none", background: "none", cursor: "pointer",
        fontSize: 12, color: T.renk.marka, fontWeight: 600 }}>Aç →</button>
    </div>
  );
}

function SatirOge({ sol, altSol, sag, altSag, onClick }) {
  return (
    <div onClick={onClick} style={{ padding: "10px 16px", borderBottom: `1px solid ${T.renk.cizgi}`, cursor: onClick ? "pointer" : "default",
      display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sol}</div>
        <div style={{ fontSize: 11.5, color: T.renk.metinPasif, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{altSol}</div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{sag}</div>
        <div style={{ fontSize: 11.5 }}>{altSag}</div>
      </div>
    </div>
  );
}
