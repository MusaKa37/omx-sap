// ─────────────────────────────────────────────────────────────────────────────
// Not sayfası bileşenleri (Müşteri Takip — Obsidian benzeri)
// Kontrollü input'lar kural gereği modül dosyasında değil burada tanımlanır.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useRef, useMemo } from "react";
import { T } from "./theme";
import { MOR, MOR_ACIK, anahtar, Markdown } from "./md";

const alan = {
  width: "100%", padding: "5px 8px", borderRadius: 6, border: "1px solid transparent",
  background: "transparent", fontSize: 13, color: T.renk.metin, outline: "none",
  fontFamily: "inherit",
};

/**
 * Obsidian "Özellikler" satırı: solda ad, sağda yerinde düzenlenen değer.
 * Odaktan çıkınca / Enter'da değiştiyse onKaydet(yeniDeger) çağrılır.
 */
export function Ozellik({ ikon, etiket, deger, onKaydet, tur = "text", secenekler, yer = "—", salt }) {
  const [ic, setIc] = useState(deger ?? "");
  const [odak, setOdak] = useState(false);
  useEffect(() => { setIc(deger ?? ""); }, [deger]);

  const kaydet = v => {
    const yeni = v ?? ic;
    if (String(yeni ?? "") !== String(deger ?? "")) onKaydet?.(yeni === "" ? null : yeni);
  };
  const stil = { ...alan, borderColor: odak ? MOR : "transparent", background: odak ? "#fff" : "transparent" };

  let girdi;
  if (tur === "secim") {
    girdi = (
      <select value={ic} disabled={salt} style={{ ...stil, cursor: salt ? "default" : "pointer" }}
        onFocus={() => setOdak(true)} onBlur={() => setOdak(false)}
        onChange={e => { setIc(e.target.value); kaydet(e.target.value); }}>
        <option value="">{yer}</option>
        {secenekler.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
  } else {
    girdi = (
      <input type={tur} value={ic} readOnly={salt} placeholder={salt ? "—" : yer} style={stil}
        onFocus={() => !salt && setOdak(true)}
        onBlur={() => { setOdak(false); if (!salt) kaydet(); }}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { setIc(deger ?? ""); setTimeout(() => e.target.blur(), 0); }
        }}
        onChange={e => setIc(e.target.value)} />
    );
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", alignItems: "center", minHeight: 32,
      borderRadius: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.renk.metinSoluk,
        paddingLeft: 4 }}>
        <span style={{ width: 16, textAlign: "center", color: T.renk.metinPasif }}>{ikon}</span>{etiket}
      </div>
      {girdi}
    </div>
  );
}

/**
 * Markdown düzenleyici — "[[" yazınca not adlarını öneren otomatik tamamlama.
 * adlar: mevcut not adları (öneri listesi)
 */
export function NotDuzenleyici({ deger, onDegis, adlar = [], yer, satir = 14, otomatikOdak, onBitti }) {
  const ref = useRef(null);
  const [oneri, setOneri] = useState(null);   // { sorgu, bas } — "[[" konumu
  const [sec, setSec] = useState(0);

  useEffect(() => { if (otomatikOdak) ref.current?.focus(); }, [otomatikOdak]);

  const liste = useMemo(() => {
    if (!oneri) return [];
    const q = anahtar(oneri.sorgu);
    return adlar.filter(a => !q || anahtar(a).includes(q)).slice(0, 8);
  }, [oneri, adlar]);

  function imlecKontrol(el) {
    const once = el.value.slice(0, el.selectionStart);
    const m = /\[\[([^\]\n|#]*)$/.exec(once);
    if (m) { setOneri({ sorgu: m[1], bas: m.index }); setSec(0); }
    else setOneri(null);
  }

  function ekle(ad) {
    const el = ref.current;
    const v = el.value, imlec = el.selectionStart;
    const sonra = v.slice(imlec).replace(/^[^\]\n]*\]\]/, "");   // varsa yarım kalan kapanışı yut
    const yeni = v.slice(0, oneri.bas) + `[[${ad}]]` + sonra;
    onDegis(yeni);
    setOneri(null);
    const konum = oneri.bas + ad.length + 4;
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(konum, konum); });
  }

  return (
    <div style={{ position: "relative" }}>
      <textarea ref={ref} value={deger} rows={satir} placeholder={yer}
        spellCheck={false}
        onChange={e => { onDegis(e.target.value); imlecKontrol(e.target); }}
        onClick={e => imlecKontrol(e.target)}
        onBlur={() => setTimeout(() => { setOneri(null); onBitti?.(); }, 150)}
        onKeyDown={e => {
          if (oneri && liste.length) {
            if (e.key === "ArrowDown") { e.preventDefault(); setSec(s => (s + 1) % liste.length); return; }
            if (e.key === "ArrowUp")   { e.preventDefault(); setSec(s => (s - 1 + liste.length) % liste.length); return; }
            if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); ekle(liste[sec]); return; }
          }
          if (e.key === "Escape") { if (oneri) setOneri(null); else e.currentTarget.blur(); }
        }}
        style={{ width: "100%", minHeight: Math.max(70, satir * 21), padding: "12px 14px", borderRadius: 8,
          border: `1px solid ${MOR}`, outline: "none", resize: "vertical", lineHeight: 1.65,
          fontSize: 13.5, fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace",
          color: T.renk.metin, background: "#fff", boxShadow: `0 0 0 3px ${MOR_ACIK}` }} />
      {oneri && (
        <div style={{ position: "absolute", left: 12, bottom: -6, transform: "translateY(100%)", zIndex: 20,
          background: "#fff", border: `1px solid ${T.renk.cizgi}`, borderRadius: 8, boxShadow: T.golge.lg,
          minWidth: 240, maxWidth: 360, overflow: "hidden" }}>
          <div style={{ padding: "6px 10px", fontSize: 11, color: T.renk.metinPasif, borderBottom: `1px solid ${T.renk.cizgi}` }}>
            Bağlantı ekle · ↑↓ seç · Enter
          </div>
          {liste.length ? liste.map((a, i) => (
            <div key={a} onMouseDown={e => { e.preventDefault(); ekle(a); }}
              style={{ padding: "7px 11px", fontSize: 13, cursor: "pointer",
                background: i === sec ? MOR_ACIK : "#fff", color: i === sec ? MOR : T.renk.metin }}>{a}</div>
          )) : (
            <div style={{ padding: "8px 11px", fontSize: 12.5, color: T.renk.metinSoluk }}>
              {oneri.sorgu ? <>Yeni not: <b>{oneri.sorgu}</b> — <kbd>]]</kbd> ile kapatın</> : "Not adı yazın…"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Kenar paneli başlığı (Obsidian'daki daraltılabilir bölümler) */
export function PanelBolum({ baslik, sayi, children, acikBaslangic = true, sag }) {
  const [acik, setAcik] = useState(acikBaslangic);
  return (
    <div style={{ borderBottom: `1px solid ${T.renk.cizgi}` }}>
      <div onClick={() => setAcik(a => !a)} style={{ display: "flex", alignItems: "center", gap: 6,
        padding: "10px 14px", cursor: "pointer", userSelect: "none" }}>
        <span style={{ fontSize: 10, color: T.renk.metinPasif, width: 10,
          transform: acik ? "rotate(90deg)" : "none", transition: "transform .12s" }}>▶</span>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase",
          color: T.renk.metinSoluk, flex: 1 }}>{baslik}</span>
        {sayi != null && <span style={{ fontSize: 11, color: T.renk.metinPasif, fontWeight: 600 }}>{sayi}</span>}
        {sag && <span onClick={e => e.stopPropagation()}>{sag}</span>}
      </div>
      {acik && <div style={{ padding: "0 14px 12px" }}>{children}</div>}
    </div>
  );
}

/** Görüşme kaydı ekleme satırı (tarih · tip · içerik) */
export function GorusmeGirisi({ tipler, onEkle, adlar, varsayilanTarih }) {
  const [tarih, setTarih] = useState(varsayilanTarih);
  const [tip, setTip] = useState("telefon");
  const [metin, setMetin] = useState("");
  const [bekle, setBekle] = useState(false);
  async function gonder() {
    if (!metin.trim()) return;
    setBekle(true);
    try { const ok = await onEkle({ tarih, tip, icerik: metin.trim() }); if (ok !== false) setMetin(""); }
    finally { setBekle(false); }
  }
  const kucuk = { padding: "6px 8px", borderRadius: 6, border: `1px solid ${T.renk.cizgiKoyu}`,
    fontSize: 12.5, background: "#fff", color: T.renk.metin, outline: "none" };
  return (
    <div style={{ border: `1px solid ${T.renk.cizgi}`, borderRadius: 10, padding: 12, background: "#fcfcfe" }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <input type="date" value={tarih} onChange={e => setTarih(e.target.value)} style={kucuk} />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {tipler.map(([v, l, ik]) => (
            <button key={v} onClick={() => setTip(v)} style={{ ...kucuk, cursor: "pointer",
              borderColor: tip === v ? MOR : T.renk.cizgiKoyu, background: tip === v ? MOR_ACIK : "#fff",
              color: tip === v ? MOR : T.renk.metinSoluk, fontWeight: tip === v ? 600 : 500 }}>{ik} {l}</button>
          ))}
        </div>
      </div>
      <NotDuzenleyici deger={metin} onDegis={setMetin} adlar={adlar} satir={3}
        yer="Görüşmede neler konuşuldu? Müşteri ne istedi? [[bağlantı]] ve #etiket kullanabilirsiniz." />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
        <span style={{ fontSize: 11.5, color: T.renk.metinPasif }}>
          {tip === "not" ? "Kişisel not görüşme sayılmaz." : "Kaydedilince aday \"görüşüldü\" olarak işaretlenir."}
        </span>
        <button onClick={gonder} disabled={bekle || !metin.trim()}
          style={{ padding: "7px 14px", borderRadius: 7, border: "none", background: MOR, color: "#fff",
            fontSize: 12.5, fontWeight: 600, cursor: bekle || !metin.trim() ? "not-allowed" : "pointer",
            opacity: bekle || !metin.trim() ? .5 : 1 }}>{bekle ? "Kaydediliyor…" : "Kaydı ekle"}</button>
      </div>
    </div>
  );
}

/**
 * Hızlı geçiş (Obsidian'daki Ctrl+O): ada göre ara, Enter ile aç.
 * ogeler: [{ id, ad, alt }]
 */
export function HizliGecis({ acik, ogeler, onSec, onKapat, onYeni }) {
  const [q, setQ] = useState("");
  const [sec, setSec] = useState(0);
  const ref = useRef(null);
  useEffect(() => { if (acik) { setQ(""); setSec(0); setTimeout(() => ref.current?.focus(), 0); } }, [acik]);
  const liste = useMemo(() => {
    const k = anahtar(q);
    return ogeler.filter(o => !k || anahtar(o.ad).includes(k) || anahtar(o.alt).includes(k)).slice(0, 12);
  }, [q, ogeler]);
  if (!acik) return null;
  const tamEslesme = ogeler.some(o => anahtar(o.ad) === anahtar(q));
  return (
    <div onMouseDown={e => e.target === e.currentTarget && onKapat()}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.35)", zIndex: 300,
        display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: "12vh" }}>
      <div style={{ width: "100%", maxWidth: 560, background: "#fff", borderRadius: 12,
        boxShadow: T.golge.lg, overflow: "hidden" }}>
        <input ref={ref} value={q} placeholder="Not ara… (Enter aç · Esc kapat)"
          onChange={e => { setQ(e.target.value); setSec(0); }}
          onKeyDown={e => {
            if (e.key === "Escape") onKapat();
            if (e.key === "ArrowDown") { e.preventDefault(); setSec(s => Math.min(s + 1, Math.max(liste.length - 1, 0))); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSec(s => Math.max(s - 1, 0)); }
            if (e.key === "Enter") {
              if (liste[sec]) onSec(liste[sec]);
              else if (q.trim() && onYeni) onYeni(q.trim());
            }
          }}
          style={{ width: "100%", padding: "15px 18px", border: "none", borderBottom: `1px solid ${T.renk.cizgi}`,
            fontSize: 15, outline: "none" }} />
        <div style={{ maxHeight: 380, overflowY: "auto" }}>
          {liste.map((o, i) => (
            <div key={o.id} onMouseEnter={() => setSec(i)} onMouseDown={e => { e.preventDefault(); onSec(o); }}
              style={{ padding: "9px 18px", cursor: "pointer", display: "flex", justifyContent: "space-between",
                gap: 12, background: i === sec ? MOR_ACIK : "#fff" }}>
              <span style={{ fontSize: 13.5, fontWeight: 550, color: i === sec ? MOR : T.renk.metin }}>{o.ad}</span>
              <span style={{ fontSize: 12, color: T.renk.metinPasif }}>{o.alt}</span>
            </div>
          ))}
          {!liste.length && !q.trim() && (
            <div style={{ padding: "14px 18px", fontSize: 13, color: T.renk.metinPasif }}>Kayıt yok</div>
          )}
          {q.trim() && !tamEslesme && onYeni && (
            <div onMouseDown={e => { e.preventDefault(); onYeni(q.trim()); }}
              style={{ padding: "10px 18px", cursor: "pointer", fontSize: 13, color: MOR,
                borderTop: `1px solid ${T.renk.cizgi}` }}>＋ "{q.trim()}" adıyla yeni aday oluştur</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Not başlığı — yerinde yeniden adlandırma (Enter/odak kaybı kaydeder, Esc geri alır) */
export function BaslikGirdi({ deger, salt, onKaydet }) {
  const [ic, setIc] = useState(deger);
  useEffect(() => { setIc(deger); }, [deger]);
  return (
    <input value={ic} readOnly={salt} onChange={e => setIc(e.target.value)}
      onBlur={() => { if (ic.trim() && ic.trim() !== deger) onKaydet(ic.trim()); else setIc(deger); }}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setIc(deger); } }}
      style={{ width: "100%", border: "none", outline: "none", fontSize: 28, fontWeight: 700,
        letterSpacing: "-.02em", color: T.renk.metin, padding: "2px 0", background: "transparent" }} />
  );
}

/** Kısa Markdown alanı: tıklayınca düzenleyici, odaktan çıkınca kaydedip okuma görünümü */
export function IsteklerAlani({ deger, salt, adlar, ctx, onKaydet }) {
  const [duzenle, setDuzenle] = useState(false);
  const [ic, setIc] = useState(deger);
  useEffect(() => { setIc(deger); }, [deger]);
  if (duzenle && !salt) {
    return (
      <NotDuzenleyici deger={ic} onDegis={setIc} adlar={adlar} satir={4} otomatikOdak
        yer="Müşteri ne istiyor? Kapsam, adet, termin, bütçe…"
        onBitti={() => { setDuzenle(false); if (ic !== deger) onKaydet(ic.trim()); }} />
    );
  }
  return (
    <div onClick={() => !salt && setDuzenle(true)}
      style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 9, padding: "10px 14px",
        cursor: salt ? "default" : "text", minHeight: 44 }}>
      <Markdown metin={deger} ctx={{ ...ctx, onGorev: undefined }}
        bosMetin={salt ? "Belirtilmemiş." : "Müşterinin isteklerini yazmak için tıklayın."} />
    </div>
  );
}
