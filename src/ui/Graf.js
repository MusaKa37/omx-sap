// ─────────────────────────────────────────────────────────────────────────────
// Obsidian benzeri ilişki grafiği (kütüphanesiz)
// Kuvvet yönelimli yerleşim: düğümler birbirini iter, bağlantılar yay gibi çeker,
// merkeze hafif çekim. Konumlar deterministik başlar → her açılışta aynı şekil.
// Tekerlek: yakınlaştır · sürükle: kaydır · düğüme gel: komşuları vurgula · tıkla: aç
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import { T } from "./theme";

/**
 * dugumler: [{ id, ad, renk?, hayalet?, boyut? }]   (hayalet = henüz oluşturulmamış bağlantı hedefi)
 * kenarlar: [{ a, b }]                               (düğüm id'leri)
 */
export function yerlesim(dugumler, kenarlar, tur) {
  const n = dugumler.length;
  if (!n) return {};
  const ix = new Map(dugumler.map((d, i) => [d.id, i]));
  const x = new Float64Array(n), y = new Float64Array(n);
  // Altın açı sarmalı: üst üste binmeyen, tekrarlanabilir başlangıç
  for (let i = 0; i < n; i++) {
    const r = 30 * Math.sqrt(i + 1), a = i * 2.399963;
    x[i] = r * Math.cos(a); y[i] = r * Math.sin(a);
  }
  const E = kenarlar.map(k => [ix.get(k.a), ix.get(k.b)]).filter(([a, b]) => a != null && b != null && a !== b);
  const derece = new Float64Array(n);
  E.forEach(([a, b]) => { derece[a]++; derece[b]++; });

  const adim = tur ?? Math.min(400, 120 + n * 2);
  const itme = 2600, yay = 0.04, uzunluk = 70, merkez = 0.012;
  const vx = new Float64Array(n), vy = new Float64Array(n);
  for (let t = 0; t < adim; t++) {
    const sicaklik = 1 - t / adim;
    vx.fill(0); vy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = x[i] - x[j], dy = y[i] - y[j];
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = (i - j) * 0.1; dy = 0.1; d2 = 0.02; }
        if (d2 > 160000) continue;                  // uzak çiftleri atla (400px)
        const f = itme / d2, d = Math.sqrt(d2);
        vx[i] += f * dx / d; vy[i] += f * dy / d;
        vx[j] -= f * dx / d; vy[j] -= f * dy / d;
      }
    }
    for (const [a, b] of E) {
      const dx = x[b] - x[a], dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = yay * (d - uzunluk);
      vx[a] += f * dx / d; vy[a] += f * dy / d;
      vx[b] -= f * dx / d; vy[b] -= f * dy / d;
    }
    for (let i = 0; i < n; i++) {
      // Bağlantısız düğümler merkeze biraz daha fazla çekilir (Obsidian'daki "yetim" bulutu)
      const m = merkez * (derece[i] ? 1 : 2.2);
      vx[i] -= x[i] * m; vy[i] -= y[i] * m;
      const hiz = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      const sinir = 18 * sicaklik + 0.5;
      const k = hiz > sinir ? sinir / hiz : 1;
      x[i] += vx[i] * k; y[i] += vy[i] * k;
    }
  }
  const sonuc = {};
  dugumler.forEach((d, i) => { sonuc[d.id] = { x: x[i], y: y[i], derece: derece[i] }; });
  return sonuc;
}

export function Graf({ dugumler, kenarlar, seciliId, onSec, yukseklik = 420, etiketler = "otomatik", bosMesaj }) {
  const konum = useMemo(() => yerlesim(dugumler, kenarlar), [dugumler, kenarlar]);
  const [uzerinde, setUzerinde] = useState(null);
  const [gorus, setGorus] = useState(null);            // { x, y, w, h } — viewBox
  const [piksel, setPiksel] = useState({ w: 600, h: 400 });   // SVG'nin ekrandaki boyutu
  const surukle = useRef(null);
  const svgRef = useRef(null);

  // Düğüm ve yazı boyutu ekranda sabit kalsın diye gerçek genişliği izle
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const olc = () => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setPiksel(p => (p.w === r.width && p.h === r.height) ? p : { w: r.width, h: r.height });
    };
    olc();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(olc);
    ro.observe(svg);
    return () => ro.disconnect();
  }, [dugumler.length]);

  // Sınırlara sığdır (veri değişince sıfırla)
  const sinir = useMemo(() => {
    const ks = Object.values(konum);
    if (!ks.length) return { x: -100, y: -100, w: 200, h: 200 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ks.forEach(k => { x0 = Math.min(x0, k.x); y0 = Math.min(y0, k.y); x1 = Math.max(x1, k.x); y1 = Math.max(y1, k.y); });
    const pay = 60;
    return { x: x0 - pay, y: y0 - pay, w: Math.max(200, x1 - x0 + pay * 2), h: Math.max(160, y1 - y0 + pay * 2) };
  }, [konum]);
  useEffect(() => { setGorus(null); }, [sinir]);
  const vb = gorus || sinir;

  const komsu = useMemo(() => {
    const h = {};
    kenarlar.forEach(({ a, b }) => { (h[a] ||= new Set()).add(b); (h[b] ||= new Set()).add(a); });
    return h;
  }, [kenarlar]);

  const odak = uzerinde ?? null;
  const yakin = id => !odak || id === odak || komsu[odak]?.has(id);
  const etiketGoster = d => etiketler === "hep" || (etiketler === "otomatik" &&
    (dugumler.length <= 40 || d.id === seciliId || d.id === odak || komsu[odak]?.has(d.id) || (konum[d.id]?.derece || 0) >= 3));

  const tekerlek = useCallback(e => {
    e.preventDefault();
    const svg = svgRef.current; if (!svg) return;
    const r = svg.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    setGorus(g => {
      const v = g || sinir;
      const w = Math.min(Math.max(v.w * k, 80), sinir.w * 6), h = w * (v.h / v.w);
      return { x: v.x + (v.w - w) * px, y: v.y + (v.h - h) * py, w, h };
    });
  }, [sinir]);

  // Pasif olmayan wheel dinleyicisi (sayfanın kaymasını engellemek için)
  useEffect(() => {
    const svg = svgRef.current; if (!svg) return;
    svg.addEventListener("wheel", tekerlek, { passive: false });
    return () => svg.removeEventListener("wheel", tekerlek);
  }, [tekerlek]);

  if (!dugumler.length) {
    return <div style={{ height: yukseklik, display: "grid", placeItems: "center", color: T.renk.metinPasif,
      fontSize: 13 }}>{bosMesaj || "Gösterilecek bağlantı yok"}</div>;
  }

  // viewBox birimi → piksel: preserveAspectRatio "meet" olduğundan dar eksen belirleyicidir
  const olcek = Math.max(vb.w / piksel.w, vb.h / piksel.h);
  return (
    <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} width="100%" height={yukseklik}
      style={{ display: "block", cursor: surukle.current ? "grabbing" : "grab", userSelect: "none",
        background: "radial-gradient(circle at 50% 50%, #ffffff 0%, #f8f7fc 100%)", borderRadius: 10 }}
      onMouseDown={e => { surukle.current = { x: e.clientX, y: e.clientY, v: vb }; }}
      onMouseMove={e => {
        const s = surukle.current; if (!s) return;
        const r = svgRef.current.getBoundingClientRect();
        const dx = (e.clientX - s.x) * (s.v.w / r.width), dy = (e.clientY - s.y) * (s.v.h / r.height);
        setGorus({ ...s.v, x: s.v.x - dx, y: s.v.y - dy });
      }}
      onMouseUp={() => { surukle.current = null; }}
      onMouseLeave={() => { surukle.current = null; setUzerinde(null); }}
      onDoubleClick={() => setGorus(null)}>
      <g>
        {kenarlar.map(({ a, b }, i) => {
          const p = konum[a], q = konum[b];
          if (!p || !q) return null;
          const aktif = odak && (a === odak || b === odak);
          return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y}
            stroke={aktif ? T.renk.mor : "#cbd5e1"} strokeWidth={(aktif ? 1.6 : 1) * olcek}
            opacity={odak && !aktif ? 0.25 : 0.9} />;
        })}
      </g>
      <g>
        {dugumler.map(d => {
          const k = konum[d.id]; if (!k) return null;
          const r = (d.boyut || 4 + Math.min(8, Math.sqrt(k.derece) * 2.4)) * olcek;
          const secili = d.id === seciliId;
          const soluk = !yakin(d.id);
          return (
            <g key={d.id} transform={`translate(${k.x},${k.y})`} style={{ cursor: "pointer" }}
              opacity={soluk ? 0.2 : 1}
              onMouseEnter={() => setUzerinde(d.id)} onMouseLeave={() => setUzerinde(null)}
              onMouseDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onSec?.(d); }}>
              {secili && <circle r={r + 5 * olcek} fill="none" stroke={T.renk.mor} strokeWidth={2 * olcek} />}
              <circle r={r} fill={d.hayalet ? "#fff" : (d.renk || "#94a3b8")}
                stroke={d.hayalet ? "#94a3b8" : "#fff"} strokeWidth={(d.hayalet ? 1.2 : 1.5) * olcek}
                strokeDasharray={d.hayalet ? `${3 * olcek} ${2 * olcek}` : undefined} />
              {etiketGoster(d) && (
                <text y={r + 12 * olcek} textAnchor="middle" fontSize={11 * olcek}
                  fill={d.hayalet ? T.renk.metinPasif : T.renk.metin}
                  fontWeight={secili || d.id === odak ? 650 : 450}
                  style={{ pointerEvents: "none", paintOrder: "stroke" }}
                  stroke="#fff" strokeWidth={3 * olcek}>{d.ad}</text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
