/**
 * Motorun BÜTÜN sayıları ve formülleri. Kod değil VERİDİR: JSON'a çevrilebilir, eklenti ayarından
 * veya güncel bir JSON dosyasından yüklenip `motorOlustur({ parametreler })` ile değiştirilebilir.
 *
 * Tarihli listelerde (`baslangic: 'YYYY-AA'`) hakediş ayına uyan SON kayıt geçerlidir.
 * Yeni dönem = listeye yeni kayıt. Eskiler silinmez; geçmiş aylar doğru hesaplanmaya devam eder.
 * `tahmini: true` olan kayıt kullanılırsa sonuçta uyarı çıkar.
 */
/** Nüfus kuralı (4198 md.18/2-a). Yaş katsayıları yayımlanmadığı için bordro toplamlarından hesaplandı (en büyük hata 0,011 puan). */
const NUFUS = {
  kisiSiniri: 3500, gelmeyenCarpani: 0.5,
  katsayilar: {
    gun0_28: 5, gun29_365: 2, ay13_59: 1.6, gebe: 3, lohusa: 3, hukumlu: 2.25, yas65: 1.6,
    yas5_9: 0.82, yas10_14: 0.58, yas15_19: 0.55, yas20_24: 0.49, yas25_29: 0.49, yas30_34: 0.52, yas35_39: 0.58,
    yas40_44: 0.78, yas45_49: 0.89, yas50_54: 1.04, yas55_59: 1.26, yas60_64: 1.48,
  },
  digerOrtalama: 0.79,
  // Toplam gelmeyen elle girilince gruplara dağıtım: önceki bordronun dağılımına `agirlik` kişilik tipik dağılım eklenir.
  // Oranlar yuvarlanmış ortalamalardır, bir birime ait değildir.
  tipikGelmeyen: {
    agirlik: 100,
    oranlar: {
      gun0_28: 0.06, ay13_59: 0.04, lohusa: 0.01, yas65: 0.10, yas5_9: 0.18, yas10_14: 0.21, yas15_19: 0.16, yas20_24: 0.17, yas25_29: 0.18,
      yas30_34: 0.15, yas35_39: 0.15, yas40_44: 0.13, yas45_49: 0.14, yas50_54: 0.18, yas55_59: 0.16, yas60_64: 0.13,
    },
  },
  dusukNufus: { sinir: 2400, dilimler: [[1350, 2], [2400, 1]] },
  // Tutulmayan her 8 saat nöbet 1,65'i %8 azaltır (ayda en az 5 nöbet, 96 saat).
  entegre: { sinir: 2400, carpan: 1.65, nobetDilimi: 8, nobetKesintisi: 0.08 },
  asc: { katsayilar: { gun0_28: 5, gun29_365: 2, ay13_59: 1.75, gebe: 3, lohusa: 3, hukumlu: 2.25, yas65: 1.75 }, digerOrtalama: 0.80 },
};

export const PARAMETRELER = {
  surum: '2026-12-27',

  // ───────────── Altı aylık katsayılar ─────────────
  // katsayi: memur aylık katsayısı; zam oranı ve terfi farkı bundan bulunur.
  // terfiDamga: terfi farkı damga matrahına giriyor mu (2025'te evet, 2026'da hayır).
  donemler: [
    { baslangic: '2024-07', tavan: 44293.90, ilaveOdeme: 14492.96, ekTaban: 0, terfiDamga: 1, sendikaOdenegi: 641.81, sendikaAidati: 620.04, katsayi: 0.907796, kaynak: 'bordro' },
    { baslangic: '2025-01', tavan: 49405.42, ilaveOdeme: 16165.456, ekTaban: 0, terfiDamga: 1, sendikaOdenegi: 715.88, sendikaAidati: 691.59, katsayi: 1.012556, kaynak: 'bordro' },
    { baslangic: '2025-07', tavan: 57097.85, ilaveOdeme: 18682.42, ekTaban: 0, terfiDamga: 1, sendikaOdenegi: 827.34, sendikaAidati: 799.27, katsayi: 1.170211, kaynak: 'bordro' },
    // sgkMatrahiEki: Ocak 2026'da taban aylığa eklenen seyyanen tutar SGK matrahını da büyüttü.
    { baslangic: '2026-01', tavan: 67718.06, ilaveOdeme: 22157.36, ekTaban: 1000.65, terfiDamga: 0, sendikaOdenegi: 981.22, sendikaAidati: 981.27, sgkMatrahiEki: 1000.65, katsayi: 1.387871, kaynak: 'bordro' },
    { baslangic: '2026-07', tavan: 76873.55, ilaveOdeme: 25153.05, ekTaban: 1135.94, terfiDamga: 0, sendikaOdenegi: 1113.89, sendikaAidati: 1113.94, katsayi: 1.575512, kaynak: 'bordro' },
    // %5 toplu sözleşme + Temmuz–Kasım enflasyon farkı. `resmiParametreler` güncel TÜFE, aylık katsayı veya Ocak bordrosuyla kendiliğinden değiştirir.
    { baslangic: '2027-01', oncekininKati: 1.0744, tahmini: true, kaynak: 'tahmin' },
    { baslangic: '2027-07', oncekininKati: 1.04, tahmini: true, kaynak: 'tahmin (enflasyon farkı hariç)' },
  ],

  // ───────────── Toplu sözleşme zamları (%) ─────────────
  // Enflasyon farkı ayrıca hesaplanır (resmi.js, zamHesapla). seyyanen: taban aylığa eklenen TL.
  // 2024–2025: 7. dönem; 2026–2027: 8. dönem (Hakem Kurulu 2025/1, RG 27.08.2025/32999). 2028+ Ağustos 2027'de belli olur; RG metni taranmış PDF, elle yazılır.
  topluSozlesme: [
    { baslangic: '2024-07', oran: 10 }, { baslangic: '2025-01', oran: 6 }, { baslangic: '2025-07', oran: 5 },
    { baslangic: '2026-01', oran: 11, seyyanen: 1000 }, { baslangic: '2026-07', oran: 7 }, { baslangic: '2027-01', oran: 5 }, { baslangic: '2027-07', oran: 4 },
  ],
  // TÜFE aylık % (TCMB sayfası, 27.12.2026). İndirilen güncel veri bunların üzerine yazılır; ağ yokken bunlar kullanılır.
  tufe: {
    '2024-07': 3.23, '2024-08': 2.47, '2024-09': 2.97, '2024-10': 2.88, '2024-11': 2.24, '2024-12': 1.03,
    '2025-07': 2.06, '2025-08': 2.04, '2025-09': 3.23, '2025-10': 2.55, '2025-11': 0.87, '2025-12': 0.89,
    '2026-01': 4.84, '2026-02': 2.96, '2026-03': 1.94, '2026-04': 4.18, '2026-05': 1.71, '2026-06': 0.99,
    '2026-07': 1.78, '2026-08': 1.84, '2026-09': 1.84, '2026-10': 2.58, '2026-11': 1.11,
  },

  // ───────────── Gelir vergisi (ödeme yılına göre; Aralık hakedişi ertesi yılın tarifesindedir) ─────────────
  // engellilik: aylık matrah indirimi, dereceye göre (GVK m.31).
  vergiYillari: {
    2025: { dilimler: [[158000, 0.15], [330000, 0.20], [1200000, 0.27], [4300000, 0.35], [null, 0.40]], asgariBrut: [{ baslangic: 1, tutar: 26005.50 }], engellilik: { 1: 9900, 2: 5700, 3: 2400 } },
    2026: { dilimler: [[190000, 0.15], [400000, 0.20], [1500000, 0.27], [5300000, 0.35], [null, 0.40]], asgariBrut: [{ baslangic: 1, tutar: 33030.00 }], engellilik: { 1: 12000, 2: 7000, 3: 3000 } },
    2027: { dilimler: [[240000, 0.15], [500000, 0.20], [1900000, 0.27], [6700000, 0.35], [null, 0.40]], asgariBrut: [{ baslangic: 1, tutar: 42966.00 }], engellilik: { 1: 15300, 2: 8900, 3: 3800 }, engellilikTahmini: true, tahmini: true, kaynak: 'asgari ücret resmî; dilimler 2026 × %27,83 yeniden değerleme, aşağı yuvarlanmış (tebliğ yayımlanmadı)' },
  },

  // ───────────── SGK ─────────────
  // 5434: Ekim 2008 öncesi memur, 5510: sonrası memur, SSK: kamu görevlisi olmayan hekim (4/a; işsizlik primi de kesilir, bordroyla sınanmadı).
  // tavanKati: SSK matrahının üst sınırı, brüt asgari ücretin katı.
  sgk: [
    { baslangic: '2024-01', rejimler: { 5434: { kisi: { emekli: 0.16, saglik: 0 }, kurum: { emekli: 0.20, saglik: 0.12 } }, 5510: { kisi: { emekli: 0.09, saglik: 0.05 }, kurum: { emekli: 0.11, saglik: 0.075 } }, SSK: { kisi: { emekli: 0.09, saglik: 0.05, issizlik: 0.01 }, kurum: { emekli: 0.11, saglik: 0.0975, issizlik: 0.02 }, tavanKati: 7.5 } } },
    { baslangic: '2026-01', rejimler: { 5434: { kisi: { emekli: 0.16, saglik: 0 }, kurum: { emekli: 0.20, saglik: 0.12 } }, 5510: { kisi: { emekli: 0.09, saglik: 0.05 }, kurum: { emekli: 0.12, saglik: 0.075 } }, SSK: { kisi: { emekli: 0.09, saglik: 0.05, issizlik: 0.01 }, kurum: { emekli: 0.12, saglik: 0.0975, issizlik: 0.02 }, tavanKati: 9 } } },
  ],

  // ───────────── Derece ve kademe (657 m.43). Terfi, SGK matrahını (gösterge + ek gösterge farkı) × aylık katsayı kadar büyütür. ─────────────
  // Bordroyla en çok 1 kuruş fark eder.
  terfi: {
    gosterge: {
      1: [1320, 1380, 1440, 1500], 2: [1155, 1210, 1265, 1320, 1380, 1440], 3: [1020, 1065, 1110, 1155, 1210, 1265, 1320, 1380],
      4: [915, 950, 985, 1020, 1065, 1110, 1155, 1210, 1265], 5: [835, 865, 895, 915, 950, 985, 1020, 1065, 1110], 6: [760, 785, 810, 835, 865, 895, 915, 950, 985],
      7: [705, 720, 740, 760, 785, 810, 835, 865, 895], 8: [660, 675, 690, 705, 720, 740, 760, 785, 810],
    },
    ekGosterge: { 1: 4200, 2: 3600, 3: 2800, 4: 2200, 5: 1900, 6: 1750, 7: 1550, 8: 1450 },
  },

  // ───────────── Nüfus puanı ─────────────
  // puanTabani: 3.500'ü aşan nüfus, puan bu sayıya ulaşana kadar sayılmaya devam eder (RG 10.07.2025).
  nufus: [
    { baslangic: '2024-11', ...NUFUS, puanTabani: 0 },
    { baslangic: '2025-07', ...NUFUS, puanTabani: 3000 },
  ],
  // Yeni açılan birim ödemesi 18. ayın sonuna kadar; 6. ayın sonundan itibaren en az 500 nüfus gerekir (m.18/2-a-9).
  yeniBirim: { ay: 18, nufusSartiAyi: 6, enAzNufus: 500 },

  // ───────────── Tavan ücrete göre ödeme oranları (4198 md.18 ve 21) ─────────────
  oranlar: [
    {
      baslangic: '2024-11',
      hekim: {
        ilkPuan: { tabip: 0.785, uzman_tabip: 0.785, aile_hekimligi_uzmani: 1.135 },
        ilkPuanYeni: { tabip: 1.31, uzman_tabip: 1.31, aile_hekimligi_uzmani: 1.66 },
        ustPuan: 0.000522, puanEsigi: 1000, puanEsigiYeni: 2000, destek: 0.42,
        muayene: 0.441, muayeneAltSinir: 0.5, khtAlt: 0.189, khtUst: 0.378, khtAltEsik: 0.40, khtUstEsik: 0.70,
        basvuru: 0.315, memnuniyet: 0.063, ab: 0.0378, ae: 0.0126, ppi: 0.0126,
        izinKesintisi: 0.5, sahuIadesi: 0.2, tekBirimIzinHakki: 14, sosyoekonomik: 0.174, toplamSinir: 6,
      },
      asc: {
        ilkPuan: { lise: 0.4185, yuksekokul: 0.4915 }, ilkPuanYeni: { lise: 0.6285, yuksekokul: 0.7015 },
        ustPuan: 0.00021, puanEsigi: 1000, puanEsigiYeni: 2000, destek: 0.03,
        muayene: 0.06, muayeneAltSinir: 0.5, khtAlt: 0.03, khtUst: 0.06, khtAltEsik: 0.40, khtUstEsik: 0.70,
        basvuru: 0.025, memnuniyet: 0.005, ab: 0, ae: 0, ppi: 0,
        izinKesintisi: 0.5, sahuIadesi: 0, tekBirimIzinHakki: 14, sosyoekonomik: 0.087, toplamSinir: 1.5,
      },
      damga: 0.00759, gviMatrahOrani: 0.85, ozelSigortaSiniri: 0.15,
      gezici: { km: 0.0005, kisi: 0.000075 }, gider: { sabit: 0.50, grup: { A: 0.50, B: 0.35, C: 0.20, D: 0.10, E: 0 } },
      // Aşı, gebe, lohusa, bebek-çocuk için ayrı ayrı: başarı ≥ eşik → kesinti oranı
      performansKesintisi: { kademeler: [[99, 0], [97, 0.02], [95, 0.04], [90, 0.06], [85, 0.08], [0, 0.10]], ustSinir: 0.20 },
    },
  ],

  // ───────────── Tarama-takip katsayısı ─────────────
  tt: {
    // Hangi hakediş ayında hangi kural seti kullanılacak (tek satır değiştirmek yeterli).
    // Yeni kılavuzun yürürlüğü: 01.05.2026 (HSGM'nin 06.04.2026 tarihli yazısı).
    // Nisan 2026'ya kadar 2021 seti; Mayıs 2026'dan itibaren 2025 seti bordroyla altı hanede uyuyor.
    secim: [{ baslangic: '2024-11', kural: '2021' }, { baslangic: '2026-05', kural: '2025' }],
    kurallar: {
      // Bordro/SİNA çiftlerinden çözülen katsayılar. Sonuç kriterleri etkisiz, süreç sabit 1,03.
      2021: {
        alt: 0.90, ust: 1.50, sabitCarpan: 1.03, hedefYok: 'azami', devirKurali: 'basit',
        tipler: {
          tarama: { asgari: 0.4, azami: 0.9, altinda: 0.994, enCok: 1.0489, a: 0.100846, b: 0.957584 },
          takip: { asgari: 0.5, azami: 0.9, altinda: 0.98601, enCok: 1.0253, a: 0.062315, b: 0.969547 },
          kronik: { asgari: 0.5, azami: 0.9, altinda: 0.9932, enCok: 1.0257, a: 0.061779, b: 0.973355 },
          kanser: { asgari: 0.4, azami: 0.9, altinda: 0.993, enCok: 1.0255, a: 0.049931, b: 0.980731 },
          obezTarama: { asgari: 0.4, azami: 0.9, altinda: 0.994, enCok: 1.0186, a: 0.0391, b: 0.984352 },
        },
        kriterler: {
          htTarama: 'tarama', dmTarama: 'tarama', kvrTarama: 'tarama', htTakip: 'takip', dmTakip: 'takip', kvrTakip: 'takip',
          obezTarama: 'obezTarama', obezTakip: 'kronik', yasliTakip: 'kronik', serviks: 'kanser', mamografi: 'kanser', kolorektal: 'kanser',
        },
      },
      // Yönerge (01.06.2025) ve 14.04.2026 kılavuzu. Azami = 1,5^(ağırlık/17,5), asgari altı = 0,9^(ağırlık/17,5); arada doğrusal; her kriter ayrı 6 haneye yuvarlanır.
      // Ağırlık: HT/DM/KVR tarama 1, takip 0,5, obezite tarama 0,5, kanser taramaları 1,5, diğerleri 1.
      2025: {
        alt: 0.90, ust: 1.50, sabitCarpan: 1, hedefYok: 1, devirKurali: 'yonerge', katsayiBasamak: 6,
        // Tutuklu-hükümlü sayısına göre (yönerge 01.06.2025 m.7/4-5): `kriterSiniri` aşılırsa kriter katsayısı en çok 1; TT en çok `ust`.
        hukumlu: { kriterSiniri: 2000, dilimler: [{ enAz: 1701, ust: 1.176471 }, { enAz: 1500, ust: 1.333334 }] },
        tipler: {
          tarama: { asgari: 0.4, azami: 0.9, altinda: 0.9939974866, enCok: 1.0234399311 },
          takip: { asgari: 0.5, azami: 0.9, altinda: 0.9969942260, enCok: 1.0116520801 },
          obezTarama: { asgari: 0.4, azami: 0.9, altinda: 0.9969942260, enCok: 1.0116520801 },
          obezTakip: { asgari: 0.5, azami: 0.9, altinda: 0.9939974866, enCok: 1.0234399311 },
          kanser50: { asgari: 0.5, azami: 0.9, altinda: 0.9910097548, enCok: 1.0353651352 },
          kanser40: { asgari: 0.4, azami: 0.9, altinda: 0.9910097548, enCok: 1.0353651352 },
          yasli: { asgari: 0.5, azami: 0.9, altinda: 0.9939974866, enCok: 1.0234399311 },
          kronik: { asgari: 0.4, azami: 0.85, altinda: 0.9939974866, enCok: 1.0234399311 },
          otizm: { asgari: 0.4, azami: 0.9, altinda: 0.9939974866, enCok: 1.0234399311 },
        },
        kriterler: {
          htTarama: 'tarama', dmTarama: 'tarama', kvrTarama: 'tarama', htTakip: 'takip', dmTakip: 'takip', kvrTakip: 'takip',
          obezTarama: 'obezTarama', obezTakip: 'obezTakip', serviks: 'kanser50', kolorektal: 'kanser50', mamografi: 'kanser40',
          yasliTakip: 'yasli', koroner: 'kronik', inme: 'kronik', kbh: 'kronik', koah: 'kronik', astim: 'kronik', otizm: 'otizm',
        },
      },
    },
    // Birim nüfusu ≤ nüfus ise TT en çok nüfus/kayıtlı; puan < 1000 ise TT 1.
    nufusSiniri: { normal: 4000, dusuk: 2400 }, puanEsigi: 1000,
    asc: {
      birimEsigi: 0.75,
      kriterler: { vital: { asgari: 0.4, azami: 0.9, altinda: 0.93, enCok: 1.0611 }, yasli: { asgari: 0.4, azami: 0.9, altinda: 0.97, enCok: 1.1309 } },
    },
  },

  // ───────────── FORMÜLLER ─────────────
  // Her satır bordronun bir kalemi. Sıra önemsiz; motor bağımlılığı kendisi çözer.
  // İşlevler: kurus, yuvarla(x,n), yukari, asagi, min, max, vergi(kümülatif matrah). Koşul: a ? b : c
  formuller: [
    {
      baslangic: '2024-11',
      maas: {
        maasaEsasPuan: 'yuvarla(nufusPuani * tt, 2)',
        puanEsigi: 'yeniBirim ? oran.puanEsigiYeni : oran.puanEsigi',
        ilkPuanOdemesi: 'kurus(tavan * (yeniBirim ? oran.ilkPuanYeni : oran.ilkPuan))',
        ustPuanOdemesi: 'kurus(max(0, maasaEsasPuan - puanEsigi) * tavan * oran.ustPuan)',
        // temelUcretEnAz, ttEnAz, muayeneEnAz: afet bölgesinde önceki son ayın altına inilmez (m.25/A).
        temelUcret: 'max(temelUcretEnAz, kurus(ilkPuanOdemesi + ustPuanOdemesi))',
        destekOdemesi: 'destekVar ? kurus(tavan * oran.destek) : 0',
        muayeneOrtalamasi: 'muayeneGunu > 0 ? yukari(muayeneSayisi / muayeneGunu) : 0',
        muayeneOrani: 'gunlukHedef > 0 ? min(1, muayeneOrtalamasi / asagi(gunlukHedef)) : 1',
        muayene: 'kurus(tavan * oran.muayene * max(muayeneOrani < oran.muayeneAltSinir ? 0 : muayeneOrani, muayeneEnAz))',
        kht: 'kurus(tavan * (khtOrani >= oran.khtUstEsik ? oran.khtUst : khtOrani >= oran.khtAltEsik ? oran.khtAlt : 0))',
        basvuru: 'basvuruVar ? kurus(tavan * oran.basvuru) : 0',
        memnuniyet: 'memnuniyetVar ? kurus(tavan * oran.memnuniyet) : 0',
        ab: 'abVar ? kurus(tavan * oran.ab) : 0',
        ae: 'aeVar ? kurus(tavan * oran.ae) : 0',
        ppi: 'ppiVar ? kurus(tavan * oran.ppi) : 0',
        tesvikOdemesi: 'kurus(kht + muayene + basvuru + memnuniyet + ab + ae + ppi)',
        brut: 'kurus(temelUcret + destekOdemesi + tesvikOdemesi)',
        perfKesinti: 'kurus(brut * perfKesintiOrani)',
        kesintiSonrasiBrut: 'kurus(brut - perfKesinti)',
        gunlukCalismaBrut: 'kurus(kesintiSonrasiBrut * calismaGunu / ayGunu)',
        izinGunlugu: 'temelUcret * oran.izinKesintisi / ayGunu',
        izinKesintisi: 'kurus(izinGunlugu * (izinGunu + raporGunu + sahuGunu + egitimGunu))',
        izinIadesi: 'kurus(izinGunlugu * (tamOdenenIzinGunu + egitimGunu)) + kurus(temelUcret * oran.sahuIadesi / ayGunu * sahuGunu)',
        // Sosyoekonomik ücret ve gezici hizmet ödeneğinden yalnız damga vergisi kesilir (m.18/5). İzinde ilkinin yarısı hekime, ikincisi geçici hekime ödenir (m.19/2).
        yariOdenenGun: 'izinGunu + raporGunu + sahuGunu - tamOdenenIzinGunu',
        sosyoekonomik: 'kurus(tavan * oran.sosyoekonomik * sosyoekonomikGosterge * (calismaGunu - yariOdenenGun * oran.izinKesintisi) / ayGunu)',
        geziciOdenegi: 'kurus(tavan * (geziciPay + geziciKm * sabit.gezici.km + geziciKisi * sabit.gezici.kisi) * max(0, calismaGunu - yariOdenenGun) / ayGunu)',
        geziciKesintisi: 'kurus(geziciOdenegi * geziciKesintiOrani)',
        hesabaEsasBrut: 'kurus(gunlukCalismaBrut - izinKesintisi + izinIadesi)',
        ilaveOdeme: 'kurus(donem.ilaveOdeme * calismaGunu / ayGunu)',
        ekTabanAylik: 'kurus(donem.ekTaban * calismaGunu / ayGunu)',
        sendikaOdenegi: 'sendikali ? donem.sendikaOdenegi : 0',
        // Memurda matrah derece ve kademeden gelir, kazanca bağlı değildir. SSK'da kazancın oranıdır ve üst sınırı vardır.
        primMatrahi: 'sgkMatrahOrani > 0 ? min(sgkTavani, kurus(hesabaEsasBrut * sgkMatrahOrani)) : kurus(sgkMatrahi * sgkGunu / 30)',
        kurumEmekli: 'kurus(primMatrahi * sgk.kurum.emekli)',
        kurumSaglik: 'kurus(primMatrahi * sgk.kurum.saglik)',
        kurumIssizlik: 'kurus(primMatrahi * sgk.kurum.issizlik)',
        kisiEmekli: 'kurus(primMatrahi * sgk.kisi.emekli)',
        kisiSaglik: 'kurus(primMatrahi * sgk.kisi.saglik)',
        kisiIssizlik: 'kurus(primMatrahi * sgk.kisi.issizlik)',
        besKesintisi: 'kurus(primMatrahi * besOrani)',
        sendikaKesintisi: 'sendikali ? sendikaAidati : 0',
        // Aylık sınır ücretin %15'i; yıllık sınır asgari ücretin yıllık tutarı (oncekiSigortaIndirimi: bu vergi yılında önceki aylarda indirilen).
        ozelSigortaIndirimi: 'max(0, min(ozelSigorta, kurus((hesabaEsasBrut + sosyoekonomik) * sabit.ozelSigortaSiniri), yillikSigortaSiniri - oncekiSigortaIndirimi))',
        // Vekâlet ücreti = vekâlet edilen hekimin günlük izin kesintisi × gün. Puanı bilinmiyorsa kendi puanı kullanılır.
        vekaletUcreti: 'vekaletGeliri > 0 ? vekaletGeliri : kurus((ilkPuanOdemesi + max(0, (vekaletPuani > 0 ? vekaletPuani : maasaEsasPuan) - puanEsigi) * tavan * oran.ustPuan) * oran.izinKesintisi / ayGunu * vekaletGunu)',
        kumulatifMatrah: 'kurus(oncekiKumulatifMatrah + digerVergiliGelir + vekaletUcreti)',
        ayVergiMatrahi: 'max(0, kurus(hesabaEsasBrut + ekTabanAylik + maasAlacagi - kisiEmekli - kisiSaglik - kisiIssizlik - sendikaKesintisi - ozelSigortaIndirimi - engellilikIndirimi - terfiFarki))',
        vekaletVergisi: 'kurus(vergi(kumulatifMatrah) - vergi(kumulatifMatrah - vekaletUcreti))',
        gvi: 'max(0, kurus(gviStandart - vekaletVergisi))',
        gelirVergisi: 'max(0, kurus(kurus(vergi(kumulatifMatrah + ayVergiMatrahi) - vergi(kumulatifMatrah)) - gvi))',
        damgaVergisi: 'kurus((hesabaEsasBrut + sosyoekonomik + geziciOdenegi + ekTabanAylik + ilaveOdeme + sendikaOdenegi + maasAlacagi + giderAlacagi + terfiFarki * donem.terfiDamga) * sabit.damga)',
        // Terfi farkı: ilk ay kişi ve kurum artış farkı olarak emekli keseneğine gider (gelirde 1, kesintide 2 kez).
        toplamGelir: 'kurus(hesabaEsasBrut + sosyoekonomik + geziciOdenegi + ilaveOdeme + ekTabanAylik + sendikaOdenegi + kurumEmekli + kurumSaglik + kurumIssizlik + maasAlacagi + giderAlacagi + terfiFarki + digerGelir)',
        // digerKesinti: icra, nafaka, lojman, borç. isGoremezlikOdenegi: raporda SGK'nın ödediği tutar maaştan düşülür (m.18/8).
        kesintiToplami: 'kurus(gelirVergisi + damgaVergisi + kurumEmekli + kurumSaglik + kurumIssizlik + kisiEmekli + kisiSaglik + kisiIssizlik + sendikaKesintisi + 2 * terfiFarki + besKesintisi + geziciKesintisi + isGoremezlikOdenegi + digerKesinti)',
        net: 'kurus(toplamGelir - kesintiToplami)',
      },
      gider: {
        sabitGider: 'kurus(tavan * gider.sabit * parite)',
        grupGider: 'kurus(tavan * gider.grupOrani)',
        brut: 'kurus((sabitGider + grupGider) * calismaGunu / ayGunu)',
        damgaVergisi: 'kurus(max(0, brut - asgariBrut) * sabit.damga)',
        net: 'kurus(brut - damgaVergisi - kira - cariGider)',
      },
    },
  ],
};
