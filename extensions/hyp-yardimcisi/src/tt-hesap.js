// ============================================================
// tt-hesap.js — Birimin TT'si ve alabileceği en yüksek TT
// Kurallar maaş motorundadır (bordro/parametreler.js → tt); burada yalnız çağrılır.
// En yüksek TT: bütün hedefler tamamlansaydı çıkacak katsayı. 1,50'yi ve 4000 / nüfus'u
// (entegre ve zorunlu düşük nüfuslu birimde 2400 / nüfus) aşamaz.
// ============================================================
import './ortak.js';
import { ttHesapla } from './bordro/tt.js';
import { kayitSec } from './bordro/motor.js';
import { PARAMETRELER } from './bordro/parametreler.js';

/**
 * kriterler: { htTarama: { gereken, yapilan, devir }, … }, donem: "YYYY-AA"
 * birim: { nufus, hukumlu, birimTipi, sabit }; sabit: yeni birim ya da puanı 1000'in altında (TT 1)
 */
export function ttDurumu(kriterler, donem, { nufus, hukumlu = 0, birimTipi = 'normal', sabit = false } = {}) {
  if (sabit) return { tt: 1, tavan: 1 };
  const kural = PARAMETRELER.tt.kurallar[kayitSec(PARAMETRELER.tt.secim, donem).kural];
  const hesapla = (k) => ttHesapla(k, kural, PARAMETRELER.tt, { nufus, hukumlu, birimTipi }).tt;
  const tam = Object.fromEntries(Object.entries(kriterler).map(([k, x]) => [k, { gereken: x.gereken, yapilan: x.gereken }]));
  return { tt: hesapla(kriterler), tavan: hesapla(tam) };
}

// Saklanan birim kaydı: { birimTipi, sabit, aylar: { "YYYY-AA": { nufus, hukumlu } } }
const nufusAylari = (kayit) => kayit?.aylar ?? {};

/** Birimin o aydaki bilgisi. O ayın nüfusu yoksa en son ayınki kullanılır; `nufusDonem` hangi aydan geldiğini söyler. */
export function birimBilgisi(birimNufus, birimNo, donem) {
  const kayit = birimNufus?.[asmOrtak.noSade(birimNo)], aylar = nufusAylari(kayit);
  const nufusDonem = aylar[donem] ? donem : Object.keys(aylar).sort().at(-1) ?? null;
  return { birimTipi: kayit?.birimTipi, sabit: kayit?.sabit, ...aylar[nufusDonem], nufusDonem };
}

/** Nüfus `nufusDonem` ayına yazılır. Birim tipi ve sabit TT, eski aydan gelirse yenisinin yerine geçmez. */
export async function nufusKaydet(birimNo, donem, { nufus, hukumlu, ...ozellik }, nufusDonem = donem) {
  const no = asmOrtak.noSade(birimNo);
  if (!no || !(nufus > 0)) return;
  const { birimNufus = {} } = await chrome.storage.local.get('birimNufus');
  const eski = birimNufus[no], aylar = nufusAylari(eski);
  const { birimTipi, sabit } = Object.keys(aylar).some((a) => a > donem) ? eski : { ...eski, ...ozellik };
  const yeni = { birimTipi, sabit, aylar: { ...aylar, [nufusDonem]: { nufus, hukumlu: hukumlu ?? aylar[nufusDonem]?.hukumlu ?? 0 } } };
  if (JSON.stringify(eski) === JSON.stringify(yeni)) return;
  await chrome.storage.local.set({ birimNufus: { ...birimNufus, [no]: yeni } });
}
