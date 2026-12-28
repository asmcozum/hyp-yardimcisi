// ============================================================
// maas-oran.js — Vergi tarifesi, TÜFE, asgari ücret, aylık katsayı ve döviz kurunu
// herkese açık resmî sayfalardan indirir. İsteklerde çerez ve kullanıcıya
// ait bilgi yoktur. Çözümleme src/bordro/resmi.js içindedir.
// ============================================================
import * as pdfjs from '../lib/pdf.min.mjs';
import { RESMI_KAYNAKLAR as K, tarifeCoz, tufeCoz, asgariUcretCoz, bultenAdresi, katsayiCoz, kurCoz, sigortaKurGunleri } from './bordro/index.js';

const TAZE_MS = 6 * 3600e3; // bu süre içinde aynı sayfa yeniden indirilmez
const indir = (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25000) });
const metin = async (url) => {
  const y = await indir(url);
  if (!y.ok) throw new Error(String(y.status));
  return y.text();
};

/** GİB: tebliğ çıkmadan önce PDF yerine hata mesajı döner. */
async function tarifeIndir(yil) {
  const y = await indir(K.tarife(yil));
  const veri = new Uint8Array(await y.arrayBuffer());
  if (String.fromCharCode(...veri.slice(0, 4)) !== '%PDF') {
    if (/bulunamad/i.test(new TextDecoder().decode(veri.slice(0, 2000)))) return { durum: 'yayimlanmadi' };
    throw new Error(String(y.status));
  }
  const belge = await pdfjs.getDocument({ data: veri }).promise;
  let t = '';
  for (let s = 1; s <= belge.numPages; s++) t += (await (await belge.getPage(s)).getTextContent()).items.map((x) => x.str).join(' ') + ' ';
  return { deger: tarifeCoz(t, yil) };
}

async function katsayiIndir() {
  const bulten = bultenAdresi(await metin(K.csgb));
  return { deger: bulten && katsayiCoz(await metin(bulten)) };
}

export async function kayitliOranlar() {
  const { resmiOran, oranElle } = await chrome.storage.local.get(['resmiOran', 'oranElle']);
  return { veri: { tarifeler: {}, durumlar: {}, ...resmiOran }, elle: { vergi: {}, zam: {}, ...oranElle } };
}

/**
 * Gerekenleri indirir ve saklar. `durumlar[ad]`: { durum: 'tamam' | 'yayimlanmadi' | 'okunamadi' | 'ulasilamadi', zaman }.
 * İndirilemeyen veri, daha önce indirilmiş olanı silmez.
 */
export async function oranlariIndir({ vergiYili, tarife, tufe, katsayi, zorla }) {
  const { veri } = await kayitliOranlar();
  const isler = {
    ...(tarife && { ['tarife' + vergiYili]: async () => { const y = await tarifeIndir(vergiYili); if (y.deger) veri.tarifeler[vergiYili] = y.deger; return y; } }),
    ...(tarife && { asgari: async () => { const deger = asgariUcretCoz(await metin(K.asgariUcret)); if (deger) veri.asgari = deger; return { deger }; } }),
    ...(tufe && { tufe: async () => { const deger = tufeCoz(await metin(K.tufe)); if (deger) veri.tufe = deger; return { deger }; } }),
    ...(katsayi && { katsayi: async () => { const y = await katsayiIndir(); if (y.deger) veri.katsayi = y.deger; return y; } }),
  };
  await Promise.all(Object.entries(isler).map(async ([ad, is]) => {
    const son = veri.durumlar[ad];
    if (!zorla && son && son.durum !== 'ulasilamadi' && Date.now() - son.zaman < TAZE_MS) return;
    let durum;
    try { const y = await is(); durum = y.durum ?? (y.deger ? 'tamam' : 'okunamadi'); } catch { durum = 'ulasilamadi'; }
    veri.durumlar[ad] = { durum, zaman: Date.now() };
  }));
  await chrome.storage.local.set({ resmiOran: veri });
}

/** TCMB döviz alış: { tarih, USD, EUR }. O gün ilan yoksa (tatil, ileri tarih) önceki ilan alınır. */
async function kurGetir(gun) {
  const t = new Date(Math.min(new Date(gun + 'T00:00:00Z'), Date.now()));
  for (let i = 0; i < 12; i++, t.setUTCDate(t.getUTCDate() - 1)) {
    if (t.getUTCDay() % 6 === 0) continue;
    const tarih = t.toISOString().slice(0, 10), y = await indir(K.kur(tarih));
    if (y.status === 404) continue;
    const kur = y.ok && kurCoz(await y.text());
    if (!kur) throw new Error('kur okunamadı');
    return { tarih, ...kur };
  }
  throw new Error('kur bulunamadı');
}

/** Sigorta kurunun alınabileceği iki gün için: { odeme, aySonu } */
export async function sigortaKurlari(donem) {
  return Object.fromEntries(await Promise.all(Object.entries(sigortaKurGunleri(donem)).map(async ([kural, gun]) => [kural, { gun, ...await kurGetir(gun) }])));
}

/** Elle girilen değeri saklar; `deger` null ise siler. tur: 'vergi' | 'zam' */
export async function elleYaz(tur, anahtar, deger) {
  const { elle } = await kayitliOranlar();
  if (deger) elle[tur][anahtar] = deger; else delete elle[tur][anahtar];
  await chrome.storage.local.set({ oranElle: elle });
}
