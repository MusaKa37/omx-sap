import { hesapla, isverenMaliyeti } from "./nakitHesap";
import { sonrakiAylik, sonrakiAylarda } from "./gorevSablon";

// Değerler "ARGIS 6 aylık mali tablo.xlsx" LibreOffice ile yeniden hesaplanarak alındı
// (gelir 100.000/ay, 1 mühendis 75.000 brüt, kira 20.000 net 3. aydan, Excel'deki diğer kalemler).
const A = { asgari_ucret: 33030, sgk_isveren: 0.1975, issizlik: 0.02, sgk_tavan_kat: 9, asgari_destek: 0,
  bagkur_oran: 0.3075, bagkur_kisi: 2, kdv_orani: 0.2, kurumlar_vergisi: 0.25, kira_stopaj: 0.2,
  aylik_artis: 0, baslangic_nakdi: 0, beklenmeyen_pay: 0.1 };
let id = 0;
const L = (bolum, ad, t, o = {}) => ({ id: ++id, bolum, ad, aylik_tutar: t, kisi: 1, kdv: false,
  stopajli: false, artis: true, bas_ay: 1, bit_ay: 6, dahil: true, ...o });
const S = [L("gelir", "g", 100000, { kdv: true, artis: false }), L("personel", "m", 75000),
  L("isletme", "kira", 20000, { stopajli: true }), L("isletme", "aidat", 1300), L("isletme", "el", 200),
  L("isletme", "dg", 1000), L("isletme", "su", 300), L("isletme", "int", 850),
  L("isletme", "smmm", 6654, { kdv: true }), L("isletme", "yaz", 0, { kdv: true }),
  L("isletme", "banka", 1500, { kdv: true }), L("isletme", "ul", 10000), L("isletme", "paz", 1600),
  L("isletme", "proto", 0, { kdv: true }), L("isletme", "sig", 1000), L("isletme", "oda", 500),
  L("isletme", "temel", 12000), L("isletme", "sarf", 0, { kdv: true }), L("isletme", "vergi", 5000, { kdv: true }),
  L("tek_seferlik", "kur", 60000), L("tek_seferlik", "dep", 40000), L("tek_seferlik", "ek", 20000)];
const H = { 3: { 1: 0, 2: 0 }, 14: { 1: 10000, 2: 5000 }, 18: { 2: 10000, 4: 10000, 6: 10000 } };
const yuvarla = a => a.map(v => Math.round(v * 100) / 100);

test("Excel ile aynı nakit akışı", () => {
  const r = hesapla(S, H, A);
  expect(yuvarla(r.personel)).toEqual(Array(6).fill(91312.5));
  expect(yuvarla(r.bagkur)).toEqual(Array(6).fill(20313.45));
  expect(yuvarla(r.odenenKdv)).toEqual([14331.12, 13231.12, 16031.12, 13831.12, 16031.12, 13831.12]);
  expect(yuvarla(r.kasa)).toEqual([-188720.35, -262940.7, -348161.05, -444381.4, -529601.75, -625822.1]);
  expect(r.ozet.enDusukAy).toBe(6);
  expect(Math.round(r.ozet.sermaye)).toBe(625822);
});

test("boş tablo sıfır üretir", () => {
  const r = hesapla([], {}, { ...A, bagkur_kisi: 0 });
  expect(r.kasa).toEqual(Array(6).fill(0));
  expect(r.ozet.sermaye).toBe(0);
});

test("devreden KDV sonraki aya taşınır", () => {
  const s = [L("gelir", "g", 0, { kdv: true, artis: false }), L("tek_seferlik", "e", 100000, { kdv: true })];
  const r = hesapla(s, { [s[0].id]: { 2: 200000 } }, { ...A, bagkur_kisi: 0, beklenmeyen_pay: 0 });
  expect(yuvarla(r.devreden)).toEqual([20000, 0, 0, 0, 0, 0]);
  expect(yuvarla(r.odenenKdv)).toEqual([0, 20000, 0, 0, 0, 0]);
});

test("SGK tavanı", () => {
  expect(isverenMaliyeti(0, A)).toBe(0);
  expect(Math.round(isverenMaliyeti(1000000, A))).toBe(Math.round(1000000 + 9 * 33030 * 0.2175));
});

test("yasal takvim tarihleri", () => {
  const b = new Date(2026, 11, 20);           // 20 Aralık 2026
  expect(sonrakiAylik(28, b)).toBe("2026-12-28");
  expect(sonrakiAylik(31, new Date(2027, 1, 3))).toBe("2027-02-28");
  expect(sonrakiAylik(5, b)).toBe("2027-01-05");
  expect(sonrakiAylarda([2, 5, 8, 11], 17, b)).toBe("2027-02-17");
  expect(sonrakiAylarda([4], 30, b)).toBe("2027-04-30");
});
