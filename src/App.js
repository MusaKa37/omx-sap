import { useState, useEffect, useCallback } from "react";
import { api, getSession, setSession, sessionValid, refreshSession, signIn, signOut } from "./services/api";
import { SB_URL } from "./services/config";
import { Kabuk, Logo } from "./ui/Kabuk";
import { T } from "./ui/theme";
import { Btn, Giris, Alan, Kart, useBildirim } from "./ui/kit";

import Panel        from "./modules/Panel";
import Yapilacaklar from "./modules/Yapilacaklar";
import Musteriler   from "./modules/Musteriler";
import Projeler     from "./modules/Projeler";
import TeknikBilgi  from "./modules/TeknikBilgi";
import Cariler      from "./modules/Cariler";
import Malzeme      from "./modules/Malzeme";
import ParcaArama   from "./modules/ParcaArama";
import Kasa         from "./modules/Kasa";
import Muhasebe     from "./modules/Muhasebe";
import MaliTablo    from "./modules/MaliTablo";
import Ayarlar      from "./modules/Ayarlar";
import Yapim        from "./modules/Yapim";

const MODULLER = {
  dashboard:    Panel,
  yapilacaklar: Yapilacaklar,
  musteriler:   Musteriler,
  takip:        Musteriler,   // eski bağlantılar için
  projeler:     Projeler,
  bilgi:        TeknikBilgi,
  cariler:      Cariler,
  malzeme:      Malzeme,
  parca:        ParcaArama,
  kasa:         Kasa,
  muhasebe:     Muhasebe,
  malitablo:    MaliTablo,
  ayarlar:      Ayarlar,
};

export default function App() {
  const [oturum, setOturum]   = useState(null);
  const [profil, setProfil]   = useState(null);   // app_users kaydı + rol
  const [yetkiler, setYetki]  = useState({});     // { modul: {goruntule, ekle, ...} }
  // Sayfa adres çubuğunda (#musteriler) tutulur: yenileyince aynı sayfa açılır, geri tuşu çalışır
  const [sayfa, setSayfa]     = useState(() => hashSayfa() || "dashboard");
  const [param, setParam]     = useState(null);   // sayfaya geçerken taşınan seçim (ör. { leadId })
  const [hazir, setHazir]     = useState(false);
  const [giris, setGiris]     = useState({ email: "", sifre: "", hata: "", bekle: false });
  const { goster, Bildirimler } = useBildirim();

  // ── Oturum geri yükleme ───────────────────────────────────────────────────
  useEffect(() => {
    const s = getSession();
    if (!s) { setHazir(true); return; }
    if (sessionValid(s)) { setOturum(s); setHazir(true); return; }
    refreshSession().then(yeni => { if (yeni) setOturum(yeni); else setSession(null); setHazir(true); });
  }, []);

  // ── Profil + yetki yükleme ────────────────────────────────────────────────
  const profilYukle = useCallback(async () => {
    if (!oturum?.user?.id) return;
    try {
      const u = await api.list("app_users", {
        select: "*,rol:roles(kod,ad)", eq: { id: oturum.user.id }, limit: 1,
      });
      const kul = u[0] || { id: oturum.user.id, email: oturum.user.email };
      setProfil({ ...kul, rol_kod: kul.rol?.kod, rol_ad: kul.rol?.ad });
      if (kul.role_id) {
        const izin = await api.list("role_permissions", { eq: { role_id: kul.role_id } });
        const harita = {};
        izin.forEach(p => { harita[p.modul] = p; });
        setYetki(harita);
      }
    } catch (e) {
      goster("Kullanıcı profili okunamadı: " + e.message, "hata");
      setProfil({ id: oturum.user.id, email: oturum.user.email });
    }
  }, [oturum, goster]);

  useEffect(() => { if (oturum) profilYukle(); }, [oturum, profilYukle]);

  const yetkiVar = useCallback((modul, islem = "goruntule") => {
    if (!modul) return true;
    if (profil?.rol_kod === "admin") return true;
    return !!yetkiler[modul]?.[islem];
  }, [profil, yetkiler]);

  async function girisYap() {
    setGiris(g => ({ ...g, bekle: true, hata: "" }));
    try {
      const d = await signIn(giris.email.trim(), giris.sifre);
      setOturum(d);
      setGiris({ email: "", sifre: "", hata: "", bekle: false });
    } catch (e) {
      setGiris(g => ({ ...g, hata: e.message, bekle: false }));
    }
  }

  // Sayfa geçişi: isteğe bağlı parametreyle (Cari → Müşteri Takip kaydı gibi)
  const git = useCallback((s, p = null) => {
    setParam(p); setSayfa(s);
    if (window.location.hash !== "#" + s) window.history.pushState(null, "", "#" + s);
  }, []);

  useEffect(() => {
    const h = () => { const s = hashSayfa(); if (s) { setParam(null); setSayfa(s); } };
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, []);

  async function cikisYap() {
    await signOut();
    setOturum(null); setProfil(null); setYetki({}); setSayfa("dashboard");
  }

  if (!hazir) return <Ekran>Yükleniyor…</Ekran>;

  if (!SB_URL) return (
    <Ekran>
      <Kart style={{ maxWidth: 560 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>Supabase bağlantısı tanımlı değil</h2>
        <p style={{ margin: 0, fontSize: 13.5, color: T.renk.metinSoluk, lineHeight: 1.7 }}>
          Uygulama şu iki ortam değişkenine ihtiyaç duyuyor:
        </p>
        <pre style={{ background: "#0f172a", color: "#e2e8f0", padding: 14, borderRadius: 10,
          fontSize: 12, overflowX: "auto", margin: "12px 0 18px" }}>
{`REACT_APP_SB_URL=https://xxxxx.supabase.co
REACT_APP_SB_KEY=sb_publishable_...`}
        </pre>

        <KurulumAdimi baslik="Yayındaki site (Vercel) için">
          Settings → Environment Variables bölümüne ikisini de ekleyin
          (Production, Preview ve Development kutularını işaretleyin), ardından
          Deployments → son dağıtım → ⋯ → <b>Redeploy</b>. Değişkenler derleme
          anında koda gömüldüğü için yeniden dağıtım yapmadan etkili olmaz.
        </KurulumAdimi>

        <KurulumAdimi baslik="Kendi bilgisayarınızda çalıştırıyorsanız">
          Proje kökünde <code>.env.local</code> dosyası oluşturup iki satırı yazın,
          sonra <code>npm start</code> komutunu yeniden çalıştırın.
        </KurulumAdimi>

        <p style={{ margin: "16px 0 0", fontSize: 12.5, color: T.renk.metinPasif, lineHeight: 1.65 }}>
          Değerler: Supabase → Project Settings → API. Publishable (anon) anahtarı
          kullanılır; <b>service_role</b> anahtarı buraya girilmez.
        </p>
      </Kart>
    </Ekran>
  );

  if (!oturum) return <GirisEkrani giris={giris} setGiris={setGiris} onGiris={girisYap} />;

  const Aktif = MODULLER[sayfa] || Yapim;

  return (
    <>
      <Kabuk aktif={sayfa} onGecis={git} yetkiVar={yetkiVar}
        kullanici={profil} onCikis={cikisYap}>
        <Aktif profil={profil} yetkiVar={yetkiVar} goster={goster} git={git} sayfaId={sayfa} param={param} />
      </Kabuk>
      <Bildirimler />
    </>
  );
}

function hashSayfa() {
  const s = decodeURIComponent(window.location.hash.slice(1));
  return MODULLER[s] ? s : null;
}

function KurulumAdimi({ baslik, children }) {
  return (
    <div style={{ borderLeft: `2px solid ${T.renk.marka}`, paddingLeft: 13, marginBottom: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".07em", textTransform: "uppercase",
        color: T.renk.marka, marginBottom: 4 }}>{baslik}</div>
      <div style={{ fontSize: 13, color: T.renk.metinSoluk, lineHeight: 1.65 }}>{children}</div>
    </div>
  );
}

function Ekran({ children }) {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center",
      background: T.renk.zemin, color: T.renk.metinSoluk, padding: 24 }}>{children}</div>
  );
}

function GirisEkrani({ giris, setGiris, onGiris }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", background: T.renk.zemin }}>
      {/* Sol tanıtım paneli */}
      <div style={{ flex: "1 1 52%", background: `radial-gradient(rgba(255,255,255,.07) 1px, transparent 1.2px) 0 0 / 22px 22px, linear-gradient(150deg, ${T.renk.yan} 0%, ${T.renk.markaKoyu} 100%)`,
        color: "#fff", padding: "56px 60px", display: "flex", flexDirection: "column",
        justifyContent: "space-between", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <Logo boyut={38} />
          <div style={{ fontSize: 11, color: T.renk.bakir, letterSpacing: ".14em", textTransform: "uppercase",
            fontFamily: T.font.mono, fontWeight: 600 }}>İş Yönetim Sistemi</div>
        </div>
        <div style={{ maxWidth: 460 }}>
          <h2 style={{ fontSize: 34, fontWeight: 600, fontFamily: T.font.baslik, lineHeight: 1.25, margin: "0 0 16px", letterSpacing: "-.02em" }}>
            İlk görüşmeden faturaya kadar<br />tek sistem.
          </h2>
          <p style={{ fontSize: 14.5, color: "#b9d0c8", lineHeight: 1.75, margin: 0 }}>
            Müşteriler · Projeler · Yapılacaklar · Teknik bilgi · Cari · Muhasebe · Nakit planı.
            Küçük ekip için sade, her işin tek bir yeri olan sistem.
          </p>
        </div>
        <div style={{ fontSize: 11.5, color: "#7d978f" }}>© {new Date().getFullYear()}</div>
      </div>

      {/* Giriş formu */}
      <div style={{ flex: "1 1 48%", display: "grid", placeItems: "center", padding: 32 }}>
        <div style={{ width: "100%", maxWidth: 350 }}>
          <h1 style={{ fontSize: 22, fontWeight: 640, margin: "0 0 6px" }}>Giriş yapın</h1>
          <p style={{ fontSize: 13.5, color: T.renk.metinSoluk, margin: "0 0 24px" }}>
            Kurumsal hesabınızla devam edin.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Alan etiket="E-posta">
              <Giris type="email" value={giris.email} autoComplete="username"
                onChange={e => setGiris(g => ({ ...g, email: e.target.value }))}
                onKeyDown={e => e.key === "Enter" && onGiris()}
                placeholder="ad.soyad@firma.com" />
            </Alan>
            <Alan etiket="Şifre">
              <Giris type="password" value={giris.sifre} autoComplete="current-password"
                onChange={e => setGiris(g => ({ ...g, sifre: e.target.value }))}
                onKeyDown={e => e.key === "Enter" && onGiris()}
                placeholder="••••••••" />
            </Alan>
            {giris.hata && (
              <div style={{ fontSize: 12.5, color: T.renk.hata, background: T.renk.hataAcik,
                padding: "9px 12px", borderRadius: T.r.md }}>{giris.hata}</div>
            )}
            <Btn tur="birincil" boyut="lg" onClick={onGiris} disabled={giris.bekle}
              style={{ justifyContent: "center", marginTop: 4 }}>
              {giris.bekle ? "Giriş yapılıyor…" : "Giriş Yap"}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
