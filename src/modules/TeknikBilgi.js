// ─────────────────────────────────────────────────────────────────────────────
// TEKNİK BİLGİLER — firmanın bilgi bankası.
//
// Markdown makaleler: tasarım notları, test prosedürleri, üretim talimatları,
// gömülü yazılım notları, datasheet özetleri, hatalar ve çözümleri…
// Makale bir projeye ve/veya malzemeye ve müşterilere bağlanabilir; dosya eklenebilir.
// Müşteriye bağlı bilgiler satışçının Görüşme ekranında (Müşteriler) çıkar.
// "Gözden geçirme" tarihi eskiyen (180 günü aşan) makaleler işaretlenir.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useMemo } from "react";
import { api, uploadFile, logAudit } from "../services/api";
import { T } from "../ui/theme";
import { Btn, Alan, Giris, Secim, Satir, Arama, SecimAra, OnayModal, Modal, Bos,
         DosyaRozet, fmtTarih, fmtBoyut, bugun, eslesir } from "../ui/kit";
import { Markdown } from "../ui/md";
import { NotDuzenleyici } from "../ui/notlar";
import { BagliFirmalar } from "./bilgiBag";

export const BILGI_KATEGORI = [
  ["tasarim", "Tasarım notları"], ["test", "Test prosedürleri"], ["uretim", "Üretim talimatları"],
  ["yazilim", "Gömülü yazılım"], ["datasheet", "Datasheet ve uygulama notları"],
  ["standart", "Standartlar"], ["tedarikci", "Tedarikçi bilgileri"],
  ["hata", "Hatalar ve çözümleri"], ["genel", "Genel"],
];
const KAT_AD = Object.fromEntries(BILGI_KATEGORI);

const SABLONLAR = [
  ["bos", "Boş sayfa", "genel", ""],
  ["tasarim", "Tasarım notu", "tasarim", `## Amaç\n\n\n## Gereksinimler\n- Besleme:\n- Ortam:\n\n## Kararlar\n| Konu | Seçim | Neden |\n|---|---|---|\n\n## Açık sorular\n- [ ] \n`],
  ["test", "Test prosedürü", "test", `## Kapsam\n\n\n## Gerekli ekipman\n- \n\n## Adımlar\n1. \n2. \n\n## Kabul kriteri\n- \n\n## Sonuç kaydı\n| Tarih | Seri no | Sonuç | Not |\n|---|---|---|---|\n`],
  ["uretim", "İş talimatı", "uretim", `## Ürün / montaj\n\n\n## Malzeme ve takımlar\n- \n\n## Adımlar\n1. \n\n## Kalite kontrol noktaları\n- [ ] \n\n## Dikkat\n> \n`],
  ["hata", "Hata ve çözüm", "hata", `## Belirti\n\n\n## Kök neden\n\n\n## Çözüm\n\n\n## Bir daha olmaması için\n- \n`],
];

const ESKI_GUN = 180;
const gunFarki = t => (t ? Math.floor((Date.now() - new Date(t).getTime()) / 86400000) : Infinity);

export default function TeknikBilgi({ profil, yetkiVar, goster, git, param }) {
  const [liste, setListe] = useState([]);
  const [projeler, setProjeler] = useState([]);
  const [malzemeler, setMalzemeler] = useState([]);
  const [yuk, setYuk] = useState(true);
  const [ara, setAra] = useState("");
  const [fKat, setFKat] = useState("");
  const [etiket, setEtiket] = useState("");
  const [seciliId, setSeciliId] = useState(null);
  const [taslak, setTaslak] = useState(null);    // düzenleme modundaki kopya
  const [yeni, setYeni] = useState(false);
  const [silinecek, setSil] = useState(null);
  const [bekle, setBekle] = useState(false);

  const ekleyebilir = yetkiVar("bilgi", "ekle");
  const duzenleyebilir = yetkiVar("bilgi", "duzenle");
  const silebilir = yetkiVar("bilgi", "sil");

  const yukle = useCallback(async () => {
    setYuk(true);
    try {
      const [b, p, m] = await Promise.all([
        api.list("bilgi_makaleleri", { order: "sabit.desc,updated_at.desc", limit: 3000 }),
        yetkiVar("proje") ? api.list("projects", { select: "id,proje_kodu,proje_adi", order: "proje_kodu.desc", limit: 2000 }).catch(() => []) : [],
        yetkiVar("malzeme") ? api.list("materials", { select: "id,malzeme_kodu,malzeme_adi", order: "malzeme_kodu.asc", limit: 5000 }).catch(() => []) : [],
      ]);
      setListe(b); setProjeler(p); setMalzemeler(m);
    } catch (e) { goster("Teknik bilgiler yüklenemedi: " + e.message, "hata"); }
    finally { setYuk(false); }
  }, [goster, yetkiVar]);

  useEffect(() => { yukle(); }, [yukle]);
  useEffect(() => { if (param?.makaleId) setSeciliId(param.makaleId); if (param?.yeni) setYeni(true); }, [param]);

  const projeAd = useMemo(() => Object.fromEntries(projeler.map(p => [p.id, `${p.proje_kodu} · ${p.proje_adi}`])), [projeler]);
  const malzAd = useMemo(() => Object.fromEntries(malzemeler.map(m => [m.id, `${m.malzeme_kodu} · ${m.malzeme_adi}`])), [malzemeler]);
  const tumEtiketler = useMemo(() => {
    const h = {}; liste.forEach(b => (b.etiketler || []).forEach(e => { h[e] = (h[e] || 0) + 1; }));
    return Object.entries(h).sort((a, b) => b[1] - a[1]);
  }, [liste]);

  const suzulmus = useMemo(() => liste.filter(b => {
    if (fKat && b.kategori !== fKat) return false;
    if (etiket && !(b.etiketler || []).includes(etiket)) return false;
    if (ara && !eslesir(`${b.baslik} ${b.icerik} ${(b.etiketler || []).join(" ")} ${projeAd[b.project_id] || ""} ${malzAd[b.material_id] || ""}`, ara)) return false;
    return true;
  }), [liste, fKat, etiket, ara, projeAd, malzAd]);

  const secili = liste.find(b => b.id === seciliId) || null;
  useEffect(() => { setTaslak(null); }, [seciliId]);

  // ── İşlemler ──────────────────────────────────────────────────────────────
  async function olustur(sablon) {
    const [, adi, kat, icerik] = sablon;
    try {
      const b = await api.insert("bilgi_makaleleri", {
        baslik: adi === "Boş sayfa" ? "Yeni makale" : adi, kategori: fKat || kat, icerik,
        gozden_gecirme: bugun(), updated_by: profil?.id || null,
      });
      setListe(l => [b, ...l]); setYeni(false); setSeciliId(b.id);
      setTaslak({ ...b, etiketMetni: "" });
    } catch (e) { goster("Makale oluşturulamadı: " + e.message, "hata"); }
  }

  async function kaydet() {
    if (!taslak.baslik.trim()) { goster("Başlık zorunlu", "hata"); return; }
    setBekle(true);
    const govde = {
      baslik: taslak.baslik.trim(), kategori: taslak.kategori, icerik: taslak.icerik,
      etiketler: taslak.etiketMetni.split(/[,\s]+/).map(s => s.replace(/^#/, "").trim()).filter(Boolean),
      project_id: taslak.project_id || null, material_id: taslak.material_id || null,
      sabit: !!taslak.sabit, gozden_gecirme: bugun(), updated_by: profil?.id || null,
      updated_at: new Date().toISOString(),
    };
    try {
      const b = await api.update("bilgi_makaleleri", taslak.id, govde);
      setListe(l => l.map(x => (x.id === taslak.id ? { ...x, ...(b || govde) } : x)));
      setTaslak(null);
    } catch (e) { goster("Kaydedilemedi: " + e.message, "hata"); }
    finally { setBekle(false); }
  }

  async function gozdenGecirildi() {
    try {
      await api.update("bilgi_makaleleri", secili.id, { gozden_gecirme: bugun() });
      setListe(l => l.map(x => (x.id === secili.id ? { ...x, gozden_gecirme: bugun() } : x)));
      goster("Güncel olarak işaretlendi", "basari");
    } catch (e) { goster(e.message, "hata"); }
  }

  async function dosyaEkle(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBekle(true);
    try {
      const yol = `bilgi/${secili.id}/${Date.now()}_${f.name.replace(/[^\w.-]+/g, "_")}`;
      const url = await uploadFile(yol, f);
      const dosyalar = [...(secili.dosyalar || []), { ad: f.name, url, boyut: f.size }];
      await api.update("bilgi_makaleleri", secili.id, { dosyalar });
      setListe(l => l.map(x => (x.id === secili.id ? { ...x, dosyalar } : x)));
    } catch (err) { goster("Dosya yüklenemedi: " + err.message, "hata"); }
    finally { setBekle(false); }
  }

  async function dosyaKaldir(i) {
    const dosyalar = (secili.dosyalar || []).filter((_, j) => j !== i);
    try {
      await api.update("bilgi_makaleleri", secili.id, { dosyalar });
      setListe(l => l.map(x => (x.id === secili.id ? { ...x, dosyalar } : x)));
    } catch (e) { goster(e.message, "hata"); }
  }

  async function sil() {
    try {
      await api.remove("bilgi_makaleleri", silinecek.id);
      logAudit({ tablo: "bilgi_makaleleri", kayit_id: silinecek.id, islem: "delete", aciklama: silinecek.baslik });
      setListe(l => l.filter(x => x.id !== silinecek.id));
      setSil(null); setSeciliId(null);
    } catch (e) { goster("Silinemedi: " + e.message, "hata"); }
  }

  // ── Görünüm ───────────────────────────────────────────────────────────────
  const katSayi = useMemo(() => {
    const h = {}; liste.forEach(b => { h[b.kategori] = (h[b.kategori] || 0) + 1; }); return h;
  }, [liste]);

  return (
    <div style={{ display: "flex", gap: 16, alignItems: "flex-start", minHeight: "calc(100vh - 130px)" }}>
      {/* SOL: kategori + liste */}
      <div style={{ width: 320, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 650, letterSpacing: "-.02em", fontFamily: T.font.baslik }}>Teknik Bilgiler</h1>
          {ekleyebilir && <Btn tur="birincil" boyut="sm" onClick={() => setYeni(true)}>+ Makale</Btn>}
        </div>
        <Arama deger={ara} onDegisim={setAra} yer="Başlık, içerik, etiket…" genislik="100%" />
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <KatCip aktif={!fKat} onClick={() => setFKat("")}>Tümü · {liste.length}</KatCip>
          {BILGI_KATEGORI.filter(([k]) => katSayi[k]).map(([k, a]) => (
            <KatCip key={k} aktif={fKat === k} onClick={() => setFKat(fKat === k ? "" : k)}>{a} · {katSayi[k]}</KatCip>
          ))}
        </div>
        {tumEtiketler.length > 0 && (
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {tumEtiketler.slice(0, 16).map(([e]) => (
              <span key={e} onClick={() => setEtiket(etiket === e ? "" : e)}
                style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: T.r.tam, cursor: "pointer",
                  background: etiket === e ? T.renk.mor : T.renk.morAcik, color: etiket === e ? "#fff" : T.renk.mor }}>#{e}</span>
            ))}
          </div>
        )}
        <div style={{ background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.lg, overflow: "hidden" }}>
          {yuk ? <div style={{ padding: 24, textAlign: "center", color: T.renk.metinPasif }}>Yükleniyor…</div>
            : !suzulmus.length ? <div style={{ padding: 24, textAlign: "center", color: T.renk.metinPasif, fontSize: T.yazi.md }}>
              {liste.length ? "Eşleşen makale yok" : "Henüz makale yok"}</div>
            : suzulmus.map((b, i) => {
              const eski = gunFarki(b.gozden_gecirme) > ESKI_GUN;
              return (
                <div key={b.id} onClick={() => setSeciliId(b.id)}
                  style={{ padding: "10px 13px", cursor: "pointer", borderTop: i ? `1px solid ${T.renk.cizgi}` : "none",
                    background: b.id === seciliId ? T.renk.markaAcik : "#fff" }}>
                  <div style={{ fontWeight: 600, fontSize: T.yazi.md, display: "flex", gap: 6 }}>
                    {b.sabit && <span title="Sabitlendi">📌</span>}
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.baslik}</span>
                    {eski && <span title="Uzun süredir gözden geçirilmedi" style={{ color: T.renk.uyari }}>⏱</span>}
                  </div>
                  <div style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif, marginTop: 2 }}>
                    {KAT_AD[b.kategori] || b.kategori} · {fmtTarih(b.updated_at)}
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* SAĞ: makale */}
      <div style={{ flex: 1, minWidth: 0, background: "#fff", border: `1px solid ${T.renk.cizgi}`,
        borderRadius: T.r.lg, padding: "22px 28px", minHeight: 420 }}>
        {!secili ? (
          <Bos ikon="📘" baslik="Bir makale seç ya da yeni oluştur"
            aciklama="Tasarım kararlarını, test adımlarını, üretim talimatlarını ve çözülen hataları burada topla. Proje ve malzeme kartlarından da bağlanabilir."
            eylem={ekleyebilir && <Btn tur="birincil" onClick={() => setYeni(true)}>+ Yeni makale</Btn>} />
        ) : taslak ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Giris value={taslak.baslik} onChange={e => setTaslak(t => ({ ...t, baslik: e.target.value }))}
              style={{ fontSize: 20, fontWeight: 650 }} />
            <Satir>
              <Alan etiket="Kategori"><Secim bos={false} value={taslak.kategori} secenekler={BILGI_KATEGORI}
                onChange={e => setTaslak(t => ({ ...t, kategori: e.target.value }))} /></Alan>
              <Alan etiket="Etiketler" ipucu="Virgül veya boşlukla ayır: stm32 emc lehim">
                <Giris value={taslak.etiketMetni} onChange={e => setTaslak(t => ({ ...t, etiketMetni: e.target.value }))} /></Alan>
            </Satir>
            <Satir>
              {yetkiVar("proje") && <Alan etiket="Bağlı proje"><SecimAra deger={taslak.project_id || ""}
                secenekler={projeler.map(p => ({ deger: p.id, etiket: `${p.proje_kodu} · ${p.proje_adi}` }))}
                onSec={v => setTaslak(t => ({ ...t, project_id: v }))} /></Alan>}
              {yetkiVar("malzeme") && <Alan etiket="Bağlı malzeme"><SecimAra deger={taslak.material_id || ""}
                secenekler={malzemeler.map(m => ({ deger: m.id, etiket: `${m.malzeme_kodu} · ${m.malzeme_adi}` }))}
                onSec={v => setTaslak(t => ({ ...t, material_id: v }))} /></Alan>}
            </Satir>
            <label style={{ fontSize: T.yazi.md, display: "flex", gap: 7, alignItems: "center" }}>
              <input type="checkbox" checked={!!taslak.sabit} onChange={e => setTaslak(t => ({ ...t, sabit: e.target.checked }))} />
              Listede en üste sabitle
            </label>
            <NotDuzenleyici deger={taslak.icerik} onDegis={v => setTaslak(t => ({ ...t, icerik: v }))}
              adlar={liste.map(b => b.baslik)} satir={20} yer="Markdown yazın: ## başlık, - liste, | tablo |, ```kod```" />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn onClick={() => setTaslak(null)}>Vazgeç</Btn>
              <Btn tur="birincil" onClick={kaydet} disabled={bekle}>Kaydet</Btn>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 6 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 650, flex: 1 }}>{secili.baslik}</h2>
              {duzenleyebilir && <Btn boyut="sm" onClick={() => setTaslak({ ...secili, etiketMetni: (secili.etiketler || []).join(" ") })}>Düzenle</Btn>}
              {silebilir && <Btn boyut="sm" tur="tehlike" onClick={() => setSil(secili)}>Sil</Btn>}
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: T.yazi.sm, color: T.renk.metinSoluk, marginBottom: 16 }}>
              <span>{KAT_AD[secili.kategori] || secili.kategori}</span>
              {secili.project_id && projeAd[secili.project_id] && <span style={{ color: T.renk.marka, cursor: "pointer" }}
                onClick={() => git?.("projeler", { projeId: secili.project_id })}>◈ {projeAd[secili.project_id]}</span>}
              {secili.material_id && malzAd[secili.material_id] && <span style={{ color: T.renk.marka, cursor: "pointer" }}
                onClick={() => git?.("malzeme")}>◇ {malzAd[secili.material_id]}</span>}
              {(secili.etiketler || []).map(e => <span key={e} style={{ color: T.renk.mor }}>#{e}</span>)}
              <span style={{ marginLeft: "auto", color: gunFarki(secili.gozden_gecirme) > ESKI_GUN ? T.renk.uyari : T.renk.metinPasif }}>
                Son gözden geçirme: {fmtTarih(secili.gozden_gecirme)}
                {duzenleyebilir && gunFarki(secili.gozden_gecirme) > 30 && <> · <span style={{ cursor: "pointer", textDecoration: "underline" }}
                  onClick={gozdenGecirildi}>hâlâ güncel</span></>}
              </span>
            </div>
            {yetkiVar("crm") && <BagliFirmalar key={secili.id} makaleId={secili.id} git={git} goster={goster}
              duzenleyebilir={yetkiVar("crm", "duzenle") || duzenleyebilir} />}
            <div style={{ fontSize: 14, lineHeight: 1.7 }}>
              <Markdown metin={secili.icerik} bosMetin="Boş makale. Düzenle'ye tıklayarak içerik ekle." />
            </div>

            <div style={{ marginTop: 26, borderTop: `1px solid ${T.renk.cizgi}`, paddingTop: 14 }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
                <b style={{ fontSize: T.yazi.md, flex: 1 }}>Ekler ({(secili.dosyalar || []).length})</b>
                {duzenleyebilir && <label style={{ cursor: "pointer" }}>
                  <input type="file" onChange={dosyaEkle} style={{ display: "none" }} disabled={bekle} />
                  <span style={{ fontSize: T.yazi.sm, color: T.renk.marka, fontWeight: 600 }}>{bekle ? "Yükleniyor…" : "+ Dosya ekle"}</span>
                </label>}
              </div>
              {(secili.dosyalar || []).map((d, i) => (
                <div key={d.url} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0" }}>
                  <DosyaRozet ad={d.ad} boyut={28} />
                  <a href={d.url} target="_blank" rel="noreferrer" style={{ flex: 1, color: T.renk.metin, fontSize: T.yazi.md }}>{d.ad}</a>
                  <span style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif }}>{fmtBoyut(d.boyut)}</span>
                  {duzenleyebilir && <button onClick={() => dosyaKaldir(i)} style={{ border: "none", background: "none",
                    color: T.renk.metinPasif, cursor: "pointer" }}>×</button>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal acik={yeni} onKapat={() => setYeni(false)} baslik="Yeni makale" genislik={520}
        aciklama="Bir şablonla başla; başlığı ve içeriği sonra değiştirebilirsin.">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {SABLONLAR.map(s => (
            <button key={s[0]} onClick={() => olustur(s)} style={{ textAlign: "left", padding: 14, cursor: "pointer",
              border: `1px solid ${T.renk.cizgi}`, borderRadius: T.r.md, background: "#fff" }}>
              <div style={{ fontWeight: 600, fontSize: T.yazi.md }}>{s[1]}</div>
              <div style={{ fontSize: T.yazi.xs, color: T.renk.metinPasif, marginTop: 3 }}>{KAT_AD[s[2]]}</div>
            </button>
          ))}
        </div>
      </Modal>

      <OnayModal acik={!!silinecek} tehlike baslik="Makaleyi sil"
        mesaj={`“${silinecek?.baslik}” kalıcı olarak silinsin mi?`} onEvet={sil} onHayir={() => setSil(null)} />
    </div>
  );
}

function KatCip({ aktif, children, ...p }) {
  return (
    <button {...p} style={{ fontSize: 12, padding: "4px 10px", borderRadius: T.r.tam, cursor: "pointer",
      border: `1px solid ${aktif ? T.renk.marka : T.renk.cizgi}`, background: aktif ? T.renk.marka : "#fff",
      color: aktif ? "#fff" : T.renk.metinSoluk, fontWeight: 550 }}>{children}</button>
  );
}
