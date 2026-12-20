// ─────────────────────────────────────────────────────────────────────────────
// Tasarım token'ları — tüm renk/ölçü kararları tek dosyada.
// Modüller ham hex kodu yazmaz, buradan okur.
// ─────────────────────────────────────────────────────────────────────────────
export const T = {
  // "Lehim" paleti: lehim maskesi yeşili + bakır vurgu + sıcak kâğıt zemin.
  renk: {
    marka:        "#0b7a66",
    markaKoyu:    "#085a4c",
    markaAcik:    "#d6efe8",
    bakir:        "#c8743a",   // vurgu: aktif sayfa, odak, önemli rakam
    bakirAcik:    "#f8e7d9",
    yan:          "#0f2a24",   // üst bar zemini
    yanAcik:      "#173a32",
    zemin:        "#f4f2ec",
    kart:         "#ffffff",
    cizgi:        "#e6e2d8",
    cizgiKoyu:    "#d3cec1",
    metin:        "#1b1d1a",
    metinSoluk:   "#66645c",
    metinPasif:   "#9a978c",
    basari:       "#2e8b3e",
    basariAcik:   "#dff1e1",
    uyari:        "#c27c0e",
    uyariAcik:    "#fbefd5",
    hata:         "#cf3a2b",
    hataAcik:     "#fbe3df",
    bilgi:        "#2b6cb0",
    bilgiAcik:    "#dde9f7",
    mor:          "#7a4bc2",
    morAcik:      "#ece4f8",
    yuzey:        "#f0eee8",   // ikincil zemin (rozet, çubuk arka planı)
  },
  r: { sm: 6, md: 10, lg: 14, xl: 20, tam: 999 },
  golge: {
    sm: "0 1px 2px rgba(27,29,26,.06)",
    md: "0 6px 16px rgba(27,29,26,.08)",
    lg: "0 18px 40px rgba(15,42,36,.18)",
  },
  yazi: { xs: 11, sm: 12, md: 13, lg: 15, xl: 18, xxl: 24, hero: 30 },
  font: { baslik: '"Space Grotesk", Inter, -apple-system, "Segoe UI", sans-serif',
          sayi: '"Space Grotesk", Inter, sans-serif',
          mono: '"JetBrains Mono", ui-monospace, Consolas, monospace' },
};

// Proje/sipariş/iş emri durumlarının renk karşılıkları
export const DURUM_RENK = {
  teklif:        [T.renk.metinSoluk, "#f1f5f9"],
  onay_bekliyor: [T.renk.uyari, T.renk.uyariAcik],
  devam:         [T.renk.marka, T.renk.markaAcik],
  beklemede:     [T.renk.uyari, T.renk.uyariAcik],
  tamamlandi:    [T.renk.basari, T.renk.basariAcik],
  garanti:       [T.renk.mor, T.renk.morAcik],
  iptal:         [T.renk.hata, T.renk.hataAcik],
  taslak:        [T.renk.metinSoluk, "#f1f5f9"],
  gonderildi:    [T.renk.bilgi, T.renk.bilgiAcik],
  onaylandi:     [T.renk.basari, T.renk.basariAcik],
  reddedildi:    [T.renk.hata, T.renk.hataAcik],
  kismi_teslim:  [T.renk.uyari, T.renk.uyariAcik],
  teslim_alindi: [T.renk.basari, T.renk.basariAcik],
  acik:          [T.renk.hata, T.renk.hataAcik],
  planlandi:     [T.renk.bilgi, T.renk.bilgiAcik],
  kazanildi:     [T.renk.basari, T.renk.basariAcik],
  kaybedildi:    [T.renk.hata, T.renk.hataAcik],
  bekliyor:      [T.renk.uyari, T.renk.uyariAcik],
};

export const DURUM_ETIKET = {
  teklif: "Teklif", onay_bekliyor: "Onay Bekliyor", devam: "Devam Ediyor",
  beklemede: "Beklemede", tamamlandi: "Tamamlandı", iptal: "İptal", garanti: "Garanti",
  taslak: "Taslak", gonderildi: "Gönderildi", onaylandi: "Onaylandı",
  reddedildi: "Reddedildi", kismi_teslim: "Kısmi Teslim", teslim_alindi: "Teslim Alındı",
  siparise_donustu: "Siparişe Dönüştü", kapandi: "Kapandı", acik: "Açık",
  planlandi: "Planlandı", musteri_bekliyor: "Müşteri Bekliyor",
  hazirlaniyor: "Hazırlanıyor", revize: "Revize", kazanildi: "Kazanıldı",
  kaybedildi: "Kaybedildi", bekliyor: "Bekliyor", pasif: "Pasif", onayli: "Onaylı",
};

export const PROJE_TIPI_ETIKET = {
  elektronik_tasarim: "Elektronik Tasarım", pcb_kablaj: "PCB / Kablaj", pano: "Pano",
  yazilim: "Gömülü Yazılım", muhendislik: "Mühendislik Hizmeti", revizyon: "Revizyon",
  taahhut_montaj: "Taahhüt / Montaj", bakim_servis: "Bakım & Servis", plc_hmi: "PLC / HMI Otomasyon",
  diger: "Diğer",
};

export const FAALIYET_ETIKET = {
  tasarim: "Tasarım", plc_yazilim: "PLC Yazılım", hmi_scada: "HMI / SCADA",
  elektrik_proje: "Elektrik Projesi", panel_imalat: "Pano İmalat",
  saha_montaj: "Saha Montaj", devreye_alma: "Devreye Alma", servis: "Servis",
  egitim: "Eğitim", dokumantasyon: "Dokümantasyon", seyahat: "Seyahat", ofis: "Ofis",
};

export const CUR_SEMBOL = { TRY: "₺", USD: "$", EUR: "€", GBP: "£" };
