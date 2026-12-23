import { bakiyeHesapla } from "./Kasa";

test("yürüyen bakiye tarih ve id sırasıyla hesaplanır", () => {
  const h = [
    { id: 3, tarih: "2026-12-05", yon: "cikis", tutar: "350.50" },
    { id: 1, tarih: "2026-12-01", yon: "giris", tutar: 10000 },
    { id: 2, tarih: "2026-12-05", yon: "cikis", tutar: 49.5 },
    { id: 4, tarih: "2026-12-06", yon: "cikis", tutar: 12000 },
  ];
  const { bakiye, yuruyen } = bakiyeHesapla(h);
  expect(yuruyen[1]).toBe(10000);
  expect(yuruyen[2]).toBe(9950.5);
  expect(yuruyen[3]).toBe(9600);
  expect(yuruyen[4]).toBe(-2400);
  expect(bakiye).toBe(-2400);
});

test("boş kasa sıfırdır", () => {
  expect(bakiyeHesapla([]).bakiye).toBe(0);
});
