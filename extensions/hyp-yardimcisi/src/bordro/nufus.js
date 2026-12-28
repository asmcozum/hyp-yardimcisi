import { GRUPLAR } from './bordro-parser.js';
import { PARAMETRELER } from './parametreler.js';

const YAS_GRUPLARI = GRUPLAR.filter((g) => /^yas(?!65)/.test(g));
const yuvarla = (x) => Math.round(x * 100 + 1e-7) / 100;

/**
 * Nüfus puanı. `gruplar`: { gebe: { gelen, gelmeyen }, … } (bordrodaki ">" ve "<" satırları).
 * Kişiler katsayısı büyükten küçüğe sıralanır ve kişi sınırına kadar sayılır.
 */
export function nufusPuani(gruplar, kural, { birimTipi = 'normal', asc = false, eksikNobetSaati = 0 } = {}) {
  const tablo = asc ? kural.asc : kural;
  const dilim = [];
  for (const [grup, g] of Object.entries(gruplar)) {
    const k = tablo.katsayilar[grup] ?? tablo.digerOrtalama;
    if (g.gelen) dilim.push([k, g.gelen]);
    if (g.gelmeyen) dilim.push([k * kural.gelmeyenCarpani, g.gelmeyen]);
  }
  dilim.sort((a, b) => b[0] - a[0]);
  const ozel = birimTipi === 'dusuk' ? kural.dusukNufus : birimTipi === 'entegre' ? kural.entegre : null;
  const sinir = ozel?.sinir ?? kural.kisiSiniri;
  const carpan = !ozel?.nobetDilimi ? 1 : ozel.carpan * Math.max(0, 1 - ozel.nobetKesintisi * Math.floor(eksikNobetSaati / ozel.nobetDilimi));
  let kisi = 0, puan = 0;
  // Bordro her satırın (grup × gelen/gelmeyen) puanını ayrı ayrı kuruşa yuvarlayıp toplar.
  const ekle = (k, n, c) => { puan += yuvarla(k * n * c); kisi += n; };
  for (let [k, n] of dilim) {
    if (birimTipi === 'dusuk') {
      for (const [ust, carpan] of ozel.dilimler) { const al = Math.min(n, Math.max(0, ust - kisi)); if (al) { ekle(k, al, carpan); n -= al; } }
      continue;
    }
    const al = Math.min(n, Math.max(0, sinir - kisi));
    ekle(k, al, carpan);
    n -= al;
    if (n && !ozel && puan < kural.puanTabani) ekle(k, Math.min(n, Math.ceil((kural.puanTabani - puan) / k)), 1);
  }
  return { puan: yuvarla(puan), sayilanKisi: kisi };
}

/** Toplamı `toplam` olacak şekilde ağırlığa göre tam sayılara böler (en büyük kalan yöntemi). */
function bol(toplam, agirliklar) {
  const s = agirliklar.reduce((a, b) => a + b, 0);
  if (!s) return agirliklar.map((_, i) => (i === 0 ? toplam : 0));
  const ham = agirliklar.map((a) => (a * toplam) / s), tam = ham.map(Math.floor);
  let kalan = toplam - tam.reduce((a, b) => a + b, 0);
  for (const i of ham.map((h, j) => j).sort((a, b) => (ham[b] - tam[b]) - (ham[a] - tam[a]))) { if (kalan-- <= 0) break; tam[i]++; }
  return tam;
}

/**
 * Önceki bordronun tam şemasını yeni ayın SİNA toplamlarına taşır.
 * SİNA yalnız 8 toplam verir ve gelen/gelmeyen ayrımı yoktur; ayrım ile yaş dağılımı önceki bordrodan alınır.
 * `sina`: { gebe, lohusa, gun0_28, gun29_365, ay13_59, hukumlu, yas65, diger } — eksik alan önceki aydaki gibi kalır.
 * `gelmeyen` (elle giriş): tek sayı (birimin toplam gelmeyeni) veya { yas20_24: 14, … }. Grup grup girişte yazılmayan grup 0 sayılır.
 */
export function semaTasi(onceki, sina = {}, gelmeyen, tipik = PARAMETRELER.nufus.at(-1).tipikGelmeyen) {
  if (gelmeyen != null) return elleGelmeyen(onceki, sina, gelmeyen, tipik);
  const sonuc = {};
  const top = (g) => (onceki[g]?.gelen ?? 0) + (onceki[g]?.gelmeyen ?? 0);
  const yaz = (g, toplam) => { const [gelen, gelmeyen] = bol(toplam, [onceki[g]?.gelen ?? 0, onceki[g]?.gelmeyen ?? 0]); sonuc[g] = { gelen, gelmeyen }; };
  for (const g of GRUPLAR) if (!YAS_GRUPLARI.includes(g)) yaz(g, sina[g] ?? top(g));
  const diger = sina.diger ?? YAS_GRUPLARI.reduce((t, g) => t + top(g), 0);
  const parca = bol(diger, YAS_GRUPLARI.flatMap((g) => [onceki[g]?.gelen ?? 0, onceki[g]?.gelmeyen ?? 0]));
  YAS_GRUPLARI.forEach((g, i) => { sonuc[g] = { gelen: parca[2 * i], gelmeyen: parca[2 * i + 1] }; });
  return sonuc;
}

/** Grup nüfusları SİNA toplamlarından, yaş dağılımı önceki bordrodan; gelmeyen sayısı kullanıcıdan. */
function elleGelmeyen(onceki, sina, gelmeyen, tipik) {
  const top = (g) => (onceki[g]?.gelen ?? 0) + (onceki[g]?.gelmeyen ?? 0), kisi = {};
  for (const g of GRUPLAR) if (!YAS_GRUPLARI.includes(g)) kisi[g] = sina[g] ?? top(g);
  const yas = YAS_GRUPLARI.map(top);
  bol(sina.diger ?? yas.reduce((a, b) => a + b, 0), yas).forEach((n, i) => { kisi[YAS_GRUPLARI[i]] = n; });
  let sayi = gelmeyen;
  if (typeof gelmeyen === 'number') {
    // Önceki ayda gelmeyen yoksa veya çok azsa onun dağılımı temsil etmez; tipik dağılım tamamlar.
    const beklenen = GRUPLAR.map((g) => kisi[g] * (tipik?.oranlar[g] ?? 0)), t = beklenen.reduce((a, b) => a + b, 0);
    const parca = bol(gelmeyen, GRUPLAR.map((g, i) => (onceki[g]?.gelmeyen ?? 0) + (t ? (beklenen[i] / t) * tipik.agirlik : 0))).map((n, i) => Math.min(n, kisi[GRUPLAR[i]]));
    const bos = GRUPLAR.map((g, i) => kisi[g] - parca[i]), artan = Math.min(gelmeyen - parca.reduce((a, b) => a + b, 0), bos.reduce((a, b) => a + b, 0));
    if (artan > 0) bol(artan, bos).forEach((n, i) => { parca[i] += n; }); // gruba sığmayan kişi kaybolmasın
    sayi = Object.fromEntries(GRUPLAR.map((g, i) => [g, parca[i]]));
  } else {
    const bilinmeyen = Object.keys(gelmeyen).filter((g) => !GRUPLAR.includes(g));
    if (bilinmeyen.length) throw new RangeError(`Bilinmeyen hasta grubu: ${bilinmeyen.join(', ')}`);
  }
  return Object.fromEntries(GRUPLAR.map((g) => { const x = Math.min(kisi[g], Number(sayi[g]) || 0); return [g, { gelen: kisi[g] - x, gelmeyen: x }]; }));
}
export const nufusToplami = (gruplar) => Object.values(gruplar).reduce((t, g) => t + g.gelen + g.gelmeyen, 0);
