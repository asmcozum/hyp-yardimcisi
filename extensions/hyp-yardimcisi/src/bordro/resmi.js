/**
 * Resmî kaynaklardan gelen vergi tarifesi, zam, enflasyon ve asgari ücret verisini çözer ve
 * motorun parametrelerine çevirir. Ağa istek ATMAZ: metni çağıran indirir, buradaki işlevler okur.
 * Tanınmayan veya iç denetimi tutmayan metinde `null` döner; o zaman kullanıcıdan elle istenmelidir.
 */
import { PARAMETRELER } from './parametreler.js';
import { ayEkle, ayGunu, donemSec, vergiDonemi } from './motor.js';

const GIB = 'https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv/yardim-kaynaklar/yararli-bilgiler/gelir-vergisi-tarifeleri/gelir-vergisi-tarifesi-';
export const RESMI_KAYNAKLAR = {
  /** PDF. Tebliğ yayımlanmadan önce PDF yerine "Dosya bulunamadı" JSON'ı döner. */
  tarife: (yil) => `${GIB}${yil}.pdf`,
  /** HTML tablo: ay-yıl, yıllık %, aylık %. Anahtar gerekmez. */
  tufe: 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Enflasyon+Verileri/Tuketici+Fiyatlari',
  asgariUcret: 'https://www.csgb.gov.tr/poco-pages/asgari-ucret/',
  /** Güncel bültenin bağlantısı ana sayfadadır (`bultenAdresi`); aylık katsayı bültendedir (`katsayiCoz`). */
  csgb: 'https://www.csgb.gov.tr/',
  /** XML; gun: "YYYY-AA-GG". Hafta sonu, tatil ve henüz ilan edilmemiş günde 404 döner. */
  kur: (gun) => { const [y, a, g] = gun.split('-'); return `https://www.tcmb.gov.tr/kurlar/${y}${a}/${g}${a}${y}.xml`; },
};

/** TCMB günlük kur XML'inden döviz alış: { USD, EUR }. Okunamazsa null. */
export function kurCoz(xml) {
  const al = (kod) => Number(xml.match(new RegExp(`<Currency[^>]*\\bKod="${kod}"[\\s\\S]*?<ForexBuying>([\\d.]+)</ForexBuying>`))?.[1]);
  const k = { USD: al('USD'), EUR: al('EUR') };
  return k.USD > 0 && k.EUR > 0 ? k : null;
}

const kurus = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const sayi = (s) => Number(s.replace(/\./g, '').replace(',', '.'));
const duzMetin = (html) => html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

/** Zam döneminin başı: 2026-11 → 2026-07. */
export const zamDonemi = (donem) => { const [y, a] = donem.split('-'); return `${y}-${Number(a) < 7 ? '01' : '07'}`; };

/** Dilimlerin geçerli olup olmadığı: sınırlar ve oranlar artmalı, son sınır açık olmalı. */
export function dilimlerGecerli(d) {
  return Array.isArray(d) && d.length > 1 && d.every(([ust, oran], i) => oran > 0 && oran < 1 && (i === d.length - 1 ? ust === null : ust > 0)
    && (i === 0 || (oran > d[i - 1][1] && (ust === null || ust > d[i - 1][0]))));
}

/**
 * GİB "Gelir Vergisi Tarifesi" PDF metni → ücret gelirlerinin dilimleri [[üst sınır, oran], …].
 * PDF'te sayıların içine boşluk girebiliyor ("1.5 00.000"); boşluklar atılıp iki haneli orana göre bölünür.
 * Her dilimde yazan "…'si için … TL" vergisi yeniden hesaplanıp karşılaştırılır.
 */
export function tarifeCoz(metin, yil) {
  const t = metin.replace(/\s+/g, '').replace(/[’‘`´]/g, "'");
  if (!t.includes(`${yil}takvimyılı`)) return null;
  const ilk = t.match(/([\d.]+)TL'yekadar%(\d\d)/);
  if (!ilk) return null;
  const dilimler = [[sayi(ilk[1]), Number(ilk[2]) / 100]];
  let kalan = t.slice(ilk.index + ilk[0].length), vergi = 0, alt = 0;
  for (const m of kalan.matchAll(/(.*?)fazlası%(\d\d)/g)) {
    const [ust, oran] = dilimler.at(-1);
    vergi += (ust - alt) * oran; alt = ust;
    const ucret = m[1].split('ücretgelirlerinde')[1] ?? m[1];
    const p = ucret.match(/^([\d.]+)TL'(nin|denfazlasının)([\d.]+)TL'siiçin([\d.]+(?:,\d+)?)TL/);
    if (!p || sayi(p[3]) !== alt || Math.abs(sayi(p[4]) - vergi) > 0.5) return null;
    dilimler.push([p[2] === 'nin' ? sayi(p[1]) : null, Number(m[2]) / 100]);
  }
  return dilimlerGecerli(dilimler) ? dilimler : null;
}

/** TCMB tüketici fiyatları sayfası → { '2026-11': 1.11, … } (aylık % değişim). */
export function tufeCoz(html) {
  const s = {};
  for (const [, satir] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const h = [...satir.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => duzMetin(m[1]).trim());
    const ay = h[0]?.match(/^(\d\d)-(\d{4})$/), v = Number(h[2]?.replace(',', '.'));
    if (ay && h[2] && Number.isFinite(v) && Math.abs(v) < 50) s[`${ay[2]}-${ay[1]}`] = v;
  }
  return Object.keys(s).length ? s : null;
}

/** ÇSGB asgari ücret sayfası → { baslangic: '2027-01', brut }. Net, brütün %85'i değilse kabul edilmez. */
export function asgariUcretCoz(html) {
  const m = duzMetin(html).match(/01\/(\d\d)\/(\d{4}) ?- ?\d\d\/\d\d\/\d{4}.{0,120}?ASGARİ ÜCRET ([\d.]+,\d\d).{0,300}?NET ASGARİ ÜCRET ([\d.]+,\d\d)/);
  if (!m || Math.abs(sayi(m[3]) * 0.85 - sayi(m[4])) > 0.02) return null;
  return { baslangic: `${m[2]}-${m[1]}`, brut: sayi(m[3]) };
}

/** ÇSGB ana sayfası → güncel istatistik bülteninin adresi. */
export const bultenAdresi = (html) => html.match(/https:\/\/(?:www\.)?csgb\.gov\.tr\/yayinlar\/calisma-hayati-istatistikleri-e-bulteni\/[a-z0-9-]+\/index\.html/)?.[0] ?? null;

/** ÇSGB bülteni → { baslangic: '2026-07', katsayi: 1.575512 } (memur aylık katsayısı). */
export function katsayiCoz(html) {
  const m = duzMetin(html).match(/Geçerlilik Tarihi 01\.(0[17])\.(\d{4}) ?- ?[\d.]{10}.{0,80}?Aylık Katsayı (\d,\d{4,8})/);
  return m ? { baslangic: `${m[2]}-${m[1]}`, katsayi: sayi(m[3]) } : null;
}

/**
 * Altı aylık zam (%). Toplu sözleşme: önceki altı ayın TÜFE artışı önceki zammı aşarsa fark eklenir:
 *   toplam = max(1, TÜFE / önceki zam) × yeni zam
 * `tufe` ay ay eksikse yalnız açıklanan aylar girer (`eksikAylar`). `elle`: { sozlesme, enflasyon, toplam } (yüzde) hesabın yerine geçer.
 */
export function zamHesapla(baslangic, { tufe: yeni, elle = {} } = {}, P = PARAMETRELER) {
  const tufe = { ...P.tufe, ...yeni };
  const oran = (d) => P.topluSozlesme.find((x) => x.baslangic === d)?.oran ?? null;
  const onceki = ayEkle(baslangic, -6), aylar = Array.from({ length: 6 }, (_, i) => ayEkle(onceki, i)), var_ = aylar.filter((a) => tufe[a] != null);
  const sozlesme = elle.sozlesme ?? oran(baslangic), oncekiSozlesme = oran(onceki);
  const enflasyon = elle.enflasyon ?? (var_.length ? kurus((var_.reduce((c, a) => c * (1 + tufe[a] / 100), 1) - 1) * 100) : null);
  const kat = sozlesme == null || (enflasyon != null && oncekiSozlesme == null) ? null
    : Math.max(1, (1 + (enflasyon ?? 0) / 100) / (1 + (oncekiSozlesme ?? 0) / 100)) * (1 + sozlesme / 100);
  return { baslangic, sozlesme, oncekiSozlesme, enflasyon, eksikAylar: elle.enflasyon != null ? [] : aylar.filter((a) => tufe[a] == null), toplam: elle.toplam ?? (kat == null ? null : kurus((kat - 1) * 100)) };
}

/** Bordrodan, o zam döneminin kesin tutarları (tahmini dönemin yerine geçer). */
export function bordrodanDonem(b, P = PARAMETRELER) {
  const gun = b.gunler?.calisma;
  if (!(b.tavanUcret > 0) || !gun) return null;
  const temel = donemSec(P, b.donem), tam = (x) => kurus((x ?? 0) * ayGunu(b.donem) / gun);
  return {
    baslangic: zamDonemi(b.donem), tavan: b.tavanUcret, ilaveOdeme: tam(b.ilaveOdeme), ekTaban: tam(b.ekTabanAylik), terfiDamga: temel.terfiDamga,
    sendikaOdenegi: b.sendikaOdenegi || temel.sendikaOdenegi, sendikaAidati: b.sendikaKesintisi || temel.sendikaAidati, kaynak: 'bordro',
  };
}

/**
 * Hesaplanacak ay için güncel parametreler. Sıra: motorda kesin kayıt → bordro → resmî veri → elle → tahmin.
 * veri: { tufe, tarifeler: { yil: dilimler }, asgari: { baslangic, brut }, katsayi: { baslangic, katsayi } }
 * elle: { vergi: { yil: { dilimler, asgariBrut } }, zam: { 'YYYY-AA': { sozlesme, enflasyon, toplam, seyyanen } } }
 * `araZam`: bordrodaki tavan ücret kayıtlı dönemi tutmuyorsa bordro ayı; o aydan itibaren bordrodaki tutarlar kullanılır.
 * Döner: `parametreler` (motorOlustur'a verilir), `vergi` ve `zam` (değer + `durum`: 'kesin' | 'resmi' | 'elle' | 'tahmin').
 */
export function resmiParametreler(donem, { veri = {}, elle = {}, bordro } = {}, P = PARAMETRELER) {
  const { yil } = vergiDonemi(donem);
  // ── Vergi yılı
  const kayitli = P.vergiYillari[yil], sonYil = Math.max(...Object.keys(P.vergiYillari).map(Number).filter((y) => y <= yil));
  let v = { ...(kayitli ?? { ...P.vergiYillari[sonYil], asgariTahmini: true, tahmini: true, kaynak: `${sonYil} tarifesi` }) }, vergiDurumu = v.tahmini ? 'tahmin' : 'kesin';
  if (veri.asgari?.baslangic.startsWith(`${yil}-`)) {
    const ay = Number(veri.asgari.baslangic.slice(5));
    v.asgariBrut = [...(v.asgariTahmini ? [] : v.asgariBrut.filter((a) => a.baslangic < ay)), { baslangic: ay, tutar: veri.asgari.brut }];
    if (v.asgariBrut[0].baslangic === 1) v.asgariTahmini = false;
  }
  if (vergiDurumu !== 'kesin') {
    const e = elle.vergi?.[yil];
    if (v.asgariTahmini && e?.asgariBrut > 0) { v.asgariBrut = [{ baslangic: 1, tutar: e.asgariBrut }]; v.asgariTahmini = false; }
    if (veri.tarifeler?.[yil]) { v = { ...v, dilimler: veri.tarifeler[yil], kaynak: 'GİB' }; vergiDurumu = 'resmi'; }
    else if (dilimlerGecerli(e?.dilimler)) { v = { ...v, dilimler: e.dilimler, kaynak: 'elle' }; vergiDurumu = 'elle'; }
    v.tahmini = vergiDurumu === 'tahmin' || !!v.asgariTahmini;
  }

  // ── Zam dönemleri: hesaplanan aya kadar
  let donemler = [...P.donemler];
  const ekle = (k) => { donemler = [...donemler.filter((d) => d.baslangic !== k.baslangic), k].sort((a, b) => (a.baslangic < b.baslangic ? -1 : 1)); };
  let araZam = null;
  if (bordro) {
    const k = donemler.find((d) => d.baslangic === zamDonemi(bordro.donem));
    if (!k || k.tahmini) { const y = bordrodanDonem(bordro, P); if (y) ekle(y); }
    else if (Math.abs(donemSec({ ...P, donemler }, bordro.donem).tavan - bordro.tavanUcret) > 0.005) {
      // Ocak ve temmuz dışında yapılan zam: kayıtlı tutar bordrodakini tutmuyorsa bordro ayından itibaren bordro geçerlidir.
      const y = bordrodanDonem(bordro, P);
      if (y) { ekle({ ...y, baslangic: bordro.donem, araZam: true }); araZam = bordro.donem; }
    }
  }
  const bu = zamDonemi(donem), zamlar = {};
  for (let d = ayEkle(zamDonemi(donemler.filter((x) => !x.tahmini).at(-1).baslangic), 6); d <= bu; d = ayEkle(d, 6)) {
    const e = elle.zam?.[d] ?? {}, z = zamHesapla(d, { tufe: veri.tufe, elle: e }, P);
    const katsayi = (x) => (veri.katsayi?.baslangic === x ? veri.katsayi.katsayi : donemler.find((k) => k.baslangic === x)?.katsayi);
    const kat = katsayi(d) && katsayi(ayEkle(d, -6)) ? katsayi(d) / katsayi(ayEkle(d, -6)) : null;
    const seyyanen = e.seyyanen ?? P.topluSozlesme.find((x) => x.baslangic === d)?.seyyanen ?? 0;
    const elleVar = Object.keys(e).length > 0;
    zamlar[d] = { ...z, seyyanen, toplam: kat ? kurus((kat - 1) * 100) : z.toplam, durum: kat ? 'resmi' : elleVar ? 'elle' : 'tahmin' };
    ekle({ baslangic: d, oncekininKati: kat ?? 1 + (z.toplam ?? 0) / 100, ekTabanArtisi: seyyanen, sgkMatrahiEki: seyyanen, katsayi: katsayi(d), tahmini: !kat && e.toplam == null, kaynak: kat ? 'ÇSGB aylık katsayı' : elleVar ? 'elle' : 'tahmin' });
  }
  // Hesaplanan ayda geçerli zam: dönem kesinleşmediyse hesaplanan, kesinse gerçekleşen
  const gerceklesen = () => {
    const [d, o] = [bu, ayEkle(bu, -6)].map((x) => donemler.find((k) => k.baslangic === x));
    return { ...zamHesapla(bu, { tufe: veri.tufe }, P), eksikAylar: [], seyyanen: P.topluSozlesme.find((x) => x.baslangic === bu)?.seyyanen ?? 0, toplam: d?.tavan && o?.tavan ? kurus((d.tavan / o.tavan - 1) * 100) : null, durum: 'kesin' };
  };
  const zam = zamlar[bu] ?? gerceklesen();
  return { parametreler: { donemler, vergiYillari: { [yil]: v } }, vergi: { yil, ...v, durum: vergiDurumu }, zam, araZam };
}
