// ─────────────────────────────────────────────────────────────────────────────
// Yapılacaklar için hazır görev paketleri ve tarih hesapları (saf fonksiyonlar).
//
// Yasal tarihler 2026-12 itibarıyla geçerli kurallardan alındı (GİB / SGK).
// GİB tatil ve bayramlarda süreleri uzatabilir; kullanıcı tarihleri her zaman
// elle düzenleyebilir. Mali müşavirle bir kez teyit edilmesi önerilir.
// ─────────────────────────────────────────────────────────────────────────────

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const aySonu = (y, m) => new Date(y, m + 1, 0).getDate();   // m: 0-11

// Ayın belirli günü (gun=31 → ay sonu). Bugün veya sonrasındaki ilk tarih.
export function sonrakiAylik(gun, bugun = new Date()) {
  const b = new Date(bugun.getFullYear(), bugun.getMonth(), bugun.getDate());
  for (let i = 0; i < 3; i++) {
    const y = b.getFullYear(), m = b.getMonth() + i;
    const d = new Date(y, m, 1);
    const g = Math.min(gun, aySonu(d.getFullYear(), d.getMonth()));
    const aday = new Date(d.getFullYear(), d.getMonth(), g);
    if (aday >= b) return iso(aday);
  }
  return null;
}

// Belirli aylarda (1-12) belirli gün. Bugün veya sonrasındaki ilk tarih.
export function sonrakiAylarda(aylar, gun, bugun = new Date()) {
  const b = new Date(bugun.getFullYear(), bugun.getMonth(), bugun.getDate());
  for (let yil = b.getFullYear(); yil <= b.getFullYear() + 1; yil++) {
    for (const ay of [...aylar].sort((x, y) => x - y)) {
      const g = Math.min(gun, aySonu(yil, ay - 1));
      const aday = new Date(yil, ay - 1, g);
      if (aday >= b) return iso(aday);
    }
  }
  return null;
}

// Görev tekrarlarını bir sonraki tarihe öteler (arayüzde "ertele" için)
export function gunEkle(tarih, gun) {
  const d = tarih ? new Date(tarih + "T00:00:00") : new Date();
  d.setDate(d.getDate() + gun);
  return iso(d);
}

export const bugunIso = () => iso(new Date());

// ── Paketler ────────────────────────────────────────────────────────────────
// tarih(bugun) → ilk son tarih · tekrar: yok|haftalik|aylik|uc_aylik|yillik
export const PAKETLER = [
  {
    id: "yasal", ad: "Yasal ve mali takvim",
    aciklama: "Ltd. şirketin her ay ve her yıl kaçırmaması gereken beyan ve ödemeler.",
    gorevler: [
      { baslik: "KDV beyannamesi (KDV1) ve ödemesi", tekrar: "aylik", tarih: b => sonrakiAylik(28, b),
        aciklama: "Önceki ayın KDV'si · e-Beyanname · her ayın 28'i", hatirlat_gun: 5, oncelik: "yuksek" },
      { baslik: "Muhtasar ve prim hizmet beyannamesi", tekrar: "aylik", tarih: b => sonrakiAylik(26, b),
        aciklama: "Ücret, kira ve serbest meslek stopajı + SGK bildirimi · her ayın 26'sı", hatirlat_gun: 5, oncelik: "yuksek" },
      { baslik: "Damga vergisi beyannamesi (varsa)", tekrar: "aylik", tarih: b => sonrakiAylik(26, b),
        aciklama: "Sözleşme/bordro damga vergisi · her ayın 26'sı", hatirlat_gun: 3 },
      { baslik: "SGK primi ödemesi (çalışanlar)", tekrar: "aylik", tarih: b => sonrakiAylik(31, b),
        aciklama: "Önceki ayın primleri · ayın son günü", hatirlat_gun: 5, oncelik: "yuksek" },
      { baslik: "Bağ-Kur primi (ortaklar)", tekrar: "aylik", tarih: b => sonrakiAylik(31, b),
        aciklama: "Zamanında ödenirse 5 puan indirim korunur · ayın son günü", hatirlat_gun: 5, oncelik: "yuksek" },
      { baslik: "Geçici vergi beyannamesi", tekrar: "uc_aylik", tarih: b => sonrakiAylarda([2, 5, 8, 11], 17, b),
        aciklama: "Çeyrek dönem kârı üzerinden · 17 Şubat / Mayıs / Ağustos / Kasım (bayramda uzayabilir)", hatirlat_gun: 7, oncelik: "yuksek" },
      { baslik: "Olağan genel kurul toplantısı", tekrar: "yillik", tarih: b => sonrakiAylarda([3], 31, b),
        aciklama: "Ltd. için hesap döneminden sonraki 3 ay içinde · 31 Mart", hatirlat_gun: 21 },
      { baslik: "Kurumlar vergisi beyannamesi", tekrar: "yillik", tarih: b => sonrakiAylarda([4], 30, b),
        aciklama: "Yıllık beyan · 30 Nisan", hatirlat_gun: 21, oncelik: "yuksek" },
      { baslik: "Ticaret odası aidatı (1. taksit)", tekrar: "yillik", tarih: b => sonrakiAylarda([6], 30, b),
        aciklama: "Kayıt yılında aidat alınmaz", hatirlat_gun: 10 },
      { baslik: "Ticaret odası aidatı (2. taksit)", tekrar: "yillik", tarih: b => sonrakiAylarda([10], 31, b),
        aciklama: "Kayıt yılında aidat alınmaz", hatirlat_gun: 10 },
    ],
  },
  {
    id: "duzen", ad: "Düzenli işletme işleri",
    aciklama: "Muhasebeci, nakit planı ve yıllık kontroller.",
    gorevler: [
      { baslik: "Fatura ve belgeleri mali müşavire gönder", tekrar: "aylik", tarih: b => sonrakiAylik(5, b),
        aciklama: "Önceki ayın alış/satış faturaları, banka dökümü", kategori: "mali", hatirlat_gun: 2 },
      { baslik: "6 aylık mali tabloyu gerçekleşenle karşılaştır", tekrar: "aylik", tarih: b => sonrakiAylik(10, b),
        aciklama: "Plan ve gerçekleşen farkına bak, gelecek ayları güncelle", kategori: "mali" },
      { baslik: "Açık alacakları kontrol et ve hatırlat", tekrar: "haftalik", tarih: b => gunEkle(iso(b), (8 - b.getDay()) % 7 || 7),
        aciklama: "Cari'de vadesi geçenler", kategori: "mali" },
      { baslik: "Asgari ücret ve prim oranlarını güncelle", tekrar: "yillik", tarih: b => sonrakiAylarda([1], 15, b),
        aciklama: "6 Aylık Mali Tablo → Varsayımlar", kategori: "mali" },
      { baslik: "e-Fatura / e-Defter ciro eşiğini kontrol et", tekrar: "yillik", tarih: b => sonrakiAylarda([12], 31, b),
        aciklama: "Brüt satış 3 milyon TL'yi aşarsa ertesi yıl 1 Temmuz'dan e-Fatura zorunlu", kategori: "mali" },
    ],
  },
  {
    id: "kurulus", ad: "Şirket kuruluş kontrol listesi",
    aciklama: "Yeni kurulan Ltd. için tek seferlik işler. Tarihleri kendine göre düzenle.",
    gorevler: [
      { baslik: "e-Arşiv / e-Fatura başvurusu", tarih: b => gunEkle(iso(b), 7),
        aciklama: "2026'dan itibaren Ltd. tüm faturaları elektronik keser; B2B müşteriler için e-Fatura önerilir", oncelik: "yuksek" },
      { baslik: "SGK işyeri bildirgesi", tarih: b => gunEkle(iso(b), 7),
        aciklama: "İlk çalışan başlamadan önce · geç bildirim cezası yüksek", oncelik: "yuksek" },
      { baslik: "Ortakların Bağ-Kur kaydını kontrol et", tarih: b => gunEkle(iso(b), 7),
        aciklama: "Başka işte 4/a sigortalı ortak Bağ-Kur ödemez" },
      { baslik: "KEP adresi al", tarih: b => gunEkle(iso(b), 14), aciklama: "Resmi tebligatlar için" },
      { baslik: "Şirket banka hesabı ve POS", tarih: b => gunEkle(iso(b), 14) },
      { baslik: "Mali mühür / e-imza", tarih: b => gunEkle(iso(b), 14) },
      { baslik: "Mali müşavirle ilk toplantı: takvimi teyit et", tarih: b => gunEkle(iso(b), 10),
        aciklama: "Muhtasarın 3 aylık verilmesi, geçici vergi dönemleri, KDV2 durumu" },
    ],
  },
];
