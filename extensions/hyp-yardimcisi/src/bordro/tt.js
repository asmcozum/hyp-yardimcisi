import { sadelestir } from './bordro-parser.js';

/** SİNA/HYP ekranındaki kriter adı → motor anahtarı. */
const ADLAR = [
  [/HIPERTANSIYON.*TARAMA/, 'htTarama'], [/HIPERTANSIYON/, 'htTakip'], [/D[IY]+ABET.*TARAMA/, 'dmTarama'], [/D[IY]+ABET/, 'dmTakip'],
  [/(KVR|KARDIYO).*TARAMA/, 'kvrTarama'], [/KVR|KARDIYO/, 'kvrTakip'], [/OBEZITE.*TARAMA/, 'obezTarama'], [/OBEZITE/, 'obezTakip'],
  [/SERVIKS/, 'serviks'], [/MAMOGRAFI|MEME/, 'mamografi'], [/KOLOREKTAL/, 'kolorektal'], [/YASLI/, 'yasliTakip'],
  [/KORONER/, 'koroner'], [/INME/, 'inme'], [/BOBREK|KBH/, 'kbh'], [/KOAH/, 'koah'], [/ASTIM/, 'astim'], [/OTIZM/, 'otizm'],
];
export const kriterAdi = (ad) => ADLAR.find(([d]) => d.test(sadelestir(ad)))?.[1] ?? null;

export function kriterKatsayisi(k, tip, kural) {
  const { asgari, azami, altinda, enCok } = tip;
  const gereken = Number(k?.gereken) || 0, yapilan = Number(k?.yapilan) || 0, devir = Number(k?.devir) || 0;
  if (!gereken) return { oran: null, katsayi: kural.hedefYok === 'azami' ? enCok : kural.hedefYok };
  let oran = yapilan / gereken;
  if (oran >= 0.1) oran = (yapilan + devir) / gereken;
  else if (kural.devirKurali === 'yonerge' && devir / gereken >= azami && k.ilkDevirAyi) return { oran, katsayi: 1 };
  if (oran < asgari) return { oran, katsayi: altinda };
  if (oran >= azami) return { oran, katsayi: enCok };
  const katsayi = tip.a != null ? tip.a * oran + tip.b : 1 + ((oran - asgari) / (azami - asgari)) * (enCok - 1);
  return { oran, katsayi };
}

/** Birimin (hekimin) tarama-takip katsayısı. */
export function ttHesapla(kriterler, kural, tt, { nufus, nufusPuani = Infinity, birimTipi = 'normal', yeniBirim = false, hukumlu = 0 } = {}) {
  if (yeniBirim || nufusPuani < tt.puanEsigi) return { tt: 1, ham: 1, tavan: 1, dokum: {}, neden: yeniBirim ? 'yeni birim' : 'nüfus puanı 1000 altı' };
  const sinirNufus = birimTipi === 'normal' ? tt.nufusSiniri.normal : tt.nufusSiniri.dusuk;
  const dokum = {};
  const h = kural.hukumlu, birSiniri = nufus > sinirNufus || hukumlu > (h?.kriterSiniri ?? Infinity);
  let ham = kural.sabitCarpan;
  for (const [ad, tipAdi] of Object.entries(kural.kriterler)) {
    const s = kriterKatsayisi(kriterler[ad], kural.tipler[tipAdi], kural);
    if (birSiniri) s.katsayi = Math.min(1, s.katsayi);
    if (kural.katsayiBasamak) s.katsayi = Number(s.katsayi.toFixed(kural.katsayiBasamak));
    dokum[ad] = s; ham *= s.katsayi;
  }
  const nufusTavani = nufus ? Math.max(1, sinirNufus / nufus) : Infinity;
  const hukumluTavani = h?.dilimler.find((d) => hukumlu >= d.enAz)?.ust ?? Infinity;
  const tavan = Math.min(kural.ust, nufusTavani, hukumluTavani);
  const sonuc = Math.max(kural.alt, Math.min(tavan, ham));
  return { tt: Math.round(sonuc * 1e6) / 1e6, ham, tavan, dokum, neden: ham > tavan ? (tavan === hukumluTavani ? 'hükümlü sayısı sınırı' : tavan < kural.ust ? 'nüfus sınırı' : 'üst sınır') : null };
}

/** Aile sağlığı çalışanının katsayısı (yönerge md.7/3): birim katsayısıyla karşılaştırılır. */
export function ascTT(kriterler, birimTT, tt) {
  const kural = { hedefYok: 1, devirKurali: 'yonerge' };
  const kendi = Object.entries(tt.asc.kriterler).reduce((c, [ad, tip]) => c * kriterKatsayisi(kriterler[ad], tip, kural).katsayi, 1);
  if (kendi < 1 || kendi < tt.asc.birimEsigi * birimTT) return Math.round(kendi * 1e6) / 1e6;
  return Math.max(kendi, birimTT);
}
