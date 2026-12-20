// ─────────────────────────────────────────────────────────────────────────────
// Obsidian benzeri Markdown işleyici
//
// HTML üretmez, doğrudan React öğesi üretir → dangerouslySetInnerHTML yok,
// not içeriğinden betik/HTML enjeksiyonu mümkün değil. Desteklenenler:
//   # başlıklar · **kalın** · *italik* · ~~üstü çizili~~ · ==vurgu== · `kod`
//   ```kod bloğu``` · > alıntı · - liste · 1. liste · - [ ] görev · ---
//   [[Bağlantı]] · [[Bağlantı|görünen ad]] · #etiket · [metin](https://…) · çıplak URL
// ─────────────────────────────────────────────────────────────────────────────
import { Fragment } from "react";
import { T } from "./theme";

export const MOR = T.renk.mor;            // Obsidian vurgu rengi (bağlantı, etiket)
export const MOR_ACIK = T.renk.morAcik;

const trKucuk = s => String(s || "").toLocaleLowerCase("tr-TR").trim();
export const anahtar = trKucuk;

// [[Hedef#Başlık|Takma ad]] → { hedef, takma }
const WIKI = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;
// Etiket: satır başı veya boşluktan sonra #; yalnızca rakamdan oluşan (#123) etiket sayılmaz
const ETIKET = /(^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu;

/** Metindeki [[bağlantı]] hedefleri (tekrarsız, küçük harf anahtarlarıyla birlikte) */
export function wikiHedefleri(metin) {
  const h = new Map();
  for (const m of String(metin || "").matchAll(WIKI)) {
    const ad = m[1].trim();
    if (ad && !h.has(trKucuk(ad))) h.set(trKucuk(ad), ad);
  }
  return [...h.entries()].map(([k, ad]) => ({ anahtar: k, ad }));
}

/** Metindeki #etiketler (tekrarsız, küçük harf) — kod blokları hariç */
export function etiketleri(metin) {
  const temiz = String(metin || "").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  const s = new Set();
  for (const m of temiz.matchAll(ETIKET)) s.add(trKucuk(m[2]));
  return [...s];
}

/** [[Eski]] bağlantılarını [[Yeni]] yapar (takma ad ve başlık kısmı korunur) */
export function baglantiYenidenAdlandir(metin, eski, yeni) {
  const e = trKucuk(eski);
  return String(metin || "").replace(WIKI, (tam, hedef) =>
    trKucuk(hedef) === e ? tam.replace(hedef, yeni) : tam);
}

/** Hedefi içeren satırdan kısa bir alıntı (geri bağlantı panelinde gösterilir) */
export function baglantiAlintisi(metin, hedefAnahtar, uzunluk = 140) {
  const satir = String(metin || "").split("\n").find(l =>
    [...l.matchAll(WIKI)].some(m => trKucuk(m[1]) === hedefAnahtar));
  if (!satir) return "";
  const t = satir.replace(/^\s*([-*+]|\d+\.|>|#+)\s*/, "").trim();
  return t.length > uzunluk ? t.slice(0, uzunluk - 1) + "…" : t;
}

// ── Satır içi işleyici ──────────────────────────────────────────────────────
// Sıra önemli: kod > wiki > markdown bağlantısı > kalın > üstü çizili > vurgu > italik > URL > etiket
const SATIR_ICI = [
  { tur: "kod",    re: /`([^`\n]+)`/ },
  { tur: "wiki",   re: /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/ },
  { tur: "link",   re: /\[([^\]\n]+)\]\(([^)\s]+)\)/ },
  { tur: "kalin",  re: /\*\*([^*\n]+(?:\*(?!\*)[^*\n]*)*)\*\*/ },
  { tur: "cizik",  re: /~~([^~\n]+)~~/ },
  { tur: "vurgu",  re: /==([^=\n]+)==/ },
  // Önek grubu (m[1]) olan kurallar: eski Safari ilerigeri-bakışı (lookbehind)
  // desteklemediği için önceki karakter yakalanıp düz metin olarak geri basılır.
  { tur: "italik", re: /(^|[^\w*])\*([^*\n]+)\*(?!\*)/, onek: true },
  { tur: "italik", re: /(^|[^\w])_([^_\n]+)_(?!\w)/, onek: true },
  { tur: "url",    re: /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/ },
  { tur: "etiket", re: /(^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/u, onek: true },
];

const guvenliHref = h => /^(https?:|mailto:|tel:)/i.test(h) ? h : null;

function satirIci(metin, ctx, onEk = "i") {
  const cikti = [];
  let kalan = metin, n = 0;
  while (kalan) {
    let enIyi = null;
    for (const k of SATIR_ICI) {
      const m = k.re.exec(kalan);
      if (m && (enIyi === null || m.index < enIyi.m.index)) enIyi = { k, m };
    }
    if (!enIyi) { cikti.push(kalan); break; }
    const { k, m } = enIyi;
    const onek = k.onek ? m[1] : "";
    if (m.index > 0 || onek) cikti.push(kalan.slice(0, m.index) + onek);
    const key = `${onEk}${n++}`;
    // Önekli kurallarda grupları bir kaydır: satirIciOge her zaman m[1]'i içerik bekler
    const m2 = k.onek ? [m[0].slice(onek.length), ...Array.from(m).slice(2)] : m;
    cikti.push(satirIciOge(k.tur, m2, ctx, key));
    kalan = kalan.slice(m.index + m[0].length);
  }
  return cikti;
}

function satirIciOge(tur, m, ctx, key) {
  switch (tur) {
    case "kod":
      return <code key={key} style={{ background: "#f0eee8", padding: "1px 5px", borderRadius: 4,
        fontSize: "0.9em", fontFamily: "ui-monospace, Consolas, monospace", color: "#be185d" }}>{m[1]}</code>;
    case "wiki": {
      const hedef = m[1].trim();
      const var_ = ctx.cozumle ? ctx.cozumle(hedef) : true;
      return (
        <a key={key} href="#bag" title={var_ ? hedef : `${hedef} — henüz yok, tıklayınca oluşturulur`}
          onClick={e => { e.preventDefault(); e.stopPropagation(); ctx.onBaglanti?.(hedef); }}
          style={{ color: MOR, opacity: var_ ? 1 : .55, textDecoration: "none", fontWeight: 550,
            borderBottom: var_ ? "none" : `1px dashed ${MOR}`, cursor: "pointer" }}>
          {(m[2] || "").trim() || hedef}
        </a>
      );
    }
    case "link": {
      const href = guvenliHref(m[2]);
      return href
        ? <a key={key} href={href} target="_blank" rel="noopener noreferrer"
            style={{ color: T.renk.marka }}>{satirIci(m[1], ctx, key)}</a>
        : <span key={key}>{m[0]}</span>;
    }
    case "kalin":  return <strong key={key}>{satirIci(m[1], ctx, key)}</strong>;
    case "cizik":  return <s key={key} style={{ color: T.renk.metinPasif }}>{satirIci(m[1], ctx, key)}</s>;
    case "vurgu":  return <mark key={key} style={{ background: "#fef08a", padding: "0 2px", borderRadius: 3 }}>{satirIci(m[1], ctx, key)}</mark>;
    case "italik": return <em key={key}>{satirIci(m[1], ctx, key)}</em>;
    case "url":
      return <a key={key} href={m[0]} target="_blank" rel="noopener noreferrer"
        style={{ color: T.renk.marka, wordBreak: "break-all" }}>{m[0]}</a>;
    case "etiket":
      return (
        <a key={key} href="#etiket" onClick={e => { e.preventDefault(); e.stopPropagation(); ctx.onEtiket?.(trKucuk(m[1])); }}
          style={{ color: MOR, background: MOR_ACIK, padding: "1px 7px", borderRadius: 999,
            fontSize: "0.88em", textDecoration: "none", fontWeight: 550, cursor: "pointer" }}>#{m[1]}</a>
      );
    default: return m[0];
  }
}

// ── Blok işleyici ───────────────────────────────────────────────────────────
const LISTE = /^(\s*)([-*+]|\d+[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/;
const TABLO_SATIR = /^\s*\|.*\|\s*$/;
const TABLO_AYIRICI = /^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/;

/**
 * Markdown'ı React öğelerine çevirir.
 * ctx: { cozumle(hedef)→bool, onBaglanti(hedef), onEtiket(etiket), onGorev(satirNo) }
 */
export function Markdown({ metin, ctx = {}, bosMetin = "Boş not. Düzenlemek için tıklayın." }) {
  const satirlar = String(metin || "").replace(/\r\n?/g, "\n").split("\n");
  if (!satirlar.some(l => l.trim())) {
    return <div style={{ color: T.renk.metinPasif, fontStyle: "italic", fontSize: 13.5 }}>{bosMetin}</div>;
  }
  const bloklar = [];
  let i = 0, b = 0;
  const yeniKey = () => `b${b++}`;

  while (i < satirlar.length) {
    const l = satirlar[i];

    // Kod bloğu
    if (/^\s*```/.test(l)) {
      const ic = []; i++;
      while (i < satirlar.length && !/^\s*```/.test(satirlar[i])) ic.push(satirlar[i++]);
      i++;
      bloklar.push(<pre key={yeniKey()} style={{ background: "#0f172a", color: "#e2e8f0", padding: "12px 14px",
        borderRadius: 8, fontSize: 12.5, overflowX: "auto", margin: "10px 0",
        fontFamily: "ui-monospace, Consolas, monospace" }}>{ic.join("\n")}</pre>);
      continue;
    }
    // Boş satır
    if (!l.trim()) { i++; continue; }
    // Yatay çizgi
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) {
      bloklar.push(<hr key={yeniKey()} style={{ border: "none", borderTop: `1px solid ${T.renk.cizgi}`, margin: "16px 0" }} />);
      i++; continue;
    }
    // Başlık
    const bs = /^(#{1,6})\s+(.*)$/.exec(l);
    if (bs) {
      const d = bs[1].length;
      const boy = [22, 19, 16.5, 15, 14, 13][d - 1];
      bloklar.push(<div key={yeniKey()} role="heading" aria-level={d} style={{ fontSize: boy, fontWeight: 680,
        margin: d <= 2 ? "18px 0 8px" : "14px 0 6px", letterSpacing: "-.01em",
        color: T.renk.metin }}>{satirIci(bs[2], ctx)}</div>);
      i++; continue;
    }
    // Alıntı / callout
    if (/^\s*>/.test(l)) {
      const ic = [];
      while (i < satirlar.length && /^\s*>/.test(satirlar[i])) ic.push(satirlar[i++].replace(/^\s*>\s?/, ""));
      bloklar.push(<blockquote key={yeniKey()} style={{ margin: "10px 0", padding: "6px 14px",
        borderLeft: `3px solid ${MOR}`, background: "#faf7ff", color: T.renk.metinSoluk, borderRadius: "0 6px 6px 0" }}>
        {ic.map((s, k) => <div key={k}>{satirIci(s, ctx, `q${k}`)}</div>)}
      </blockquote>);
      continue;
    }
    // Tablo: | a | b | satırı + |---|---| ayırıcı
    if (TABLO_SATIR.test(l) && i + 1 < satirlar.length && TABLO_AYIRICI.test(satirlar[i + 1])) {
      const hucre = s => s.trim().replace(/^\||\|$/g, "").split("|").map(x => x.trim());
      const bas = hucre(l); i += 2;
      const govde = [];
      while (i < satirlar.length && TABLO_SATIR.test(satirlar[i])) govde.push(hucre(satirlar[i++]));
      const td = { border: `1px solid ${T.renk.cizgi}`, padding: "6px 10px", textAlign: "left", verticalAlign: "top" };
      bloklar.push(
        <div key={yeniKey()} style={{ overflowX: "auto", margin: "10px 0" }}>
          <table style={{ borderCollapse: "collapse", fontSize: 13, minWidth: "50%" }}>
            <thead><tr>{bas.map((h, k) => <th key={k} style={{ ...td, background: "#faf9f6", fontWeight: 650 }}>
              {satirIci(h, ctx, `th${k}`)}</th>)}</tr></thead>
            <tbody>{govde.map((r, ri) => <tr key={ri}>{bas.map((_, k) => <td key={k} style={td}>
              {satirIci(r[k] || "", ctx, `td${ri}-${k}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }
    // Liste (madde, numaralı, görev)
    if (LISTE.test(l)) {
      const ogeler = [];
      while (i < satirlar.length && LISTE.test(satirlar[i])) {
        const m = LISTE.exec(satirlar[i]);
        ogeler.push({ satir: i, girinti: Math.floor(m[1].replace(/\t/g, "  ").length / 2),
                      isaret: m[2], gorev: m[3], metin: m[4] });
        i++;
      }
      bloklar.push(
        <div key={yeniKey()} style={{ margin: "6px 0" }}>
          {ogeler.map((o, k) => (
            <div key={k} style={{ display: "flex", gap: 8, alignItems: "baseline",
              paddingLeft: 4 + o.girinti * 20, lineHeight: 1.7 }}>
              {o.gorev !== undefined
                ? <input type="checkbox" checked={o.gorev.toLowerCase() === "x"}
                    readOnly={!ctx.onGorev} onChange={() => ctx.onGorev?.(o.satir)}
                    style={{ accentColor: MOR, cursor: ctx.onGorev ? "pointer" : "default", transform: "translateY(1px)" }} />
                : <span style={{ color: MOR, minWidth: 12, fontWeight: 600, fontSize: /\d/.test(o.isaret) ? 13 : 16 }}>
                    {/\d/.test(o.isaret) ? o.isaret : "•"}</span>}
              <span style={o.gorev && o.gorev.toLowerCase() === "x"
                ? { textDecoration: "line-through", color: T.renk.metinPasif } : undefined}>
                {satirIci(o.metin, ctx, `l${k}`)}
              </span>
            </div>
          ))}
        </div>
      );
      continue;
    }
    // Paragraf: ardışık düz satırlar, satır sonları korunur (Obsidian varsayılanı)
    const par = [];
    while (i < satirlar.length && satirlar[i].trim() && !/^\s*(```|>|#{1,6}\s)/.test(satirlar[i])
           && !LISTE.test(satirlar[i])) par.push(satirlar[i++]);
    bloklar.push(<p key={yeniKey()} style={{ margin: "6px 0", lineHeight: 1.7 }}>
      {par.map((s, k) => <Fragment key={k}>{k > 0 && <br />}{satirIci(s, ctx, `p${k}`)}</Fragment>)}
    </p>);
  }
  return <div style={{ fontSize: 14, color: T.renk.metin, wordWrap: "break-word" }}>{bloklar}</div>;
}

/** Görev kutusunu kaynak metinde değiştirir: "- [ ]" ↔ "- [x]" */
export function gorevDegistir(metin, satirNo) {
  const satirlar = String(metin || "").split("\n");
  const l = satirlar[satirNo];
  if (l == null) return metin;
  satirlar[satirNo] = l.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/,
    (_, on, d) => `${on}[${d === " " ? "x" : " "}]`);
  return satirlar.join("\n");
}
