/**
 * Bordro PDF ayrıştırıcı — Chrome/Firefox eklentisi, web sayfası ve Node'da çalışır.
 *
 * Alanlar sabit koordinatla değil ETİKETLE bulunur; satırların/sütunların yeri değişse de okunur.
 * Tanınmayan kalemler atılmaz, `gelirler` / `kesintiler` listesinde etiketiyle kalır.
 * Dosya hiçbir yere gönderilmez. Ad ve T.C. kimlik no varsayılan olarak ÇIKTIYA YAZILMAZ.
 *
 *   import * as pdfjs from './lib/pdf.min.mjs';
 *   const bordro = await bordroPdfOku(pdfjs, arrayBuffer);
 */

export const GRUPLAR = [
  'gun0_28', 'gun29_365', 'ay13_59', 'gebe', 'lohusa', 'hukumlu', 'yas65', 'yas5_9', 'yas10_14',
  'yas15_19', 'yas20_24', 'yas25_29', 'yas30_34', 'yas35_39', 'yas40_44', 'yas45_49', 'yas50_54',
  'yas55_59', 'yas60_64',
];

/** Sütun başlığı → grup. Bakanlık başlığı değiştirirse buraya desen eklemek yeter. */
export const GRUP_BASLIKLARI = [
  [/^0-28/, 'gun0_28'], [/^29-365/, 'gun29_365'], [/^(13-59|1-4YAS)/, 'ay13_59'], [/GEBE/, 'gebe'],
  [/LOHUSA/, 'lohusa'], [/TTLU|KMLU|TUTUKLU|HUKUML/, 'hukumlu'], [/^65/, 'yas65'],
  [/^5-9/, 'yas5_9'], [/^10-14/, 'yas10_14'], [/^15-19/, 'yas15_19'], [/^20-24/, 'yas20_24'],
  [/^25-29/, 'yas25_29'], [/^30-34/, 'yas30_34'], [/^35-39/, 'yas35_39'], [/^40-44/, 'yas40_44'],
  [/^45-49/, 'yas45_49'], [/^50-54/, 'yas50_54'], [/^55-59/, 'yas55_59'], [/^60-64/, 'yas60_64'],
];

/** Etiket → tutar alanları (aynı satırda, etiketin sağındaki tutar). `bolge`: gelir / kesinti sütunu. */
export const TUTAR_ALANLARI = [
  ['ozelSigorta', /OZEL SIG/], ['gvi', /G\.? ?V\.? ?I\.?( |:|$)/], ['kumVergiMatrahi', /KUM\.? ?VRG/],
  ['ayVergiMatrahi', /AY\.? ?VRG/], ['sgkMatrahi', /SGK MATRAH/],
  ['tesvikOdemesi', /TESVIK ODEMESI/], ['destekOdemesi', /DESTEK ODEMESI/], ['ihtarKesintisi', /IHTAR/],
  ['kht', /KHT OD/], ['muayene', /MUAYENE OD/], ['basvuru', /BASVURU OD/], ['memnuniyet', /MEM[MN]UNIYET/],
  ['ab', /(^| )AB OD/], ['ae', /(^| )AE OD/], ['ppi', /PPI OD/],
  ['brut', /(^| )BRUT UCRET/, 'ust'], ['perfKesinti', /PERFORMANS KESINTI|PERF\.? KSNT/, 'ust'],
  ['perfIade', /PERF\.? KES\.? IADE/, 'ust'], ['kesintiSonrasiBrut', /KSN\.? SONRASI BRUT/],
  ['asiKesintisi', /ASI KESINTI/], ['gebeKesintisi', /GEBE KESINTI/],
  ['bebekCocukKesintisi', /(COCUK|BEBEK).*KESINTI/], ['lohusaKesintisi', /LOHUSA KESINTI/],
  ['ttKatsayisi', /TARAMA ?- ?TAKIP KATSAYI/], ['gunlukCalismaBrut', /GUNLUK CLS.*BRUT/],
  ['oncekiAyPerfKesinti', /ONC\.? AYDAN PERF/], ['izinRaporKesintisi', /IZIN\/RAPOR KSN.*(KISI|BASI)/],
  ['geciciVekalet', /GCC VER/], ['tekBirimIzinFarki', /TEK BIRIM IZIN/], ['sahuIzinFarki', /SAHU IZIN/],
  ['onayliEgitimFarki', /ONY\.? EGT/],
  ['hesabaEsasBrut', /HESABA ESAS BRUT/, 'gelir'], ['terfi', /TERFI/, 'gelir'],
  ['giderAlacagi', /GIDER ALACA/, 'gelir'], ['sendikaOdenegi', /SENDIKA ODENE/, 'gelir'],
  ['maasAlacagi', /MAAS ALACA/, 'gelir'], ['ilaveOdeme', /ILAVE ODEME/, 'gelir'],
  ['ekTabanAylik', /EK TABAN/, 'gelir'], ['sosyoekonomik', /SOS\.? ?EKN/, 'gelir'], ['geziciOdenegi', /ODENECEK GZC/, 'gelir'],
  ['gelirVergisi', /GELIR VERGISI/, 'kesinti'], ['damgaVergisi', /DAMGA VERGISI/, 'kesinti'],
  ['sendikaKesintisi', /SENDIKA/, 'kesinti'], ['bes', /BES( |$)/, 'kesinti'], ['icra', /ICRA/, 'kesinti'],
  ['nafaka', /NAFAKA/, 'kesinti'], ['lojman', /LOJMAN/, 'kesinti'], ['ceza', /CEZA/, 'kesinti'],
  ['maasBorcu', /MAAS BORCU/, 'kesinti'], ['kisiVergiBorcu', /VERG\.? BORCU/, 'kesinti'],
  ['digerKesintiler', /DIGER KESINTI/, 'kesinti'], ['geziciKesintisi', /GZ\.? ?SG\.? ?HZM/, 'kesinti'], ['isGoremezlikKesintisi', /ISG\.? ?OD/, 'kesinti'],
  ['toplamGelir', /TOPLAM GELIR/], ['kesintiToplami', /KESINTI TOPLAM/], ['net', /ODEME TOPLAM/],
];

export class BordroHatasi extends Error {
  constructor(kod, mesaj) { super(mesaj); this.name = 'BordroHatasi'; this.kod = kod; }
}

const HARF = { İ: 'I', I: 'I', ı: 'I', i: 'I', Ş: 'S', ş: 'S', Ğ: 'G', ğ: 'G', Ü: 'U', ü: 'U', Ö: 'O', ö: 'O', Ç: 'C', ç: 'C', Â: 'A', â: 'A' };
export const sadelestir = (s) => String(s ?? '').normalize('NFC')
  .replace(/[İIıiŞşĞğÜüÖöÇçÂâ]/g, (c) => HARF[c]).toUpperCase().replace(/\s+/g, ' ').trim();

const TUTAR = /^-?(\d{1,3}(\.\d{3})+|\d+),\d+$/;
const TAM = /^(\d{1,3}(\.\d{3})+|\d+)$/;
export const sayiCoz = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const yuvarla = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const medyan = (d) => d.length ? [...d].sort((a, b) => a - b)[d.length >> 1] : 0;

/** pdf.js getTextContent() öğelerini {metin, x, y (yukarıdan), w, h, donuk} biçimine çevirir; boşluklu öğeleri kelimelere böler. */
export function ogeleriHazirla(items, yukseklik) {
  const sonuc = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const [a, b, c, d, x, y] = it.transform;
    const donuk = Math.abs(b) > Math.abs(a);
    const h = Math.hypot(c, d) || Math.hypot(a, b) || 8;
    if (donuk) { sonuc.push({ metin: it.str.trim(), x, y: yukseklik - y, w: h, h, donuk }); continue; }
    const birim = it.width / it.str.length;
    for (const m of it.str.matchAll(/\S+/g)) {
      sonuc.push({ metin: m[0], x: x + m.index * birim, y: yukseklik - y, w: m[0].length * birim, h, donuk });
    }
  }
  return sonuc;
}

function satirlaraBol(ogeler, olcek) {
  const satirlar = [];
  for (const o of [...ogeler].sort((a, b) => a.y - b.y)) {
    const son = satirlar[satirlar.length - 1];
    if (son && o.y - son.y <= 3.2 * olcek) son.ogeler.push(o);
    else satirlar.push({ y: o.y, ogeler: [o] });
  }
  for (const s of satirlar) {
    s.ogeler.sort((a, b) => a.x - b.x);
    s.metin = sadelestir(s.ogeler.map((o) => o.metin).join(' '));
  }
  return satirlar;
}

/** Yan yana duran kelimeleri etiket öbeklerine toplar; geniş boşluk (sütun arası) öbeği böler. */
function obekler(ogeler, olcek) {
  const kelimeler = ogeler.filter((o) => !TUTAR.test(o.metin.replace(/^:/, '')) && !TAM.test(o.metin) && o.metin !== '%');
  const satir = [];
  for (const o of [...kelimeler].sort((a, b) => a.y - b.y)) {
    const son = satir[satir.length - 1];
    if (son && o.y - son[0].y <= 1.7 * olcek) son.push(o); else satir.push([o]);
  }
  const sonuc = [];
  for (const s of satir) {
    s.sort((a, b) => a.x - b.x);
    let ob = null;
    for (const o of s) {
      if (ob && o.x - ob.sag <= 2 * o.h) { ob.metin += ' ' + o.metin; ob.sag = o.x + o.w; }
      else { ob = { metin: o.metin, x: o.x, sag: o.x + o.w, y: o.y }; sonuc.push(ob); }
    }
  }
  for (const ob of sonuc) { ob.metin = ob.metin.replace(/\s*:\s*$/, '').trim(); ob.sade = sadelestir(ob.metin); }
  return sonuc.filter((ob) => ob.sade && ob.sade !== ':');
}

/** Her tutarı solundaki en yakın etikete bağlar. Tutarı boş bırakılmış etiketler sonuca girmez. */
function ciftlereAyir(ogeler, olcek) {
  const etiketler = obekler(ogeler, olcek);
  const ciftler = new Map();
  for (const o of ogeler) {
    const m = o.metin.replace(/^:/, '');
    if (!TUTAR.test(m)) continue;
    let en = null, puan = Infinity;
    for (const e of etiketler) {
      const dy = Math.abs(e.y - o.y), dx = o.x - e.sag;
      if (dy > 3.4 * olcek || dx < -2 * olcek) continue;
      if (dx + 6 * dy < puan) { puan = dx + 6 * dy; en = e; }
    }
    if (!en) continue;
    if (!ciftler.has(en)) ciftler.set(en, { etiket: en.metin, sade: en.sade, x: en.x, y: en.y, ham: [] });
    ciftler.get(en).ham.push({ x: o.x, v: sayiCoz(m) });
  }
  return [...ciftler.values()].map((c) => ({ ...c, degerler: c.ham.sort((a, b) => a.x - b.x).map((h) => h.v) }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Etiketin sağındaki ilk uygun değer (tam sayı veya ondalık). */
function sagindaki(ogeler, desen, olcek) {
  const e = obekler(ogeler, olcek).find((k) => desen.test(k.sade));
  if (!e) return null;
  const aday = ogeler.filter((o) => (TAM.test(o.metin) || TUTAR.test(o.metin)) && o.x >= e.sag - 2 * olcek && Math.abs(o.y - e.y) <= 3.4 * olcek)
    .sort((p, q) => p.x - q.x)[0];
  return aday ? sayiCoz(aday.metin) : null;
}

/** Sütun başlığının altındaki sayıyı bulur (Tavan Ücret, 1000 Puana Kadar, …). */
function altindaki(satirlar, desen, olcek, kabul = TUTAR) {
  for (let i = 0; i < satirlar.length; i++) {
    const s = satirlar[i];
    let metin = ''; const harita = [];
    for (const o of s.ogeler) { const t = sadelestir(o.metin) + ' '; for (let k = 0; k < t.length; k++) harita.push(o); metin += t; }
    const m = metin.match(desen);
    if (!m) continue;
    const ilk = harita[m.index], son = harita[m.index + m[0].trimEnd().length - 1];
    const orta = (ilk.x + son.x + son.w) / 2;
    for (let j = i + 1; j < satirlar.length && satirlar[j].y - s.y < 26 * olcek; j++) {
      const aday = satirlar[j].ogeler.filter((o) => kabul.test(o.metin))
        .map((o) => ({ o, uzak: Math.abs(o.x + o.w / 2 - orta) })).sort((p, q) => p.uzak - q.uzak)[0];
      if (aday && aday.uzak < 42 * olcek) return kabul === TUTAR ? sayiCoz(aday.o.metin) : aday.o.metin;
    }
  }
  return null;
}

/** "Ödemeye Esas Nüfuslar" tablosu: ">" son 12 ayda hizmet alan, "<" almayan (yarım katsayı). */
function hastaGruplari(ogeler, olcek, uyarilar) {
  const yatay = ogeler.filter((o) => !o.donuk);
  const buyuk = yatay.filter((o) => o.metin === '>').sort((a, b) => a.y - b.y);
  const kucuk = yatay.filter((o) => o.metin === '<').sort((a, b) => a.y - b.y);
  if (!buyuk.length) return null;

  const ustSinir = buyuk[0].y;
  const sembolSag = buyuk[0].x + buyuk[0].w;
  const basliklar = ogeler.filter((o) => o.donuk && o.y < ustSinir + 2 * olcek && o.y > ustSinir - 45 * olcek && o.x > sembolSag)
    .sort((a, b) => a.x - b.x);
  const sutunlar = [];
  for (const o of basliklar) {
    const son = sutunlar[sutunlar.length - 1];
    if (son && o.x - son.sonX <= 1.75 * o.h) { son.metin += sadelestir(o.metin); son.sonX = o.x; }
    else sutunlar.push({ metin: sadelestir(o.metin), ilkX: o.x, sonX: o.x });
  }
  for (const s of sutunlar) {
    s.x = (s.ilkX + s.sonX) / 2;
    s.metin = s.metin.replace(/ /g, '');
    s.grup = GRUP_BASLIKLARI.find(([d]) => d.test(s.metin))?.[1] ?? null;
  }
  const taninan = new Set(sutunlar.map((s) => s.grup).filter(Boolean)).size;

  const oku = (sembol) => {
    if (!sembol) return null;
    const sayilar = yatay.filter((o) => TAM.test(o.metin) && o.x > sembol.x && Math.abs(o.y - sembol.y) <= 4 * olcek)
      .sort((a, b) => a.x - b.x);
    const satir = {};
    if (taninan >= 15 && sutunlar.length === sayilar.length) {
      sayilar.forEach((o, i) => { satir[sutunlar[i].grup ?? `diger_${sutunlar[i].metin}`] = sayiCoz(o.metin); });
    } else if (taninan >= 15) {
      for (const o of sayilar) {
        const orta = o.x + o.w / 2;
        const s = sutunlar.reduce((en, k) => Math.abs(k.x - orta) < Math.abs(en.x - orta) ? k : en);
        satir[s.grup ?? `diger_${s.metin}`] = sayiCoz(o.metin);
      }
    } else if (sayilar.length === GRUPLAR.length) {
      sayilar.forEach((o, i) => { satir[GRUPLAR[i]] = sayiCoz(o.metin); });
    } else return null;
    return satir;
  };

  const tablo = (i) => {
    const gelen = oku(buyuk[i]);
    const gelmeyen = oku(kucuk[i]);
    if (!gelen) return null;
    const sonuc = {};
    for (const k of new Set([...GRUPLAR, ...Object.keys(gelen), ...Object.keys(gelmeyen ?? {})])) {
      sonuc[k] = { gelen: gelen[k] ?? 0, gelmeyen: gelmeyen?.[k] ?? 0 };
    }
    return sonuc;
  };
  const grup1 = tablo(0);
  if (!grup1) { uyarilar.push({ kod: 'HASTA_GRUBU', mesaj: 'Hasta grubu tablosu bulundu ama sütunları eşlenemedi.' }); return null; }
  if (!kucuk.length) uyarilar.push({ kod: 'GELMEYEN_YOK', mesaj: '"<" (gelmeyen) satırı bulunamadı; gelmeyenler 0 sayıldı.' });
  for (const s of sutunlar) if (!s.grup) uyarilar.push({ kod: 'YENI_GRUP', mesaj: `Tanınmayan hasta grubu sütunu: ${s.metin}` });
  return { grup1, grup2: tablo(1) };
}

function performansTablosu(ogeler, satirlar) {
  const satir = (d) => satirlar.find((s) => d.test(s.metin));
  const g = satir(/^GRKN /), y = satir(/^YPLN /);
  if (!g || !y) return null;
  const yuzde = y.ogeler.filter((o) => /^\d{1,3},\d{2}$/.test(o.metin)).map((o) => sayiCoz(o.metin));
  // Sütun düzeni: aşılar | aşı % | gebe | gebe % | lohusa | lohusa % | bebek, çocuk, toplam | %
  return { basariYuzdeleri: { asi: yuzde[0] ?? null, gebe: yuzde[1] ?? null, lohusa: yuzde[2] ?? null, bebekCocuk: yuzde[3] ?? null } };
}

/** Tek sayfayı ayrıştırır. `ogeler` = ogeleriHazirla() çıktısı. */
export function sayfaCoz(ogeler, secenek = {}) {
  const uyarilar = [];
  const yatay = ogeler.filter((o) => !o.donuk);
  const olcek = (medyan(yatay.map((o) => o.h)) || 8) / 8;
  // Dikey "GELİRLER" / "KESİNTİLER" yazısının tek harfleri satırları bozmasın.
  const govde = yatay.filter((o) => !/^[A-ZÇĞİÖŞÜ]$/.test(o.metin));
  const satirlar = satirlaraBol(govde, olcek);
  const tum = satirlar.map((s) => s.metin).join('\n');
  const ciftler = ciftlereAyir(govde, olcek);
  const b = {};

  const donem = tum.match(/YIL ?:? ?(20\d\d)[ ,;/]*AY ?:? ?(\d{1,2})/);
  b.donem = donem ? `${donem[1]}-${donem[2].padStart(2, '0')}` : null;
  b.tur = /GIDER ODENE/.test(tum) ? 'gider' : /BORDRO/.test(tum) ? 'maas' : 'bilinmiyor';

  const gv = ciftler.find((c) => /^GELIR VERGISI/.test(c.sade));
  const heb = ciftler.find((c) => /HESABA ESAS BRUT/.test(c.sade));
  const tg = ciftler.find((c) => /TOPLAM GELIR/.test(c.sade));
  const kt = ciftler.find((c) => /KESINTI TOPLAM/.test(c.sade));
  const bolgeAl = (c) => {
    if (!gv || !heb || !tg) return 'ust';
    if (c.x >= gv.x - 6 * olcek) return c.y >= gv.y - 1 && c.y < (kt?.y ?? tg.y) - 1 ? 'kesinti' : 'ust';
    return c.y >= heb.y - 1 && c.y < tg.y - 1 ? 'gelir' : 'ust';
  };
  for (const c of ciftler) c.bolge = bolgeAl(c);

  for (const [ad, desen, bolge] of TUTAR_ALANLARI) {
    const c = ciftler.find((k) => (!bolge || k.bolge === bolge) && desen.test(k.sade));
    b[ad] = c ? c.degerler[c.degerler.length - 1] : null;
  }
  const kalem = (c) => ({ etiket: c.etiket.replace(/\s*:$/, ''), tutar: c.degerler[c.degerler.length - 1] });
  b.gelirler = ciftler.filter((c) => c.bolge === 'gelir').map(kalem);
  b.kesintiler = ciftler.filter((c) => c.bolge === 'kesinti').map(kalem);

  // SGK: kurum payı gelirde gösterilip kesintide geri düşülür; kalan kesinti kişinin payıdır.
  const primMi = (k) => /^%/.test(k.etiket) && /EM\.|SAN|SSP|SSK|ISSIZ/.test(sadelestir(k.etiket));
  const prim = (k) => ({ etiket: k.etiket, oran: sayiCoz(k.etiket.match(/%\s*([\d.,]+)/)?.[1] ?? '0') / 100, tutar: k.tutar });
  const kurum = b.gelirler.filter(primMi).map(prim);
  const kisi = b.kesintiler.filter(primMi).map(prim);
  for (const p of kurum) {
    const i = kisi.findIndex((q) => Math.abs(q.tutar - p.tutar) < 0.005 && Math.abs(q.oran - p.oran) < 1e-9);
    if (i >= 0) kisi.splice(i, 1);
  }
  const dolu = (d) => d.filter((p) => p.tutar);
  b.sgk = {
    matrah: b.sgkMatrahi,
    kurumPrimleri: dolu(kurum), kisiPrimleri: dolu(kisi),
    kurum: yuvarla(kurum.reduce((t, p) => t + p.tutar, 0)), kisi: yuvarla(kisi.reduce((t, p) => t + p.tutar, 0)),
    rejim: kisi.some((p) => p.tutar && Math.abs(p.oran - 0.16) < 1e-9) ? '5434'
      : kisi.some((p) => p.tutar && Math.abs(p.oran - 0.09) < 1e-9) ? '5510'
      : kisi.some((p) => p.tutar && Math.abs(p.oran - 0.14) < 1e-9) ? 'SSK' : null,
  };
  delete b.sgkMatrahi;

  const m = (d) => tum.match(d);
  const gun = m(/CLS\/SSK GUN ?:+ ?(\d+)\/(\d+)/), izin = m(/IZN\/RPR GUN ?:+ ?(\d+)\/(\d+)/), sahu = m(/SAHU\/ONY\.?EGT\.?GUN ?:+ ?(\d+)\/(\d+)/);
  b.gunler = {
    calisma: gun ? +gun[1] : null, sgk: gun ? +gun[2] : null, izin: izin ? +izin[1] : null, rapor: izin ? +izin[2] : null,
    sahu: sahu ? +sahu[1] : null, onayliEgitim: sahu ? +sahu[2] : null,
  };
  const kadro = m(/DR\/KD\/EKGS-KYIL\S* ?:? ?(\d+)\/(\d+)\/(\d+)-(\d+)(?:-(\d+))?/);
  b.kadro = kadro ? { derece: +kadro[1], kademe: +kadro[2], ekGosterge: +kadro[3], kidemYili: +kadro[4], ohtPuani: kadro[5] ? +kadro[5] : null } : null;
  const acilis = m(/HIZMETE BASLAMA[\s\S]{0,80}?(\d\d)\.(\d\d)\.(20\d\d)/);
  b.birimAcilis = acilis ? `${acilis[3]}-${acilis[2]}-${acilis[1]}` : null;
  b.sozlesme = m(/SZL\.? DRM\.? ?:+ ?([A-Z]+-[A-Z]+)/)?.[1] ?? null;

  b.muayeneSayisi = sagindaki(govde, /TPLM\.? ?MUAYENE/, olcek);
  b.muayeneGunu = sagindaki(govde, /CLS\.? ?GUN SAYI/, olcek);
  b.muayeneOrtalama = sagindaki(govde, /T\.? ?ORT\.? ?MUAYENE/, olcek);

  b.tavanUcret = altindaki(satirlar, /TAVAN UCRET/, olcek);
  b.parite = altindaki(satirlar, /SATIN ALMA.*?PARITE\S*/, olcek);
  b.ilkPuanOdemesi = altindaki(satirlar, /\d?000 PUANA KADAR/, olcek);
  b.ustPuanOdemesi = altindaki(satirlar, /\d?000 PUAN UZERI/, olcek);
  b.birimTipi = altindaki(satirlar, /(^| )TIPI( |$)/, olcek, /^[A-ZÇĞİÖŞÜ]{4,}$/);
  const grupHarfi = b.tur === 'gider' ? yatay.filter((o) => /^[A-E]$/.test(o.metin)) : [];
  const tavanSatiri = satirlar.find((s) => /TAVAN UCRET/.test(s.metin));
  b.asmGrubu = tavanSatiri ? grupHarfi.find((o) => o.y > tavanSatiri.y && o.y < tavanSatiri.y + 20 * olcek)?.metin ?? null : null;

  // "Nüfuslar 3.000 0 3.000 | 2.000,00 0,00" ve "Maaşa Esas Puanlar 2500,00 0,00 2500,00"
  const ns = satirlar.find((s) => /^NUFUSLAR /.test(s.metin));
  const ms = satirlar.find((s) => /MAASA ESAS PUANLAR/.test(s.metin));
  const nt = ns?.ogeler.filter((o) => TAM.test(o.metin)).map((o) => sayiCoz(o.metin)) ?? [];
  const np = ns?.ogeler.filter((o) => TUTAR.test(o.metin)).map((o) => sayiCoz(o.metin)) ?? [];
  const mp = ms?.ogeler.filter((o) => TUTAR.test(o.metin)).map((o) => sayiCoz(o.metin)) ?? [];
  b.nufus = { toplam: nt[2] ?? nt[0] ?? null, grup1: nt[0] ?? null, grup2: nt[1] ?? null, puan: np[0] ?? mp[3] ?? null, puan2: np[1] ?? null };
  b.maasaEsasPuan = mp[2] ?? mp[0] ?? null;

  const hg = b.tur === 'gider' ? null : hastaGruplari(ogeler, olcek, uyarilar);
  b.hastaGruplari = hg?.grup1 ?? null;
  b.hastaGruplari2 = hg?.grup2 && Object.values(hg.grup2).some((g) => g.gelen || g.gelmeyen) ? hg.grup2 : null;
  b.performans = performansTablosu(ogeler, satirlar);

  if (secenek.kisisel) {
    b.kisisel = {
      adSoyad: null, kimlikNo: m(/MERNIS NO ?:+ ?(\d{11})/)?.[1] ?? null,
      birim: satirlar[0]?.ogeler.map((o) => o.metin).join(' ') ?? null,
    };
    const ad = satirlar.find((s) => /^ADI SOYADI/.test(s.metin));
    if (ad) b.kisisel.adSoyad = ad.ogeler.map((o) => o.metin).join(' ').replace(/^.*?:\s*/, '').replace(/\s*G\.V\.İ.*$/, '');
  }
  b.uyarilar = uyarilar;
  return b;
}

/** Bordronun kendi toplamlarıyla iç tutarlılık denetimi. Yanlış okuma burada yakalanır. */
export function bordroDenetle(b) {
  const sonuc = [];
  const ekle = (ad, beklenen, okunan, tolerans = 0.02) => {
    if (beklenen == null || okunan == null) { sonuc.push({ ad, durum: 'okunamadi', beklenen, okunan }); return; }
    const fark = yuvarla(okunan - beklenen);
    sonuc.push({ ad, durum: Math.abs(fark) <= tolerans ? 'tamam' : 'uyusmuyor', beklenen, okunan, fark });
  };
  const topla = (d) => yuvarla(d.reduce((t, k) => t + k.tutar, 0));
  ekle('gelirler toplamı = TOPLAM GELİR', b.toplamGelir, topla(b.gelirler));
  ekle('kesintiler toplamı = KESİNTİ TOPLAMI', b.kesintiToplami, topla(b.kesintiler));
  ekle('gelir − kesinti = ÖDEME TOPLAMI', b.net, b.toplamGelir == null ? null : yuvarla(b.toplamGelir - b.kesintiToplami));
  if (b.hastaGruplari) {
    const n = Object.values(b.hastaGruplari).reduce((t, g) => t + g.gelen + g.gelmeyen, 0);
    ekle('hasta grupları toplamı = nüfus', b.nufus.grup1, n, 0);
  } else sonuc.push({ ad: 'hasta grupları toplamı = nüfus', durum: 'okunamadi' });
  const tesvik = ['kht', 'muayene', 'basvuru', 'memnuniyet', 'ab', 'ae', 'ppi'].filter((k) => b[k] != null);
  // Aralık 2024 ve öncesindeki düzende teşvik dökümü basılmıyordu.
  if (tesvik.length) ekle('teşvik kalemleri toplamı = TEŞVİK ÖDEMESİ', b.tesvikOdemesi, yuvarla(tesvik.reduce((t, k) => t + b[k], 0)));
  ekle('nüfus puanı × TT = maaşa esas puan', b.maasaEsasPuan,
    b.nufus.puan == null || b.ttKatsayisi == null ? null : yuvarla(b.nufus.puan * b.ttKatsayisi), 0.02);
  return sonuc;
}

/** Hazır sayfalardan (birden çok PDF de olabilir) bordroyu seçip birleştirir. */
export function bordroCoz(sayfalar, secenek = {}) {
  if (!sayfalar.some((s) => s.length)) throw new BordroHatasi('METIN_YOK', 'PDF içinde metin yok (taranmış görüntü olabilir).');
  const cozulen = sayfalar.filter((s) => s.length).map((s) => sayfaCoz(s, secenek));
  const maas = cozulen.filter((b) => b.tur !== 'gider' && b.hesabaEsasBrut != null)
    .sort((p, q) => (q.hesabaEsasBrut > 0) - (p.hesabaEsasBrut > 0) || q.hesabaEsasBrut - p.hesabaEsasBrut)[0];
  const gider = cozulen.find((b) => b.tur === 'gider');
  if (!maas) throw new BordroHatasi('MAAS_SAYFASI_YOK', gider ? 'Bu PDF yalnız gider ödeneği sayfasını içeriyor; maaş bordrosunu seçin.' : 'Aile hekimliği maaş bordrosu tanınamadı.');
  maas.gider = gider && gider.donem === maas.donem
    ? { net: gider.net, damgaVergisi: gider.damgaVergisi, asmGrubu: gider.asmGrubu, calismaGunu: gider.gunler.calisma } : null;
  delete maas.asmGrubu;
  maas.denetim = bordroDenetle(maas);
  for (const d of maas.denetim) if (d.durum !== 'tamam') maas.uyarilar.push({ kod: 'DENETIM', mesaj: `${d.ad}: ${d.durum}${d.fark != null ? ` (fark ${d.fark})` : ''}` });
  maas.guvenilir = maas.denetim.every((d) => d.durum === 'tamam');
  return maas;
}

/** PDF'i pdf.js ile açıp okur. `pdfjs` dışarıdan verilir; böylece eklentide kendi paketli kopyanız kullanılır. */
export async function bordroPdfOku(pdfjs, veri, secenek = {}) {
  const gorev = pdfjs.getDocument({ data: new Uint8Array(veri), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  let pdf;
  try { pdf = await gorev.promise; } catch (e) { throw new BordroHatasi('PDF_ACILAMADI', `PDF açılamadı: ${e.message}`); }
  try {
    const sayfalar = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const sayfa = await pdf.getPage(i);
      const icerik = await sayfa.getTextContent();
      sayfalar.push(ogeleriHazirla(icerik.items, sayfa.getViewport({ scale: 1 }).height));
    }
    return bordroCoz(sayfalar, secenek);
  } finally { await gorev.destroy(); }
}
