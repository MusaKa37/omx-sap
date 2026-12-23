// ─────────────────────────────────────────────────────────────────────────────
// Uygulama kabuğu — "tezgâh" düzeni:
//   · Üstte koyu lehim-yeşili bar; sayfalar yatay sekme, aktif sayfa bakır çizgi.
//   · Ctrl+K (veya "/") ile hızlı geçiş paleti: sayfa ara, tek tuşla yeni kayıt.
//   · Telefonda altta parmak menüsü (dock), "Tümü" paleti açar.
//   · İçerik ortalanmış, zeminde ince devre noktası deseni.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useRef, useMemo } from "react";
import { T } from "./theme";

// Marka adı şimdilik yok: yalnızca yonga (chip) işareti.
export function Logo({ boyut = 30 }) {
  return (
    <svg width={boyut} height={boyut} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      {[12, 20, 28, 36].map(x => (
        <g key={x}>
          <rect x={x - 1.5} y="3" width="3" height="7" rx="1.5" fill={T.renk.bakir} />
          <rect x={x - 1.5} y="38" width="3" height="7" rx="1.5" fill={T.renk.bakir} />
          <rect y={x - 1.5} x="3" height="3" width="7" rx="1.5" fill={T.renk.bakir} />
          <rect y={x - 1.5} x="38" height="3" width="7" rx="1.5" fill={T.renk.bakir} />
        </g>
      ))}
      <rect x="9" y="9" width="30" height="30" rx="6" fill={T.renk.marka} />
      <circle cx="16" cy="16" r="2.2" fill="#fff" opacity=".85" />
      <path d="M17 31h6l4-8h5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Sayfalar — gruplar üst barda ince ayraçla ayrılır
export const MENU = [
  { grup: "Genel", ogeler: [
    { id: "dashboard",    ad: "Panel",            ikon: "▦", modul: null },
    { id: "yapilacaklar", ad: "Yapılacaklar",     ikon: "✓", modul: "gorev" },
  ]},
  { grup: "Satış ve iş", ogeler: [
    { id: "musteriler",   ad: "Müşteriler",       ikon: "◎", modul: "crm" },
    { id: "projeler",     ad: "Projeler",         ikon: "◈", modul: "proje" },
    { id: "bilgi",        ad: "Teknik Bilgiler",  ikon: "❖", modul: "bilgi" },
  ]},
  { grup: "Ana veri", ogeler: [
    { id: "cariler",      ad: "Cari",             ikon: "◉", modul: "cari" },
    { id: "malzeme",      ad: "Malzeme",          ikon: "◇", modul: "malzeme" },
    { id: "parca",        ad: "Parça Arama",      ikon: "⌕", modul: "malzeme" },
  ]},
  { grup: "Finans", ogeler: [
    { id: "kasa",         ad: "Kasa",             ikon: "▣", modul: "muhasebe" },
    { id: "muhasebe",     ad: "Muhasebe",         ikon: "₺", modul: "muhasebe" },
    { id: "malitablo",    ad: "Mali Tablo",       ikon: "▥", modul: "muhasebe" },
  ]},
  { grup: "Sistem", ogeler: [
    { id: "ayarlar",      ad: "Ayarlar",          ikon: "⚙", modul: null },
  ]},
];

// Palette çıkan hızlı işlemler — sayfaya parametreyle gidip formu açar
const EYLEMLER = [
  { id: "e-gorev",  ad: "Yeni görev ekle",            ikon: "＋", sayfa: "yapilacaklar", param: { yeni: {} }, modul: ["gorev", "ekle"] },
  { id: "e-aday",   ad: "Yeni potansiyel müşteri",    ikon: "＋", sayfa: "musteriler",   param: { yeniAday: true }, modul: ["crm", "ekle"] },
  { id: "e-proje",  ad: "Yeni proje aç",              ikon: "＋", sayfa: "projeler",     param: { yeni: {} }, modul: ["proje", "ekle"] },
  { id: "e-bilgi",  ad: "Teknik not yaz",             ikon: "＋", sayfa: "bilgi",        param: { yeni: true }, modul: ["bilgi", "ekle"] },
  { id: "e-gider",  ad: "Kasadan gider düş",          ikon: "−", sayfa: "kasa",         param: { yon: "cikis" }, modul: ["muhasebe", "ekle"] },
  { id: "e-kasa",   ad: "Kasaya para ekle",           ikon: "＋", sayfa: "kasa",         param: { yon: "giris" }, modul: ["muhasebe", "ekle"] },
];

const kucuk = s => (s || "").toLocaleLowerCase("tr-TR");

function useGenislik() {
  const [g, setG] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1280));
  useEffect(() => {
    const h = () => setG(window.innerWidth);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  return g;
}

export function Kabuk({ aktif, onGecis, yetkiVar, kullanici, onCikis, children }) {
  const genislik = useGenislik();
  const dar = genislik < 820;
  const [palet, setPalet] = useState(false);
  const [profilAcik, setProfilAcik] = useState(false);

  const sayfalar = useMemo(() => MENU.map(gr => ({ ...gr,
    ogeler: gr.ogeler.filter(o => !o.modul || yetkiVar(o.modul, "goruntule")) })).filter(gr => gr.ogeler.length),
  [yetkiVar]);
  const duzListe = sayfalar.flatMap(g => g.ogeler);
  const aktifOge = duzListe.find(o => o.id === aktif);

  // Ctrl+K / Cmd+K / "/" → palet
  useEffect(() => {
    const h = e => {
      const yaziyor = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && kucuk(e.key) === "k") { e.preventDefault(); setPalet(p => !p); }
      else if (e.key === "/" && !yaziyor) { e.preventDefault(); setPalet(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const git = (s, p) => { setPalet(false); setProfilAcik(false); onGecis(s, p); };
  const bas = (kullanici?.ad_soyad || kullanici?.email || "?").slice(0, 1).toLocaleUpperCase("tr-TR");

  return (
    <div style={{ minHeight: "100vh", background: T.renk.zemin,
      backgroundImage: `radial-gradient(${T.renk.cizgi} 1px, transparent 1.2px)`, backgroundSize: "22px 22px" }}>
      <header style={{ position: "sticky", top: 0, zIndex: 60, background: T.renk.yan,
        boxShadow: "0 1px 0 rgba(255,255,255,.04), 0 6px 20px rgba(15,42,36,.18)" }}>
        <div style={{ height: 58, display: "flex", alignItems: "center", gap: 14, padding: dar ? "0 12px" : "0 22px",
          maxWidth: 1600, margin: "0 auto" }}>
          <button onClick={() => git("dashboard")} title="Panel"
            style={{ border: "none", background: "none", padding: 0, cursor: "pointer", display: "flex", flexShrink: 0 }}>
            <Logo boyut={32} />
          </button>

          {dar ? (
            <div style={{ flex: 1, minWidth: 0, color: "#fff", fontFamily: T.font.baslik, fontWeight: 600, fontSize: 16,
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{aktifOge?.ad || ""}</div>
          ) : (
            <nav className="ust-nav" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "stretch", height: "100%",
              overflowX: "auto", scrollbarWidth: "none" }}>
              {sayfalar.map((gr, gi) => (
                <div key={gr.grup} style={{ display: "flex", alignItems: "stretch" }}>
                  {gi > 0 && <span style={{ width: 1, background: "rgba(255,255,255,.09)", margin: "18px 6px" }} />}
                  {gr.ogeler.map(o => <NavSekme key={o.id} o={o} secili={o.id === aktif}
                    kompakt={genislik < 1180} onClick={() => git(o.id)} />)}
                </div>
              ))}
            </nav>
          )}

          <button onClick={() => setPalet(true)} title="Hızlı geçiş (Ctrl+K)"
            style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0, cursor: "pointer",
              background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.12)", color: "#c9d8d2",
              borderRadius: T.r.tam, padding: dar ? "7px 11px" : "7px 9px 7px 14px", fontSize: 12.5 }}>
            <span>⌕{dar ? "" : " Ara veya git"}</span>
            {!dar && <kbd style={{ fontFamily: T.font.mono, fontSize: 10.5, padding: "2px 6px", borderRadius: 6,
              background: "rgba(255,255,255,.1)", color: "#e7efe9" }}>Ctrl K</kbd>}
          </button>

          <div style={{ position: "relative", flexShrink: 0 }}>
            <button onClick={() => setProfilAcik(a => !a)} title={kullanici?.ad_soyad || ""}
              style={{ width: 34, height: 34, borderRadius: "50%", border: `2px solid ${T.renk.bakir}`, cursor: "pointer",
                background: T.renk.bakirAcik, color: T.renk.yan, fontWeight: 700, fontSize: 13.5 }}>{bas}</button>
            {profilAcik && (
              <>
                <div onClick={() => setProfilAcik(false)} style={{ position: "fixed", inset: 0, zIndex: 1 }} />
                <div style={{ position: "absolute", right: 0, top: 44, zIndex: 2, width: 230, background: "#fff",
                  borderRadius: T.r.lg, boxShadow: T.golge.lg, border: `1px solid ${T.renk.cizgi}`, overflow: "hidden" }}>
                  <div style={{ padding: "14px 16px", borderBottom: `1px solid ${T.renk.cizgi}` }}>
                    <div style={{ fontWeight: 650, fontSize: 13.5 }}>{kullanici?.ad_soyad || kullanici?.email}</div>
                    <div style={{ fontSize: 11, color: T.renk.bakir, fontWeight: 600, marginTop: 2, fontFamily: T.font.mono,
                      textTransform: "uppercase", letterSpacing: ".04em" }}>{kullanici?.rol_ad || "—"}</div>
                  </div>
                  <MenuSatir onClick={() => git("ayarlar")}>⚙  Ayarlar ve kullanıcılar</MenuSatir>
                  <MenuSatir onClick={() => { setProfilAcik(false); onCikis(); }} renk={T.renk.hata}>⏻  Çıkış yap</MenuSatir>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1480, margin: "0 auto", padding: dar ? "18px 14px 96px" : "26px 28px 56px", minWidth: 0 }}>
        {children}
      </main>

      {dar && <AltDock aktif={aktif} sayfalar={duzListe} onGit={git} onTumu={() => setPalet(true)} />}
      {palet && <Palet sayfalar={duzListe} yetkiVar={yetkiVar} aktif={aktif} onGit={git} onKapat={() => setPalet(false)} />}
    </div>
  );
}

function NavSekme({ o, secili, kompakt, onClick }) {
  const [ust, setUst] = useState(false);
  return (
    <button onClick={onClick} title={o.ad} onMouseEnter={() => setUst(true)} onMouseLeave={() => setUst(false)}
      style={{ position: "relative", border: "none", background: "none", cursor: "pointer", whiteSpace: "nowrap",
        padding: kompakt ? "0 10px" : "0 13px", display: "flex", alignItems: "center", gap: 7, fontSize: 13,
        fontWeight: secili ? 650 : 500, color: secili ? "#fff" : ust ? "#e2ece8" : "#9fb8b0", transition: "color .12s" }}>
      <span style={{ fontSize: 12.5, opacity: secili ? 1 : .8, color: secili ? T.renk.bakir : "inherit" }}>{o.ikon}</span>
      {o.ad}
      <span style={{ position: "absolute", left: 10, right: 10, bottom: 0, height: 3, borderRadius: "3px 3px 0 0",
        background: secili ? T.renk.bakir : ust ? "rgba(255,255,255,.18)" : "transparent", transition: "background .15s" }} />
    </button>
  );
}

function MenuSatir({ children, onClick, renk }) {
  return (
    <button onClick={onClick} style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 16px",
      border: "none", background: "#fff", cursor: "pointer", fontSize: 13, color: renk || T.renk.metin }}
      onMouseEnter={e => (e.currentTarget.style.background = T.renk.yuzey)}
      onMouseLeave={e => (e.currentTarget.style.background = "#fff")}>{children}</button>
  );
}

// Telefon: altta 4 ana sayfa + "Tümü"
function AltDock({ aktif, sayfalar, onGit, onTumu }) {
  const ana = ["dashboard", "yapilacaklar", "musteriler", "projeler"]
    .map(id => sayfalar.find(s => s.id === id)).filter(Boolean);
  const oge = (key, ikon, ad, secili, onClick) => (
    <button key={key} onClick={onClick} style={{ flex: 1, border: "none", background: "none", cursor: "pointer",
      display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "8px 0 6px",
      color: secili ? "#fff" : "#9fb8b0", fontSize: 10.5, fontWeight: secili ? 650 : 500 }}>
      <span style={{ fontSize: 16, width: 34, height: 26, display: "grid", placeItems: "center", borderRadius: T.r.tam,
        background: secili ? T.renk.bakir : "transparent", color: "#fff" }}>{ikon}</span>{ad}
    </button>
  );
  return (
    <nav style={{ position: "fixed", left: 10, right: 10, bottom: 10, zIndex: 70, display: "flex",
      background: T.renk.yan, borderRadius: 18, boxShadow: T.golge.lg, padding: "0 4px" }}>
      {ana.map(o => oge(o.id, o.ikon, o.ad, o.id === aktif, () => onGit(o.id)))}
      {oge("tumu", "⋯", "Tümü", !ana.some(o => o.id === aktif), onTumu)}
    </nav>
  );
}

// Hızlı geçiş paleti — sayfalar + hızlı işlemler, klavyeyle gezilir
function Palet({ sayfalar, yetkiVar, aktif, onGit, onKapat }) {
  const [ara, setAra] = useState("");
  const [sec, setSec] = useState(0);
  const girdi = useRef(null);
  useEffect(() => { girdi.current?.focus(); }, []);

  const sonuc = useMemo(() => {
    const q = kucuk(ara.trim());
    const s = sayfalar.map(o => ({ ...o, tur: "Sayfa", hedef: o.id, p: null }));
    const e = EYLEMLER.filter(x => yetkiVar(x.modul[0], x.modul[1]))
      .map(x => ({ ...x, tur: "Yeni kayıt", hedef: x.sayfa, p: x.param }));
    return [...s, ...e].filter(x => !q || kucuk(x.ad).includes(q));
  }, [ara, sayfalar, yetkiVar]);

  useEffect(() => { setSec(0); }, [ara]);
  const sec1 = sonuc[Math.min(sec, sonuc.length - 1)];

  const tus = e => {
    if (e.key === "Escape") onKapat();
    else if (e.key === "ArrowDown") { e.preventDefault(); setSec(i => Math.min(i + 1, sonuc.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSec(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && sec1) onGit(sec1.hedef, sec1.p);
  };

  let sonTur = null;
  return (
    <div onClick={onKapat} style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(15,42,36,.42)",
      backdropFilter: "blur(3px)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "12vh 14px 14px" }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, background: "#fff", borderRadius: 18,
        boxShadow: T.golge.lg, overflow: "hidden", border: `1px solid ${T.renk.cizgi}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${T.renk.cizgi}` }}>
          <span style={{ color: T.renk.bakir, fontSize: 18 }}>⌕</span>
          <input ref={girdi} value={ara} onChange={e => setAra(e.target.value)} onKeyDown={tus}
            placeholder="Sayfa ya da işlem yaz… (ör. görev, proje, mali)"
            style={{ flex: 1, border: "none", outline: "none", fontSize: 15.5, background: "none", color: T.renk.metin }} />
          <kbd style={{ fontFamily: T.font.mono, fontSize: 10.5, padding: "2px 6px", borderRadius: 6,
            background: T.renk.yuzey, color: T.renk.metinSoluk }}>Esc</kbd>
        </div>
        <div style={{ maxHeight: "56vh", overflowY: "auto", padding: "6px 0 8px" }}>
          {!sonuc.length && <div style={{ padding: "22px 18px", color: T.renk.metinPasif, fontSize: 13 }}>Eşleşen yok.</div>}
          {sonuc.map((x, i) => {
            const baslik = x.tur !== sonTur ? (sonTur = x.tur) : null;
            const secili = i === Math.min(sec, sonuc.length - 1);
            return (
              <div key={x.id}>
                {baslik && <div style={{ padding: "10px 18px 4px", fontSize: 10.5, fontWeight: 700, color: T.renk.metinPasif,
                  fontFamily: T.font.mono, textTransform: "uppercase", letterSpacing: ".06em" }}>{baslik}</div>}
                <button onMouseEnter={() => setSec(i)} onClick={() => onGit(x.hedef, x.p)}
                  style={{ display: "flex", alignItems: "center", gap: 12, width: "calc(100% - 16px)", margin: "0 8px",
                    padding: "9px 10px", border: "none", borderRadius: T.r.md, cursor: "pointer", textAlign: "left",
                    background: secili ? T.renk.markaAcik : "transparent", color: T.renk.metin, fontSize: 13.5 }}>
                  <span style={{ width: 28, height: 28, borderRadius: 8, display: "grid", placeItems: "center", fontSize: 13,
                    background: x.tur === "Sayfa" ? T.renk.yuzey : T.renk.bakirAcik,
                    color: x.tur === "Sayfa" ? T.renk.marka : T.renk.bakir }}>{x.ikon}</span>
                  <span style={{ flex: 1 }}>{x.ad}</span>
                  {x.id === aktif && <span style={{ fontSize: 11, color: T.renk.metinPasif }}>buradasın</span>}
                  {secili && <span style={{ fontSize: 11, color: T.renk.marka, fontFamily: T.font.mono }}>↵</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
