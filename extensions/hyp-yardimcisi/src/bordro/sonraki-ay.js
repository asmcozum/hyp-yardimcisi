import { PARAMETRELER } from './parametreler.js';
import { ayEkle, ayGunu, donemSec, kayitSec, motorOlustur, vergiDonemi } from './motor.js';
import { semaTasi, nufusPuani, nufusToplami } from './nufus.js';

const kurus = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Zam dönemi değişince SGK matrahı tavan ücretle aynı oranda büyür (seyyanen ek ayrıca). */
export function sgkMatrahiTasi(matrah, onceki, donem, P = PARAMETRELER) {
  const a = donemSec(P, onceki), b = donemSec(P, donem);
  return a.baslangic === b.baslangic ? matrah : kurus(matrah * (b.tavan / a.tavan) + (b.sgkMatrahiEki ?? 0));
}

/**
 * Derece veya kademe ilerlemesinin SGK matrahını büyüttüğü tutar. `yeni`: { derece, kademe, ekGosterge }; ek gösterge verilmezse tabip tablosundan alınır.
 */
export function terfiTutari(eski, yeni, donem, P = PARAMETRELER) {
  const gosterge = ({ derece, kademe }) => P.terfi.gosterge[derece]?.[kademe - 1], a = gosterge(eski), b = gosterge(yeni), { katsayi } = donemSec(P, donem);
  if (!a || !b) throw new RangeError(`Bilinmeyen derece/kademe: ${a ? `${yeni.derece}/${yeni.kademe}` : `${eski.derece}/${eski.kademe}`}`);
  const ek = yeni.derece === eski.derece ? eski.ekGosterge : yeni.ekGosterge ?? P.terfi.ekGosterge[yeni.derece];
  return kurus((b + ek - a - eski.ekGosterge) * katsayi);
}

/** Yeni açılan birim ödemesinin son ayı. Birim ayın 1'inden sonra açıldıysa 18. ay, ertesi ayın içinde dolar. */
export const yeniBirimSonu = (acilis, P = PARAMETRELER) => ayEkle(acilis.slice(0, 7), P.yeniBirim.ay - (acilis.endsWith('-01') ? 1 : 0));

/** Birim tipi: bordrodaki nüfus puanını hangi tipin kuralı veriyorsa o. Hiçbiri vermiyorsa null. */
export function birimTipiBul(b, P = PARAMETRELER) {
  if (!b.hastaGruplari || b.nufus.puan == null) return null;
  const kural = kayitSec(P.nufus, b.donem);
  return ['normal', 'dusuk', 'entegre'].find((birimTipi) => Math.abs(nufusPuani(b.hastaGruplari, kural, { birimTipi }).puan - b.nufus.puan) < 0.05) ?? null;
}

/** Bordroyu, aynı ayı motorda yeniden hesaplayacak girdiye çevirir (doğrulama ve senaryo için). */
export function bordrodanGirdi(b, P = PARAMETRELER) {
  const o = kayitSec(P.oranlar, b.donem).hekim, T = b.tavanUcret;
  const unvan = Object.entries(o.ilkPuan).find(([, v]) => Math.abs(b.ilkPuanOdemesi / T - v) < 0.002)?.[0];
  const yeni = Object.entries(o.ilkPuanYeni).find(([, v]) => Math.abs(b.ilkPuanOdemesi / T - v) < 0.002)?.[0];
  const izinGunlugu = (kurus(b.ilkPuanOdemesi + b.ustPuanOdemesi) * o.izinKesintisi) / ayGunu(b.donem), tamOdenen = Math.round((b.tekBirimIzinFarki ?? 0) / izinGunlugu);
  // Bordroda ayrı yazmaz: matrah, bilinen kalemlerden bir engellilik indirimi kadar eksikse derece odur.
  const matrahFarki = kurus(b.hesabaEsasBrut + (b.ekTabanAylik ?? 0) + (b.maasAlacagi ?? 0) - b.sgk.kisi - (b.sendikaKesintisi ?? 0) - (b.ozelSigorta ?? 0) - (b.terfi ?? 0) - b.ayVergiMatrahi);
  const engellilik = Object.entries(P.vergiYillari[vergiDonemi(b.donem).yil]?.engellilik ?? {}).find(([, t]) => Math.abs(t - matrahFarki) < 0.05)?.[0];
  const n = b.gunler, yariOdenen = (n.izin ?? 0) + (n.rapor ?? 0) + (n.sahu ?? 0) - tamOdenen, gun = ayGunu(b.donem);
  const tam = b.muayeneOrtalama && b.muayene ? Math.round((b.muayeneOrtalama * o.muayene * T) / b.muayene) : 0;
  return {
    donem: b.donem, unvan: unvan ?? yeni, yeniBirim: !unvan && !!yeni, birimTipi: birimTipiBul(b, P) ?? 'normal', nufus: b.nufus.toplam, nufusPuani: b.nufus.puan, hastaGruplari: b.hastaGruplari, tt: b.ttKatsayisi,
    destekVar: (b.destekOdemesi ?? 0) > (b.ihtarKesintisi ?? 0), muayeneSayisi: b.muayeneSayisi, muayeneGunu: b.muayeneGunu, gunlukHedef: tam,
    khtOrani: b.kht / T > o.khtAlt + 0.01 ? 1 : b.kht > 0 ? o.khtAltEsik : 0,
    basvuruVar: b.basvuru > 0, memnuniyetVar: b.memnuniyet > 0, abVar: b.ab > 0, aeVar: b.ae > 0, ppiVar: b.ppi > 0,
    perfKesintiOrani: b.perfKesinti ? Math.round((b.perfKesinti / b.brut) * 100) / 100 : 0,
    calismaGunu: n.calisma, izinGunu: n.izin ?? 0, raporGunu: n.rapor ?? 0, sahuGunu: n.sahu ?? 0, egitimGunu: n.onayliEgitim ?? 0,
    tamOdenenIzinGunu: tamOdenen, isGoremezlikOdenegi: b.isGoremezlikKesintisi ?? 0,
    sosyoekonomikGosterge: b.sosyoekonomik ? Math.round((b.sosyoekonomik * gun * 1000) / (T * o.sosyoekonomik * (n.calisma - yariOdenen * o.izinKesintisi))) / 1000 : 0,
    geziciPay: b.geziciOdenegi ? (b.geziciOdenegi * gun) / (T * (n.calisma - yariOdenen)) : 0, geziciKesintiOrani: b.geziciKesintisi ? b.geziciKesintisi / b.geziciOdenegi : 0,
    besOrani: b.bes ? Math.round((b.bes / b.sgk.matrah) * 10000) / 10000 : 0, engellilikDerecesi: Number(engellilik ?? 0),
    digerKesinti: kurus(['icra', 'nafaka', 'lojman', 'ceza', 'maasBorcu', 'kisiVergiBorcu', 'digerKesintiler'].reduce((t, k) => t + (b[k] ?? 0), 0)),
    sgkRejimi: b.sgk.rejim, sgkMatrahi: b.sgk.matrah, sgkMatrahOrani: b.sgk.rejim === 'SSK' ? b.sgk.matrah / b.hesabaEsasBrut : 0, sendikali: b.sendikaKesintisi > 0, sendikaAidati: b.sendikaKesintisi || undefined,
    ozelSigorta: b.ozelSigorta ?? 0, oncekiKumulatifMatrah: b.kumVergiMatrahi, maasAlacagi: b.maasAlacagi ?? 0, giderAlacagi: b.giderAlacagi ?? 0, terfiFarki: b.terfi ?? 0,
  };
}

const DENETLENEN = {
  nufusPuani: 'nüfus puanı', maasaEsasPuan: 'maaşa esas puan', ilkPuanOdemesi: 'ilk 1000 puan', ustPuanOdemesi: '1000 üzeri puan', destekOdemesi: 'destek ödemesi', kht: 'KHT', muayene: 'muayene', basvuru: 'başvuru',
  memnuniyet: 'memnuniyet', ab: 'AB', ae: 'AE', ppi: 'PPİ', tesvikOdemesi: 'teşvik toplamı', brut: 'brüt', perfKesinti: 'performans kesintisi', hesabaEsasBrut: 'hesaba esas brüt', sosyoekonomik: 'sosyoekonomik ücret',
  geziciOdenegi: 'gezici hizmet ödeneği', ilaveOdeme: 'ilave ödeme', ekTabanAylik: 'ek taban aylık', sendikaOdenegi: 'sendika ödeneği', ayVergiMatrahi: 'vergi matrahı', gvi: 'gelir vergisi istisnası', gelirVergisi: 'gelir vergisi',
  damgaVergisi: 'damga vergisi', toplamGelir: 'toplam gelir', kesintiToplami: 'kesinti toplamı', net: 'net',
};

/**
 * Motoru bordronun kendisiyle sınar: bordrodan yalnız girdiler alınır (nüfus, TT, muayene, günler, SGK matrahı), tutarlar yeniden hesaplanıp karşılaştırılır.
 * `fark` boşsa motor bu hekimin bütün kalemlerini kuruşu kuruşuna veriyor demektir. Doluysa motorun bilmediği bir kalem veya kural vardır.
 * `vekalet`: bordroda yazmayan, istisnayı önce kullanan ayrı ödenmiş vekâlet ücreti (GVİ eksiğinden bulunur).
 */
export function bordroDogrula(b, { motor = motorOlustur() } = {}) {
  const g = { ...bordrodanGirdi(b, motor.parametreler), nufusPuani: b.hastaGruplari ? undefined : b.nufus.puan }, sabitle = {};
  if (b.kht == null) sabitle.tesvikOdemesi = b.tesvikOdemesi; // Aralık 2024 düzeninde teşvik dökümü basılmıyordu
  const eksik = kurus(motor.gviStandart(b.donem) - b.gvi), kum = b.kumVergiMatrahi ?? 0;
  let vekalet = 0;
  if (eksik > 0 && motor.vergi(b.donem, kum) >= eksik) {
    let alt = 0, ust = kum;
    for (let i = 0; i < 60; i++) { const x = (alt + ust) / 2; if (motor.vergi(b.donem, kum) - motor.vergi(b.donem, kum - x) < eksik) alt = x; else ust = x; }
    vekalet = kurus(ust); sabitle.gvi = b.gvi;
    Object.assign(g, { vekaletGeliri: vekalet, oncekiKumulatifMatrah: kurus(kum - vekalet) });
  }
  const s = motor.hesapla({ ...g, sabitle });
  const okunan = { ...b, nufusPuani: b.nufus.puan }, kalemler = Object.keys(DENETLENEN).filter((k) => okunan[k] != null && !(k in sabitle));
  const fark = kalemler.filter((k) => Math.abs(s[k] - okunan[k]) > 0.005).map((k) => ({ kalem: k, ad: DENETLENEN[k], motor: s[k], bordro: okunan[k], fark: kurus(s[k] - okunan[k]) }));
  return { kalemSayisi: kalemler.length, fark, netFark: kurus(s.net - b.net), vekalet };
}

/**
 * Dövizli özel sigorta priminde kurun alınacağı gün: ödeme günü, hafta sonuysa önceki iş günü.
 * O gün tatilse TCMB kuru yayımlanmaz; bulunana kadar bir önceki güne gidilmeli.
 */
export function sigortaKurGunu(donem, odemeGunu = donem < '2026-05' ? 24 : 25) {
  const t = new Date(`${donem}-${String(odemeGunu).padStart(2, '0')}T00:00:00Z`);
  while (t.getUTCDay() % 6 === 0) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/**
 * Poliçeye göre kur iki günden birinde alınıyor: maaşın ödeme günü veya önceki ayın son iş günü.
 * Hangisi olduğu önceki bordrodan bulunur (`sigortaDovizi`).
 */
export function sigortaKurGunleri(donem) {
  const onceki = ayEkle(donem, -1), [yil, ay] = onceki.split('-').map(Number);
  return { odeme: sigortaKurGunu(donem), aySonu: sigortaKurGunu(onceki, new Date(Date.UTC(yil, ay, 0)).getUTCDate()) };
}

/** GVK m.63/3: ücretlinin ödediği primin indirilen kısmı. Aylık sınır `ozelSigortaSiniri`, yıllık sınır asgari ücretin yıllık tutarı. */
export const SIGORTA_ORANI = { sahis: 1, hayat: 0.5 }; // sağlık, kaza, ölüm vb. / birikimli hayat

/**
 * Bordrodaki sigorta indiriminden dövizli primi bulur.
 * `kurlar`: { odeme: { USD, EUR }, aySonu: { USD, EUR } }, bordro ayının `sigortaKurGunleri` için TCMB döviz alış.
 * İndirim, kurlardan birinde tam sayı dövize denk geliyorsa `kesin`; değilse ödeme günü ve dolar varsayılır.
 */
export function sigortaDovizi(indirim, kurlar, oran = SIGORTA_ORANI.sahis) {
  for (const birim of ['USD', 'EUR']) for (const kural of ['odeme', 'aySonu']) {
    const kur = kurlar[kural]?.[birim], n = Math.round(indirim / kur);
    if (n > 0 && Math.abs(n * kur - indirim) < 0.02) return { doviz: n / oran, birim, kural, kur, kesin: true };
  }
  const kur = kurlar.odeme.USD;
  return { doviz: Math.round((indirim / kur / oran) * 100) / 100, birim: 'USD', kural: 'odeme', kur, kesin: false };
}

/**
 * Bankaya yatan ücretli işlem gelirinin (rapor vb.) brütü. Net = brüt − gelir vergisi − damga; istisna uygulanmaz.
 * `oncekiMatrah`: ödemeden önceki kümülatif vergi matrahı.
 */
export function ucretliIslemBrutu(net, donem, oncekiMatrah, P = PARAMETRELER) {
  const { yil } = vergiDonemi(donem), damga = kayitSec(P.oranlar, donem).damga;
  if (!(net >= 0)) throw new RangeError('Ücretli işlem geliri sıfır veya pozitif olmalı.');
  const vergi = (m) => { let t = 0, alt = 0; for (const [ust, oran] of P.vergiYillari[yil].dilimler) { t += Math.max(0, Math.min(m, ust ?? Infinity) - alt) * oran; alt = ust; } return t; };
  const nete = (b) => kurus(b - kurus(+(vergi(oncekiMatrah + b) - vergi(oncekiMatrah)).toFixed(6)) - kurus(b * damga));
  let alt = net, ust = net * 2;
  for (let i = 0; i < 50; i++) { const orta = (alt + ust) / 2; if (nete(orta) < net) alt = orta; else ust = orta; }
  const yarim = Math.round(ust * 2) / 2; // bordrolardaki tutarlar 50 kuruşun katı; aynı neti veriyorsa onu seç
  return nete(yarim) === net ? yarim : kurus(ust);
}

/**
 * Önceki ayın bordrosundan yeni ayın formunu doldurur.
 * `gelmeyen`: 1 yıldır gelmeyen sayısı elle girilirse (toplam sayı veya grup grup) şemayı düzeltir.
 * `sigorta`: dövizli poliçe için { doviz: 100, kur: 50 } (TCMB döviz alış). `doviz` yoksa { oncekiKur, kur } ile bordrodan bulunur.
 * `ucretliIslem`: önceki maaş gününden bu maaş gününe kadar bankaya yatan ücretli işlem gelirleri, { net: 1000 } veya { brut: 1500 }.
 *   Birden çok ödeme sırayla yazılır: { net: [1000, 500] }. Geç yatan görevlendirme ücreti de böyle vergilenir.
 * `terfi`: bu ay derece veya kademe ilerlediyse yenisi, { derece: 5, kademe: 1 }.
 * Dönen `kaynak` her alanın nereden geldiğini söyler: 'bordro' (aynen), 'hesap' (türetildi), 'varsayim' (geçen ayki gibi; kontrol edilmeli).
 * `sorulacak`: kullanıcıdan veya SİNA'dan alınması gerekenler.
 */
export function sonrakiAyGirdisi(b, { parametreler: P = PARAMETRELER, sinaNufus, gelmeyen, sigorta, ucretliIslem, terfi } = {}) {
  const donem = ayEkle(b.donem, 1), g = bordrodanGirdi(b, P), yeniVergiYili = vergiDonemi(donem).ay === 1;
  const uyarilar = [];
  if (!b.guvenilir) uyarilar.push({ kod: 'BORDRO_SUPHELI', mesaj: 'Önceki bordronun iç denetimi tam geçmedi; alanları kontrol edin.' });
  const hastaGruplari = b.hastaGruplari ? (sinaNufus || gelmeyen != null ? semaTasi(b.hastaGruplari, sinaNufus, gelmeyen, kayitSec(P.nufus, donem).tipikGelmeyen) : b.hastaGruplari) : undefined;
  const doviz = sigorta ? sigorta.doviz ?? Math.round((g.ozelSigorta / sigorta.oncekiKur) * 100) / 100 : null;
  if (sigorta && !(doviz > 0 && sigorta.kur > 0)) throw new RangeError('sigorta: { doviz, kur } veya { oncekiKur, kur } gerekli.');
  const oncekiMatrah = yeniVergiYili ? 0 : kurus(b.kumVergiMatrahi + b.ayVergiMatrahi);
  // Aralık hakedişi ocakta ödenir ve matrah sıfırdan başlar; aralıkta yatan ek ödemeler eski yılındır.
  if (ucretliIslem && yeniVergiYili) uyarilar.push({ kod: 'YENI_VERGI_YILI', mesaj: 'Aralıkta yatan ücretli işlem/görevlendirme geliri eski vergi yılına aittir, hesaba katılmadı. Ocakta maaştan önce yatan varsa brütünü digerVergiliGelir alanına yazın.' });
  const ekGelir = !ucretliIslem || yeniVergiYili ? 0 : ucretliIslem.brut ?? [ucretliIslem.net].flat().reduce((t, n) => kurus(t + ucretliIslemBrutu(n, donem, oncekiMatrah + t, P)), 0);
  const nufus = hastaGruplari ? nufusToplami(hastaGruplari) : undefined, memur5434 = g.sgkRejimi === '5434';
  // Terfi farkı 5434'te ilk ay ayrı kalemdir, matrah ertesi ay büyür; 5510'da matrah hemen büyür.
  const terfiFarki = terfi && b.kadro ? terfiTutari(b.kadro, terfi, donem, P) : 0;
  if (terfi && !b.kadro) uyarilar.push({ kod: 'TERFI', mesaj: 'Bordroda derece ve kademe okunamadı; terfi hesaba katılmadı.' });
  const matrah = kurus(sgkMatrahiTasi(kurus(b.sgk.matrah + (memur5434 ? b.terfi ?? 0 : 0)), b.donem, donem, P) + (memur5434 ? 0 : terfiFarki));
  // Yeni birim ödemesi süresi dolunca veya nüfus şartı tutmayınca biter.
  let yeniBirim = g.yeniBirim;
  if (yeniBirim && !b.birimAcilis) uyarilar.push({ kod: 'YENI_BIRIM', mesaj: 'Birimin hizmete başlama tarihi okunamadı; yeni birim ödemesinin sürdüğü varsayıldı.' });
  else if (yeniBirim) {
    const son = yeniBirimSonu(b.birimAcilis, P), sartBasi = ayEkle(b.birimAcilis.slice(0, 7), P.yeniBirim.nufusSartiAyi);
    if (donem > son) { yeniBirim = false; uyarilar.push({ kod: 'YENI_BIRIM_BITTI', mesaj: `Yeni birim ödemesi ${P.yeniBirim.ay} ayı doldurdu (son ay ${son}); normal birim olarak hesaplandı.` }); }
    else if (donem >= sartBasi && nufus < P.yeniBirim.enAzNufus) { yeniBirim = false; uyarilar.push({ kod: 'YENI_BIRIM_NUFUS', mesaj: `Nüfus ${P.yeniBirim.enAzNufus} kişinin altında (${nufus}); yeni birim ödemesi yapılmaz, normal birim olarak hesaplandı.` }); }
    else if (donem === son && !b.birimAcilis.endsWith('-01')) uyarilar.push({ kod: 'YENI_BIRIM_SON', mesaj: `Yeni birim ödemesinin ${P.yeniBirim.ay} ayı bu ay içinde doluyor; ödeme bu ayın tamamı için sayıldı.` });
  }
  if (b.gunler.sgk != null && b.gunler.sgk < 30) uyarilar.push({ kod: 'SGK_GUN', mesaj: `Önceki bordroda SGK günü ${b.gunler.sgk}; SGK matrahı eksik aya ait olabilir, kontrol edin.` });
  if (b.nufus.puan2) uyarilar.push({ kod: 'GRUP2', mesaj: '2. grup nüfus puanı var; motorda karşılığı yok, hesaba katılmadı.' });
  const surekliKesinti = kurus((b.icra ?? 0) + (b.nafaka ?? 0) + (b.lojman ?? 0));
  const girdi = {
    donem, unvan: g.unvan, yeniBirim, birimTipi: g.birimTipi, hastaGruplari, nufus,
    sgkRejimi: g.sgkRejimi, sgkMatrahi: matrah, sgkMatrahOrani: g.sgkMatrahOrani, terfiFarki: memur5434 ? terfiFarki : 0,
    tekBirimli: g.tamOdenenIzinGunu > 0, sosyoekonomikGosterge: g.sosyoekonomikGosterge, geziciPay: g.geziciPay, geziciKesintiOrani: g.geziciKesintiOrani,
    besOrani: g.besOrani, engellilikDerecesi: g.engellilikDerecesi, digerKesinti: surekliKesinti,
    sendikali: g.sendikali, sendikaAidati: g.sendikali && donemSec(P, donem).baslangic === donemSec(P, b.donem).baslangic ? g.sendikaAidati : undefined,
    ozelSigorta: sigorta ? kurus(doviz * sigorta.kur) : g.ozelSigorta, oncekiKumulatifMatrah: oncekiMatrah,
    digerVergiliGelir: ekGelir,
    memnuniyetVar: g.memnuniyetVar, abVar: g.abVar, aeVar: g.aeVar, ppiVar: g.ppiVar, basvuruVar: g.basvuruVar, khtOrani: g.khtOrani, destekVar: g.destekVar,
    parite: b.parite ?? undefined, asmGrubu: b.gider?.asmGrubu ?? undefined,
  };
  const kaynak = {
    unvan: 'bordro', birimTipi: birimTipiBul(b, P) ? 'bordro' : 'varsayim', sgkRejimi: 'bordro', sgkMatrahi: girdi.sgkMatrahi === b.sgk.matrah ? 'bordro' : 'hesap', oncekiKumulatifMatrah: 'hesap',
    hastaGruplari: sinaNufus ? 'hesap' : 'varsayim', sendikali: 'bordro', ozelSigorta: sigorta ? 'hesap' : 'varsayim', parite: 'bordro', asmGrubu: 'bordro',
    yeniBirim: yeniBirim === g.yeniBirim ? 'bordro' : 'hesap', sosyoekonomikGosterge: 'bordro', geziciPay: 'varsayim', besOrani: 'bordro', engellilikDerecesi: 'bordro', digerKesinti: 'varsayim', tekBirimli: g.tamOdenenIzinGunu > 0 ? 'bordro' : 'varsayim',
    khtOrani: 'varsayim', memnuniyetVar: 'varsayim', abVar: 'varsayim', aeVar: 'varsayim', ppiVar: 'varsayim', basvuruVar: 'varsayim', destekVar: 'varsayim',
  };
  const sorulacak = [
    { alan: 'kriterler', neden: 'TT için SİNA Pozitif Performans (gereken/yapılan/devir)', zorunlu: true },
    { alan: 'muayeneSayisi, muayeneGunu, gunlukHedef', neden: 'SİNA Muayene/Reçete ekranı', zorunlu: true },
    ...(sinaNufus ? [] : [{ alan: 'sinaNufus', neden: 'SİNA hasta grubu toplamları; yoksa geçen ayın nüfusu kullanılır', zorunlu: false }]),
    ...(gelmeyen != null ? [] : [{ alan: 'gelmeyen', neden: '1 yıldır gelmeyen sayısı; girilmezse geçen ayın oranı kullanılır ve fark binlerce TL olabilir', zorunlu: false }]),
    ...(g.ozelSigorta && !sigorta ? [{ alan: 'sigorta', neden: 'özel sigorta dövizliyse { doviz, kur }; değilse bu ayın primi', zorunlu: false }] : []),
    { alan: 'izinGunu, raporGunu, egitimGunu, sahuGunu', neden: 'varsa', zorunlu: false },
    { alan: 'vekaletGunu, vekaletPuani (veya vekaletGeliri)', neden: 'bu ay başka birime vekâlet edildiyse gün sayısı ve o hekimin maaşa esas puanı', zorunlu: false },
    ...(ucretliIslem || yeniVergiYili ? [] : [{ alan: 'ucretliIslem', neden: 'geçen maaş gününden sonra bankaya yatan "ücretli işlem geliri" (genelde ay sonu); vergi dilimi değişen ayda neti etkiler', zorunlu: false }]),
  ];
  return { girdi, kaynak, sorulacak, uyarilar };
}
