// ─────────────────────────────────────────────────────────────────────────────
// 6 aylık nakit akışı hesabı — saf fonksiyonlar (arayüzden bağımsız, test edilir).
// "ARGIS 6 aylık mali tablo" Excel'indeki formüllerin karşılığı:
//   · personel: brüt + min(brüt, tavan×asgari)×(SGK işveren + işsizlik) − destek
//   · Bağ-Kur: ortak sayısı × asgari ücret × Bağ-Kur oranı
//   · kira (stopajlı): girilen net ÷ (1 − stopaj) ; KDV'siz
//   · beklenmeyen: işletme giderleri × pay
//   · KDV: satışta tahsil − alışta ödenen − devreden ; eksi bakiye devreder
// Tüm tutarlar KDV hariç TL.
// ─────────────────────────────────────────────────────────────────────────────
export const AYLAR = [1, 2, 3, 4, 5, 6];
const n = v => Number(v) || 0;

export function isverenMaliyeti(brut, a) {
  const b = n(brut);
  if (!b) return 0;
  const tavan = n(a.sgk_tavan_kat) * n(a.asgari_ucret);
  const matrah = tavan > 0 ? Math.min(b, tavan) : b;
  return b + matrah * (n(a.sgk_isveren) + n(a.issizlik)) - n(a.asgari_destek);
}

// Bir satırın hücre değeri (override yoksa hesaplanan)
export function satirDegeri(s, ay, a) {
  if (ay < n(s.bas_ay || 1) || ay > n(s.bit_ay || 6)) {
    if (s.bolum !== "tek_seferlik") return 0;
  }
  const endeks = s.artis ? Math.pow(1 + n(a.aylik_artis), ay - 1) : 1;
  switch (s.bolum) {
    case "personel":
      return n(s.kisi) * isverenMaliyeti(s.aylik_tutar, a);
    case "tek_seferlik":
      return ay === n(s.bas_ay || 1) ? n(s.aylik_tutar) : 0;
    case "isletme": {
      const stopaj = s.stopajli && n(a.kira_stopaj) < 1 ? 1 / (1 - n(a.kira_stopaj)) : 1;
      return n(s.aylik_tutar) * stopaj * endeks;
    }
    default:
      return n(s.aylik_tutar) * endeks;
  }
}

// hucreler: { [satir_id]: { [ay]: tutar } }
export function hesapla(satirlar, hucreler, a) {
  const dahil = satirlar.filter(s => s.dahil !== false);
  const deger = {};
  dahil.forEach(s => {
    deger[s.id] = AYLAR.map(ay => {
      const h = hucreler?.[s.id]?.[ay];
      return h != null && h !== "" ? n(h) : satirDegeri(s, ay, a);
    });
  });
  const topla = (filtre) => AYLAR.map((_, i) =>
    dahil.filter(filtre).reduce((t, s) => t + deger[s.id][i], 0));

  const gelir      = topla(s => s.bolum === "gelir");
  const personel   = topla(s => s.bolum === "personel");
  const bagkur     = AYLAR.map(() => n(a.bagkur_kisi) * n(a.asgari_ucret) * n(a.bagkur_oran));
  const isletmeHam = topla(s => s.bolum === "isletme");
  const beklenmeyen = isletmeHam.map(v => v * n(a.beklenmeyen_pay));
  const isletme    = isletmeHam.map((v, i) => v + beklenmeyen[i]);
  const tekSefer   = topla(s => s.bolum === "tek_seferlik");
  const gider      = AYLAR.map((_, i) => personel[i] + bagkur[i] + isletme[i] + tekSefer[i]);
  const brutNet    = AYLAR.map((_, i) => gelir[i] - gider[i]);

  // KDV
  const oran = n(a.kdv_orani);
  const kdvli = s => s.kdv && !s.stopajli;
  const satisKdv = topla(s => s.bolum === "gelir" && kdvli(s)).map(v => v * oran);
  const alisKdv = AYLAR.map((_, i) =>
    (dahil.filter(s => s.bolum !== "gelir" && s.bolum !== "personel" && kdvli(s))
      .reduce((t, s) => t + deger[s.id][i], 0) + beklenmeyen[i]) * oran);
  const odenenKdv = [], devreden = [];
  let onceki = 0;
  AYLAR.forEach((_, i) => {
    const odenecek = Math.max(0, satisKdv[i] - alisKdv[i] - onceki);
    const kalan = onceki + alisKdv[i] + odenecek - satisKdv[i];
    odenenKdv.push(odenecek); devreden.push(kalan); onceki = kalan;
  });
  const kdvEtki = AYLAR.map((_, i) => satisKdv[i] - alisKdv[i] - odenenKdv[i]);

  const net = AYLAR.map((_, i) => brutNet[i] + kdvEtki[i]);
  const kasa = [];
  net.reduce((t, v) => { const k = t + v; kasa.push(k); return k; }, n(a.baslangic_nakdi));

  const top = arr => arr.reduce((t, v) => t + v, 0);
  const enDusuk = Math.min(...kasa);
  const enDusukAy = kasa.indexOf(enDusuk) + 1;
  const vergi = Math.max(0, top(gelir) - top(personel) - top(bagkur) - top(isletme)) * n(a.kurumlar_vergisi);
  const ortGider = top(gider.map((g, i) => g - tekSefer[i])) / 6;

  return {
    deger, gelir, personel, bagkur, isletmeHam, beklenmeyen, isletme, tekSefer, gider, brutNet,
    satisKdv, alisKdv, odenenKdv, devreden, kdvEtki, net, kasa,
    ozet: {
      gelir: top(gelir), gider: top(gider), net: top(net), enDusuk, enDusukAy,
      sermaye: Math.max(0, -enDusuk), vergi,
      dagilim: [
        ["Personel (maaş + SGK)", top(personel)], ["Ortakların Bağ-Kur primi", top(bagkur)],
        ["İşletme giderleri", top(isletme)], ["Kuruluş ve yatırım", top(tekSefer)],
      ],
      // Gelir olmasa kasa kaç ay dayanır (tek seferlikler hariç ortalama gidere göre)
      runway: ortGider > 0 ? kasa[5] / ortGider : null,
    },
  };
}

// Ay başlıkları: dönem başlangıcından itibaren 6 ay
const AY_AD = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export function ayBasliklari(donemBaslangic) {
  const d = donemBaslangic ? new Date(donemBaslangic + "T00:00:00") : new Date();
  return AYLAR.map(i => {
    const x = new Date(d.getFullYear(), d.getMonth() + i - 1, 1);
    return { ad: `${AY_AD[x.getMonth()]} ${String(x.getFullYear()).slice(2)}`,
             bas: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-01`,
             yil: x.getFullYear(), ay: x.getMonth() + 1 };
  });
}

// Excel'deki kalemler — tutarsız (boş) olarak tek tıkla eklenebilir
export const HAZIR_KALEMLER = [
  ["gelir", "Mühendislik / tasarım hizmeti", { kdv: true, artis: false }],
  ["gelir", "PCB / kablaj / pano satışı", { kdv: true, artis: false }],
  ["gelir", "Yazılım hizmeti", { kdv: true, artis: false }],
  ["personel", "Elektronik tasarım mühendisi", { kisi: 0, artis: false }],
  ["personel", "Kablaj / pano teknisyeni", { kisi: 0, artis: false }],
  ["personel", "Gömülü yazılım mühendisi", { kisi: 0, artis: false }],
  ["isletme", "Kira", { stopajli: true }],
  ["isletme", "Aidat / ortak alan", {}],
  ["isletme", "Elektrik", {}],
  ["isletme", "Doğalgaz / ısınma", {}],
  ["isletme", "Su", {}],
  ["isletme", "İnternet + telefon", {}],
  ["isletme", "Mali müşavir (SMMM)", { kdv: true }],
  ["isletme", "Yazılım lisansları (CAD, ofis vb.)", { kdv: true }],
  ["isletme", "Banka, e-fatura, mali mühür", { kdv: true }],
  ["isletme", "Ulaşım / yakıt", {}],
  ["isletme", "Pazarlama, web sitesi, tanıtım, AI", {}],
  ["isletme", "Sarf malzeme, prototip (PCB, komponent)", { kdv: true }],
  ["isletme", "İşyeri sigortası", {}],
  ["isletme", "Ticaret odası aidatı (aylık karşılık)", {}],
  ["isletme", "Vergi vb. giderler", { kdv: true }],
  ["tek_seferlik", "Şirket kuruluşu", {}],
  ["tek_seferlik", "Kira depozitosu", {}],
  ["tek_seferlik", "Bilgisayar ve yazılım ekipmanı", { kdv: true }],
  ["tek_seferlik", "Ölçüm / üretim ekipmanı", { kdv: true }],
  ["tek_seferlik", "Mobilya / tezgah", { kdv: true }],
  ["tek_seferlik", "ISO 9001 / 14001 / 45001", { kdv: true }],
  ["tek_seferlik", "CE işaretleme / test", { kdv: true }],
];
