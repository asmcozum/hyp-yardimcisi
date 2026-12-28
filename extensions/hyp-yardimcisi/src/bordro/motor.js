import { PARAMETRELER } from './parametreler.js';
import { derle } from './ifade.js';
import { nufusPuani, nufusToplami } from './nufus.js';
import { ttHesapla, ascTT } from './tt.js';

const SAPMA = 1e-7; // ikili kayan nokta artığı (ör. 1,005 → 1,00499…)
const yuvarla = (x, n = 2) => { const c = 10 ** n; return (Math.sign(x) * Math.round(Math.abs(x) * c + SAPMA)) / c; };
const ISLEVLER = { kurus: (x) => yuvarla(x), yuvarla, yukari: (x) => Math.ceil(x - SAPMA), asagi: (x) => Math.floor(x + SAPMA), min: Math.min, max: Math.max };

export const ayGunu = (donem) => { const [y, a] = donem.split('-').map(Number); return new Date(y, a, 0).getDate(); };
export const ayEkle = (donem, n) => { const [y, a] = donem.split('-').map(Number); const t = y * 12 + a - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
/** Hakediş ertesi ay ödenir; vergi yılı ve ayı ödeme tarihine göredir (Aralık hakedişi → yeni yılın 1. ayı). */
export const vergiDonemi = (donem) => { const [yil, ay] = ayEkle(donem, 1).split('-').map(Number); return { yil, ay }; };

export const kayitSec = (liste, donem) => {
  const uygun = liste.filter((k) => k.baslangic <= donem);
  if (!uygun.length) throw new RangeError(`${donem} dönemi için parametre yok.`);
  return uygun.reduce((a, b) => (b.baslangic > a.baslangic ? b : a));
};

export function donemSec(parametreler, donem) {
  const d = kayitSec(parametreler.donemler, donem);
  if (!d.oncekininKati) return d;
  const onceki = donemSec(parametreler, ayEkle(d.baslangic, -1));
  const kat = (x) => yuvarla(x * d.oncekininKati);
  return { ...d, katsayi: d.katsayi ?? (onceki.katsayi ? yuvarla(onceki.katsayi * d.oncekininKati, 6) : undefined), terfiDamga: onceki.terfiDamga, tavan: kat(onceki.tavan), ilaveOdeme: kat(onceki.ilaveOdeme), ekTaban: yuvarla(kat(onceki.ekTaban) + (d.ekTabanArtisi ?? 0)), sendikaOdenegi: kat(onceki.sendikaOdenegi), sendikaAidati: kat(onceki.sendikaAidati) };
}

export const VARSAYILAN_GIRDI = {
  tur: 'hekim', unvan: 'tabip', yeniBirim: false, birimTipi: 'normal', eksikNobetSaati: 0,
  destekVar: true, muayeneSayisi: 0, muayeneGunu: 0, gunlukHedef: 0, muayeneEnAz: 0, khtOrani: 1,
  basvuruVar: false, memnuniyetVar: false, abVar: false, aeVar: false, ppiVar: false,
  izinGunu: 0, raporGunu: 0, sahuGunu: 0, egitimGunu: 0, tekBirimli: false, tekBirimIzinKullanilan: 0, isGoremezlikOdenegi: 0,
  sosyoekonomikGosterge: 0, geziciKm: 0, geziciKisi: 0, geziciPay: 0, geziciKesintiOrani: 0,
  afet: false, temelUcretEnAz: 0, ttEnAz: 0,
  sgkGunu: 30, sgkMatrahi: 0, sgkMatrahOrani: 0, besOrani: 0, engellilikDerecesi: 0,
  sendikali: false, ozelSigorta: 0, oncekiSigortaIndirimi: 0, oncekiKumulatifMatrah: 0, digerVergiliGelir: 0, vekaletGeliri: 0, vekaletGunu: 0, vekaletPuani: 0,
  maasAlacagi: 0, giderAlacagi: 0, terfiFarki: 0, digerGelir: 0, digerKesinti: 0,
  parite: 1, asmGrubu: 'E', kira: 0, cariGider: 0,
};

/** Nesneleri birleştirir; diziler ve basit değerler tümden değişir. */
export function birlestir(temel, ek) {
  if (ek === undefined) return temel;
  if (typeof temel !== 'object' || temel === null || Array.isArray(temel) || typeof ek !== 'object' || ek === null || Array.isArray(ek)) return ek;
  const s = { ...temel };
  for (const [k, v] of Object.entries(ek)) if (k !== '__proto__') s[k] = birlestir(temel[k], v);
  return s;
}

/**
 * Motor üretir. `parametreler` yalnız değişen kısmı içerebilir; gerisi varsayılandan gelir.
 *   const motor = motorOlustur();
 *   motor.hesapla({ donem: '2026-09', nufusPuani: 2000, tt: 1.2, … }).net
 */
export function motorOlustur({ parametreler: ek } = {}) {
  const P = birlestir(PARAMETRELER, ek);

  const vergiYili = (yil) => { const v = P.vergiYillari[yil]; if (!v) throw new RangeError(`${yil} gelir vergisi tarifesi tanımlı değil.`); return v; };
  const vergi = (yil, matrah) => {
    let t = 0, alt = 0;
    for (const [ust, oran] of vergiYili(yil).dilimler) {
      if (matrah <= alt) break;
      t += (Math.min(matrah, ust ?? Infinity) - alt) * oran; alt = ust;
      if (ust === null) break;
    }
    return t;
  };
  const asgariBrut = ({ yil, ay }) => vergiYili(yil).asgariBrut.filter((a) => a.baslangic <= ay).at(-1).tutar;
  /** Brüt asgari ücretin yıllık tutarı; yıl içinde artarsa ay ay toplanır. */
  const yillikAsgari = (yil) => { let t = 0; for (let ay = 1; ay <= 12; ay++) t += asgariBrut({ yil, ay }); return yuvarla(t); };
  /** Asgari ücretin o aya düşen vergisi (kümülatif). */
  const gviStandart = (donem) => {
    const v = vergiDonemi(donem), oran = kayitSec(P.oranlar, donem).gviMatrahOrani;
    const matrah = (ay) => ISLEVLER.asagi(asgariBrut({ yil: v.yil, ay }) * oran * 100) / 100;
    let kum = 0;
    for (let a = 1; a < v.ay; a++) kum += matrah(a);
    return yuvarla(vergi(v.yil, kum + matrah(v.ay)) - vergi(v.yil, kum));
  };

  /** Formülleri bağımlılık sırasıyla değerlendirir. `sabitle` ile herhangi bir kalem elle verilebilir. */
  function calistir(formuller, ortam, sabitle = {}) {
    const deger = { ...sabitle }, yolda = new Set();
    const oku = (ad) => {
      if (Object.hasOwn(deger, ad)) return deger[ad];
      if (Object.hasOwn(formuller, ad)) {
        if (yolda.has(ad)) throw new Error(`Formüller birbirine bağlı (döngü): ${[...yolda, ad].join(' → ')}`);
        yolda.add(ad);
        const d = derle(formuller[ad])(oku, { ...ISLEVLER, vergi: ortam.$vergi });
        yolda.delete(ad);
        if (typeof d === 'number' && !Number.isFinite(d)) throw new Error(`"${ad}" hesaplanamadı (${d}).`);
        return (deger[ad] = d);
      }
      const v = ad.split('.').reduce((o, k) => (o != null && Object.hasOwn(o, k) ? o[k] : undefined), ortam);
      if (v === undefined || v === null) throw new Error(`Eksik girdi: ${ad}`);
      return v;
    };
    for (const ad of Object.keys(formuller)) oku(ad);
    return deger;
  }

  function performansKesintiOrani(basari, donem) {
    const { kademeler, ustSinir } = kayitSec(P.oranlar, donem).performansKesintisi;
    const t = Object.values(basari).filter((y) => y != null).reduce((s, y) => s + kademeler.find(([e]) => Math.round(y) >= e)[1], 0);
    return Math.min(t, ustSinir);
  }

  function hesapla(girdi) {
    const g = { ...VARSAYILAN_GIRDI, ...Object.fromEntries(Object.entries(girdi).filter(([, v]) => v !== undefined && v !== null)) };
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(g.donem ?? '')) throw new TypeError('donem "YYYY-AA" biçiminde olmalı.');
    const uyarilar = [], uyar = (kod, mesaj) => uyarilar.push({ kod, mesaj });
    const d = donemSec(P, g.donem), v = vergiDonemi(g.donem), o = kayitSec(P.oranlar, g.donem), asc = g.tur === 'asc';
    if (d.tahmini) uyar('TAHMINI_DONEM', `${d.baslangic} dönemi tutarları tahminidir.`);
    if (vergiYili(v.yil).tahmini) uyar('TAHMINI_VERGI', `${v.yil} vergi tarifesi tahminidir.`);

    const nk = kayitSec(P.nufus, g.donem);
    if (g.nufusPuani == null) {
      if (!g.hastaGruplari) throw new Error('Eksik girdi: nufusPuani veya hastaGruplari');
      g.nufusPuani = nufusPuani(g.hastaGruplari, nk, { birimTipi: g.birimTipi, asc, eksikNobetSaati: g.eksikNobetSaati }).puan;
    }
    g.nufus ??= g.hastaGruplari ? nufusToplami(g.hastaGruplari) : undefined;

    let ttDokum = null;
    if (g.tt == null) {
      if (!g.kriterler) throw new Error('Eksik girdi: tt veya kriterler');
      const secim = g.ttKurali ? { kural: g.ttKurali } : kayitSec(P.tt.secim, g.donem);
      const kural = P.tt.kurallar[secim.kural];
      if (!kural) throw new RangeError(`Bilinmeyen TT kuralı: ${secim.kural}`);
      if (secim.tahmini) uyar('TT_KURALI', `TT ${secim.kural} kural setiyle hesaplandı; bu dönem bordroyla henüz doğrulanmadı.`);
      const eksik = Object.keys(kural.kriterler).filter((k) => !g.kriterler[k]);
      if (eksik.length) uyar('EKSIK_KRITER', `Hedefi yok sayılan kriterler: ${eksik.join(', ')}`);
      if (!g.nufus) uyar('NUFUS_YOK', 'Kayıtlı nüfus verilmedi; TT nüfus sınırı uygulanmadı.');
      ttDokum = { kural: secim.kural, ...ttHesapla(g.kriterler, kural, P.tt, { ...g, hukumlu: g.hastaGruplari ? g.hastaGruplari.hukumlu.gelen + g.hastaGruplari.hukumlu.gelmeyen : 0 }) };
      const belirsiz = Object.entries(ttDokum.dokum).filter(([k, x]) => kural.devirKurali === 'yonerge' && x.oran !== null && x.oran < 0.1 && g.kriterler[k].ilkDevirAyi === undefined && g.kriterler[k].devir / g.kriterler[k].gereken >= kural.tipler[kural.kriterler[k]].azami).map(([k]) => k);
      if (belirsiz.length) uyar('DEVIR_AYI', `Yapılan sayısı hedefin %10'unun altında: ${belirsiz.join(', ')}. Devreden sayı ilk kez bu ay devrediyorsa katsayı 1 olur; hesapta en düşük katsayı alındı.`);
      g.tt = ttDokum.tt;
    }
    g.tt = Math.max(g.tt, g.ttEnAz);
    if (asc) {
      if (g.ascKriterler) g.tt = ascTT(g.ascKriterler, g.tt, P.tt);
      uyar('ASC', 'ASÇ hesabı yalnız mevzuata dayanır; bordroyla doğrulanmadı.');
      if (girdi.ilaveOdeme == null) { g.ilaveOdeme = 0; uyar('ASC_ILAVE', 'ASÇ ilave ödemesi girilmedi, 0 alındı.'); }
    }

    const oranlar = o[asc ? 'asc' : 'hekim'];
    const unvan = asc && g.unvan === 'tabip' ? 'yuksekokul' : g.unvan;
    if (oranlar.ilkPuan[unvan] == null) throw new RangeError(`Bilinmeyen unvan: ${g.unvan}`);
    if (!g.sgkRejimi) throw new Error('Eksik girdi: sgkRejimi ("5434", "5510" veya "SSK")');
    if (!g.sgkMatrahi && !g.sgkMatrahOrani) throw new Error('Eksik girdi: sgkMatrahi (önceki bordrodan alınabilir)');
    const rejim = kayitSec(P.sgk, g.donem).rejimler[g.sgkRejimi];
    if (!rejim) throw new RangeError(`Bilinmeyen SGK rejimi: ${g.sgkRejimi}`);
    const sgk = { kisi: { issizlik: 0, ...rejim.kisi }, kurum: { issizlik: 0, ...rejim.kurum } };
    if (g.sgkRejimi === 'SSK') uyar('SSK', 'SSK primi yalnız mevzuata dayanır; bordroyla doğrulanmadı.');
    const engellilikIndirimi = g.engellilikDerecesi ? vergiYili(v.yil).engellilik?.[g.engellilikDerecesi] : 0;
    if (engellilikIndirimi == null) throw new RangeError(`${v.yil} için ${g.engellilikDerecesi}. derece engellilik indirimi tanımlı değil.`);
    if (engellilikIndirimi && vergiYili(v.yil).engellilikTahmini) uyar('TAHMINI_ENGELLILIK', `${v.yil} engellilik indirimi (${engellilikIndirimi} TL) tahminidir.`);
    if (g.birimTipi !== 'entegre' && g.eksikNobetSaati) uyar('NOBET', 'Eksik nöbet saati yalnız entegre merkezde hesaba katılır.');
    if (!(g.muayeneEnAz >= 0 && g.muayeneEnAz <= 1)) throw new RangeError('muayeneEnAz 0 ile 1 arasında olmalı.');
    if (!g.gunlukHedef && g.muayeneEnAz < 1) uyar('HEDEF_YOK', 'Günlük muayene hedefi verilmedi; muayene teşviki tam alındı.');
    if (v.ay === 1 && g.oncekiKumulatifMatrah) uyar('KUMULATIF', 'Aralık hakedişi yeni vergi yılındadır; kümülatif matrah normalde 0 olmalı.');

    const gun = ayGunu(g.donem);
    // Tek birimli ASM'de yıllık iznin ilk 14 günü tam ödenir (m.19/1-ç).
    const tamOdenenIzinGunu = g.tamOdenenIzinGunu ?? (g.tekBirimli ? Math.min(g.izinGunu, Math.max(0, oranlar.tekBirimIzinHakki - g.tekBirimIzinKullanilan)) : 0);
    const ortam = {
      ...g, ayGunu: gun, calismaGunu: g.calismaGunu ?? gun, donem: d, tavan: d.tavan, sgk, sabit: o, tamOdenenIzinGunu, engellilikIndirimi,
      sgkTavani: rejim.tavanKati ? yuvarla(asgariBrut({ yil: Number(g.donem.slice(0, 4)), ay: Number(g.donem.slice(5)) }) * rejim.tavanKati) : Infinity, yillikSigortaSiniri: yillikAsgari(v.yil),
      oran: { ...oranlar, ilkPuan: oranlar.ilkPuan[unvan], ilkPuanYeni: oranlar.ilkPuanYeni[unvan] },
      perfKesintiOrani: g.afet ? 0 : g.perfKesintiOrani ?? (g.performans ? performansKesintiOrani(g.performans, g.donem) : 0),
      sendikaAidati: g.sendikaAidati ?? d.sendikaAidati, gviStandart: gviStandart(g.donem), $vergi: (m) => vergi(v.yil, m),
    };
    const sabitle = { ...g.sabitle };
    if (g.ilaveOdeme != null) sabitle.ilaveOdeme = g.ilaveOdeme;
    const s = calistir(kayitSec(P.formuller, g.donem).maas, ortam, sabitle);
    if (s.toplamGelir > oranlar.toplamSinir * d.tavan) uyar('TOPLAM_SINIR', `Toplam gelir tavan ücretin ${oranlar.toplamSinir} katını aşıyor.`);
    const dilim = (x) => vergiYili(v.yil).dilimler.findIndex(([ust]) => ust === null || x <= ust);
    const [i, j] = [dilim(s.kumulatifMatrah), dilim(s.kumulatifMatrah + s.ayVergiMatrahi)];
    if (i !== j && !g.digerVergiliGelir) uyar('DILIM_GECISI', `Bu ay vergi dilimi değişiyor. Geçen maaştan sonra ücretli işlem geliri yattıysa girin: her 1.000 TL neti ${Math.round((vergiYili(v.yil).dilimler[j][1] - vergiYili(v.yil).dilimler[i][1]) * 1000)} TL azaltır.`);
    if (g.ozelSigorta > s.ozelSigortaIndirimi) uyar('OZEL_SIGORTA', `Özel sigorta indirimi yasal sınırla ${s.ozelSigortaIndirimi} TL'ye indirildi.`);
    return { ...s, donem: g.donem, tavan: d.tavan, nufusPuani: g.nufusPuani, tt: g.tt, ttDokum, engellilikIndirimi, tamOdenenIzinGunu, sonrakiKumulatifMatrah: yuvarla(s.kumulatifMatrah + s.ayVergiMatrahi), uyarilar };
  }

  function giderOdenegi(girdi) {
    const g = { ...VARSAYILAN_GIRDI, ...girdi }, o = kayitSec(P.oranlar, g.donem), gun = ayGunu(g.donem), d = donemSec(P, g.donem);
    const grupOrani = o.gider.grup[g.asmGrubu];
    if (grupOrani == null) throw new RangeError(`Bilinmeyen ASM grubu: ${g.asmGrubu}`);
    return calistir(kayitSec(P.formuller, g.donem).gider, {
      ...g, ayGunu: gun, calismaGunu: g.calismaGunu ?? gun, tavan: d.tavan, sabit: o, gider: { ...o.gider, grupOrani }, asgariBrut: asgariBrut(vergiDonemi(g.donem)), $vergi: () => 0,
    }, g.sabitle);
  }

  /** "TT 0,01 artarsa", "3 gün izin alırsam" gibi soruların net farkı. */
  function karsilastir(girdi, degisiklik) {
    const a = hesapla(girdi), b = hesapla({ ...girdi, ...degisiklik });
    return { once: a, sonra: b, netFark: yuvarla(b.net - a.net) };
  }

  return { parametreler: P, hesapla, giderOdenegi, karsilastir, gviStandart, vergi: (donem, matrah) => vergi(vergiDonemi(donem).yil, matrah), performansKesintiOrani, donem: (x) => donemSec(P, x), nufusPuani: (gr, donem, s) => nufusPuani(gr, kayitSec(P.nufus, donem), s) };
}
