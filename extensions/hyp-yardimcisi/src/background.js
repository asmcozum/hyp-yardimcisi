// ============================================================
// background.js — Arka plan betiği (Manifest V3)
// Chrome, Edge, Opera: service worker. Firefox: arka plan sayfası (manifest'teki `scripts`).
// Mesaj yönlendirme, alarmlar, yerel veri saklama ve hedef hesabı.
// Tüm veriler bu tarayıcıda, chrome.storage.local alanında tutulur;
// hiçbir sunucuya gönderilmez.
//
//   sinaVeri_YYYY_MM  → { birimMap, birimAdlari, guncelleme, kayitZamani, ay, yil, key }
//   otizmVeri_YYYY_MM → { hedef, yapilan, birimler, ay, yil, zaman }
//   maasVeri_YYYY_MM  → { birimNo: { nufus|muayene|memnuniyet|asi|izlem: { zaman, veri } } } (maaş sayfası için okunan sayılar; bordro ve maaş yoktur)
//   hypCache          → { birimNo: { taramaTuru: sayı } }
//   hypCacheZaman     → { birimNo: HYP'den okunduğu an }
//   hypBirim          → { aktif: birimNo, liste: { birimNo: ad } } (HYP'nin kurum seçicisi)
//   birimNufus        → { birimNo: { birimTipi, sabit, aylar: { "YYYY-AA": { nufus, hukumlu } } } } (SINA ya da maaş sayfası; TT sınırı için)
// ============================================================

import './ortak.js'; // asmOrtak: ay anahtarı, birim numarası
import './mevzuat.js'; // hypMevzuat: hangi hedef hangi ayda geçerli
import { kriterAdi } from './bordro/tt.js';
import { ttDurumu, birimBilgisi, nufusKaydet } from './tt-hesap.js';

// ── Yerel veri saklama ve hedef hesabı ────────────────────────

const { ayAnahtari, noSade } = asmOrtak; // ay 0-bazlı

const AY_ISIM = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                 'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];

const SINA_ANAHTAR = /^sinaVeri_(\d{4})_(\d{2})$/;

const sinaAnahtari = (yil, ay) => `sinaVeri_${ayAnahtari(ay, yil, '_')}`;
const otizmAnahtari = (yil, ay) => `otizmVeri_${ayAnahtari(ay, yil, '_')}`;

async function sinaKaydet({ birimMap, birimAdlari, guncelleme, ay, yil }) {
  const key = sinaAnahtari(yil, ay);
  await chrome.storage.local.set({
    [key]: { birimMap, birimAdlari, guncelleme, kayitZamani: Date.now(), ay, yil, key },
  });
  return key;
}

async function sinaGetir(yil, ay) {
  const key = sinaAnahtari(yil, ay);
  return (await chrome.storage.local.get(key))[key] || null;
}

// Kayıtlı aylar, yeniden eskiye. birimNo verilirse yalnızca o birimin ayları.
async function sinaAylar(birimNo) {
  const hepsi = await chrome.storage.local.get(null);
  return Object.entries(hepsi)
    .filter(([k, v]) => SINA_ANAHTAR.test(k) && (!birimNo || v?.birimMap?.[birimNo]))
    .map(([key]) => {
      const [, y, a] = key.match(SINA_ANAHTAR);
      const yil = Number(y), ay = Number(a) - 1;
      return { key, yil, ay, etiket: `${AY_ISIM[ay]} ${yil}` };
    })
    .sort((x, y) => (y.yil - x.yil) || (y.ay - x.ay));
}

// Maaş sayfası için okunan SINA ekranları. Okunamayan ekranın eski kaydı kalır.
async function maasVerisiKaydet({ birimNo, sonuc, ay, yil }) {
  const key = `maasVeri_${ayAnahtari(ay, yil, '_')}`, no = noSade(birimNo), zaman = Date.now();
  const kayit = (await chrome.storage.local.get(key))[key] || {};
  const { nufus, muayene, memnuniyet, asi, izlem } = sonuc;
  const okunan = { nufus, muayene, memnuniyet, asi, izlem: ['gebe', 'lohusa', 'bebekCocuk'].every(k => izlem?.[k]) ? izlem : null };
  kayit[no] = { ...kayit[no], ...Object.fromEntries(Object.entries(okunan).filter(([, v]) => v).map(([k, veri]) => [k, { zaman, veri }])) };
  await chrome.storage.local.set({ [key]: kayit });
}

// HYP'deki "yapılan" sayıları birim bazında ayrı tutulur; görevlendirmede
// bir birimin sayısı diğerinin görünümüne karışmaz.
async function hypCacheKaydet(birimNo, yapilan) {
  const { hypCache = {}, hypCacheZaman = {} } = await chrome.storage.local.get(['hypCache', 'hypCacheZaman']);
  hypCache[birimNo || '_'] = yapilan || {};
  hypCacheZaman[birimNo || '_'] = new Date().toISOString();
  await chrome.storage.local.set({ hypCache, hypCacheZaman });
}

async function hypCacheGetir(birimNo) {
  const { hypCache = {}, hypCacheZaman = {} } = await chrome.storage.local.get(['hypCache', 'hypCacheZaman']);
  const zaman = hypCacheZaman[birimNo || '_'];
  if (zaman) { // geçen ayın sayıları yeni ayda gösterilmez
    const z = new Date(zaman), simdi = new Date();
    if (z.getMonth() !== simdi.getMonth() || z.getFullYear() !== simdi.getFullYear()) return {};
  }
  return hypCache[birimNo || '_'] || {};
}

// SINA ve HYP kayıtlarının tamamını siler; ayarlar kalır.
async function verileriSil() {
  const hepsi = await chrome.storage.local.get(null);
  const sil = Object.keys(hepsi).filter(
    k => k === 'hypCache' || k === 'hypCacheZaman' || k === 'hypBirim' || k === 'birimNufus' || k === 'otizmKodlari' || k === 'sinaBirimBilgi' /* eski sürüm */ || /^(sina|otizm|maas)Veri_/.test(k));
  if (sil.length) await chrome.storage.local.remove(sil);
}

// Ayın SINA verisi bir sonraki ayın hypAyarlar.sinaKesinGun gününde (1–10, öntanımlı 8) kesinleşir.
// O gün ya da sonrasında çekilen veri yeniden çekilmez.
async function sinaKesinMi(veri, ay, yil) {
  const { hypAyarlar } = await chrome.storage.local.get('hypAyarlar');
  return veri.kayitZamani >= new Date(yil, ay + 1, hypAyarlar?.sinaKesinGun ?? 8).getTime();
}

function hedefHesapla(hedefler) {
  const gunlukHedefler = {};
  for (const [tur, h] of Object.entries(hedefler)) {
    const aylik = h.aylikGereken || 0, yapilan = h.yapilan || 0;
    gunlukHedefler[tur] = {
      aylikHedef: aylik,
      yapilan,
      yuzde: aylik > 0 ? Math.min(100, Math.round(yapilan / aylik * 100)) : 0,
      devir: h.devir || 0,
    };
  }
  return { ok: Object.keys(gunlukHedefler).length > 0, gunlukHedefler };
}


// HYP panelinin gösterdiği sayılardan TT. kriterler: { SİNA'daki hedef adı: { gereken, yapilan, devir } }
async function ttHesapla({ birimNo, ay, yil, kriterler }) {
  const { birimNufus = {} } = await chrome.storage.local.get('birimNufus');
  const donem = ayAnahtari(ay, yil), birim = birimBilgisi(birimNufus, birimNo, donem);
  const motorAdli = Object.fromEntries(Object.entries(kriterler).map(([ad, k]) => [kriterAdi(ad), k]).filter(([ad]) => ad));
  return { ...ttDurumu(motorAdli, donem, birim), nufus: birim.nufus ?? null, nufusDonem: birim.nufusDonem };
}

// ── Mesajlar ve alarmlar ──────────────────────────────────────

// HYP'ten ya da zamanlayıcıdan gelen SINA veri çekme talebi. Arka plan betiği
// boşta kalınca Chrome onu durdurur; talep bu yüzden bellekte değil
// chrome.storage.session içinde tutulur.
// { ay, yil, hypTabId, sinaTabId, yeniTab, zaman, maas }
// maas: { birimNo, istek }, yalnız maaş sayfasından gelirse; muayene, memnuniyet, aşı ve izlemler de okunur. Boşsa: hedefler, otizm, nüfus
const TALEP_SURESI_DK = 20;

async function talepOku() {
  const { sinaTalep } = await chrome.storage.session.get('sinaTalep');
  if (!sinaTalep || Date.now() - sinaTalep.zaman > TALEP_SURESI_DK * 60000) return null;
  return sinaTalep;
}

async function talepYaz(talep) {
  await chrome.storage.session.set({ sinaTalep: { ...talep, zaman: Date.now() } });
  chrome.alarms.create('sinaTalepSonu', { delayInMinutes: TALEP_SURESI_DK });
}

async function talepKapat() {
  await chrome.storage.session.remove('sinaTalep');
  chrome.alarms.clear('sinaTalepSonu');
}

// Açık sekmeye talebi iletir. Betiği yanıt vermeyen (ör. eklenti yeniden
// yüklenmiş) sekme yenilenir; açılışta talebi SINA_HARICI_KONTROL ile alır.
function sinaSekmesineIlet(tabId, ay, yil) {
  chrome.tabs.sendMessage(tabId, { type: 'SCRAPE_TALEP_HARICI', ay, yil })
    .catch(() => chrome.tabs.reload(tabId));
}

// Sekmeyi ve bulunduğu pencereyi öne getirir.
async function sekmeyeGit(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  if (tab) await chrome.windows.update(tab.windowId, { focused: true });
}

// Adres açıksa en son kullanılan sekmesine geçer, değilse yeni sekme açar.
async function sekmeAc(url, desen = url) {
  const tablar = await chrome.tabs.query({ url: desen }).catch(() => []);
  tablar.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (tablar.length) await sekmeyeGit(tablar[0].id);
  else await chrome.tabs.create({ url, active: true });
}
const SAYFALAR = { // mesaj → sekmeAc'ın aldıkları
  HYP_SEKME_AC: ['https://hyp.saglik.gov.tr', '*://hyp.saglik.gov.tr/*'],
  SINA_SEKME_AC: ['https://sina.saglik.gov.tr', '*://sina.saglik.gov.tr/*'],
  MAAS_AC: [chrome.runtime.getURL('src/maas.html')],
  AYARLAR_AC: [chrome.runtime.getURL('src/settings.html')],
};

// Maaş sayfasından "Yapılanları Güncelle (HYP)": HYP sekmesi öne gelir,
// hyp-content.js "HYP verisi güncelle" tuşunu işaretler; tuşa kullanıcı basar.
// { maasTabId, hypTabId, birimNo, zaman }
async function hypTalepOku() {
  const { hypTalep } = await chrome.storage.session.get('hypTalep');
  return hypTalep && Date.now() - hypTalep.zaman < TALEP_SURESI_DK * 60000 ? hypTalep : null;
}

async function hypGuncelleIste(maasTabId, birimNo) {
  const talep = { maasTabId, birimNo, zaman: Date.now() };
  const tablar = await chrome.tabs.query({ url: '*://hyp.saglik.gov.tr/*' });
  if (!tablar.length) {
    const tab = await chrome.tabs.create({ url: 'https://hyp.saglik.gov.tr', active: true });
    await chrome.storage.session.set({ hypTalep: { ...talep, hypTabId: tab.id } });
    return { ok: true };
  }
  // En son kullanılan, betiği yanıt veren sekme. Yanıt vermeyen sekme
  // yenilenmez: açık bir izlem formundaki veriler kaybolabilir.
  tablar.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const tab of tablar) {
    await chrome.storage.session.set({ hypTalep: { ...talep, hypTabId: tab.id } });
    const yanit = await chrome.tabs.sendMessage(tab.id, { type: 'HYP_YENILE_ISARETLE', birimNo }).catch(() => null);
    if (yanit?.ok) { await sekmeyeGit(tab.id); return { ok: true }; }
  }
  await chrome.storage.session.remove('hypTalep');
  return { ok: false, neden: 'betik' };
}

// Zamanlanmış çekim: açık SINA sekmesi varsa onu kullanır, yoksa arka planda açar.
async function zamanlanmisCekim() {
  if (await talepOku()) return; // devam eden talep var
  const simdi = new Date();
  const talep = { ay: simdi.getMonth(), yil: simdi.getFullYear(), hypTabId: null };
  const [acik] = await chrome.tabs.query({ url: '*://sina.saglik.gov.tr/*' });
  if (acik) {
    await talepYaz({ ...talep, sinaTabId: acik.id, yeniTab: false });
    sinaSekmesineIlet(acik.id, talep.ay, talep.yil);
  } else {
    const tab = await chrome.tabs.create({ url: 'https://sina.saglik.gov.tr/showcases', active: false });
    await talepYaz({ ...talep, sinaTabId: tab.id, yeniTab: true });
  }
}

// Süresi dolan talebi temizler; kendi açtığımız sekme açık kalmaz.
async function talepSuresiDoldu() {
  const { sinaTalep } = await chrome.storage.session.get('sinaTalep');
  if (sinaTalep?.yeniTab) chrome.tabs.remove(sinaTalep.sinaTabId).catch(() => {});
  await chrome.storage.session.remove('sinaTalep');
}

// ── Tek merkezi mesaj yönlendiricisi ──────────────────────────
// Tüm mesaj tipleri burada. 6 ayrı listener yerine 1 listener:
// her mesaj için sadece 1 switch-case çalışır.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {

  // ── SINA verisi geldi → sakla ────────────────────────────
  case 'SINA_VERI_HAZIR': {
    const ay  = msg.ay  !== undefined ? msg.ay  : new Date().getMonth();
    const yil = msg.yil !== undefined ? msg.yil : new Date().getFullYear();
    sinaKaydet({
      birimMap: msg.birimMap || {}, birimAdlari: msg.birimAdlari || {}, guncelleme: msg.guncelleme || new Date().toISOString(), ay, yil,
    }).then((key) => {
      sendResponse({ ok: true });
      chrome.tabs.query({ url: '*://hyp.saglik.gov.tr/*' }, (tabs) => {
        for (const tab of tabs)
          chrome.tabs.sendMessage(tab.id, { type: 'SINA_GUNCELLENDI', ay, yil, key }).catch(() => {});
      });
    }).catch(err => {
      console.error('[BG] SINA kaydetme hatası:', err);
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  // ── Kayıtlı ay listesi ───────────────────────────────────
  case 'GET_SINA_AYLAR':
    sinaAylar(msg.birimNo || '')
      .then(aylar => sendResponse({ aylar }))
      .catch(() => sendResponse({ aylar: [] }));
    return true;

  // ── Otizm verisi geldi → chrome.storage.local'a kaydet ─
  case 'OTIZM_VERI_HAZIR': {
    const ay  = msg.ay  !== undefined ? msg.ay  : new Date().getMonth();
    const yil = msg.yil !== undefined ? msg.yil : new Date().getFullYear();
    if (!hypMevzuat.otizmVar(ay, yil)) { sendResponse({ ok: true }); return false; } // o ayın hedefi değil
    const key = otizmAnahtari(yil, ay);
    chrome.storage.local.set({
      [key]: {
        hedef:   msg.otizm?.hedef   ?? 0,   // aggregate (geriye uyum)
        yapilan: msg.otizm?.yapilan ?? 0,
        // Görevlendirme: birim-bazlı otizm { bNo: {hedef,yapilan} } | null.
        // Per-unit yoksa (tek birim) null → GET_HEDEFLER aggregate'e düşer.
        birimler: msg.otizmBirimler || null,
        ay, yil, zaman: new Date().toISOString()
      }
    }, () => {
      sendResponse({ ok: true });
      chrome.tabs.query({ url: '*://hyp.saglik.gov.tr/*' }, (tabs) => {
        for (const tab of tabs)
          chrome.tabs.sendMessage(tab.id, { type: 'SINA_GUNCELLENDI', ay, yil, key }).catch(() => {});
      });
    });
    return true;
  }

  // ── Maaş sayfası için okunan ekranlar geldi → sakla ──────
  // Aynı mesajı maaş sayfası da alır; burada yalnız saklanır.
  case 'MAAS_SINA_SONUC':
    if (msg.sonuc) maasVerisiKaydet(msg).catch(err => console.error('[BG] Maaş verisi:', err));
    return false;

  // ── Birimlerin o ayki nüfusu geldi → sakla (HYP paneli kayıt değişince TT'yi yeniler) ─
  case 'NUFUS_VERI_HAZIR':
    (async () => {
      for (const [no, bilgi] of Object.entries(msg.birimler)) await nufusKaydet(no, ayAnahtari(msg.ay, msg.yil), bilgi);
      sendResponse({ ok: true });
    })().catch(err => { console.error('[BG] Nüfus kayıt:', err); sendResponse({ ok: false }); });
    return true;

  // ── Hedefler: kayıttan oku + hesapla ───────────────────
  case 'GET_HEDEFLER': {
    const birimNo   = msg.birimNo;
    const istenenAy  = msg.ay  !== undefined ? msg.ay  : new Date().getMonth();
    const istenenYil = msg.yil !== undefined ? msg.yil : new Date().getFullYear();
    sinaGetir(istenenYil, istenenAy)
      .then(async (veri) => {
        if (!veri) { sendResponse({ ok: false }); return; }
        // Birim çözümleme. birimNo verildiyse (HYP açıkken DOM kurum
        // dropdown'u; kapalıyken son bilinen birim no'su) YALNIZCA o
        // birim hedeflenir: tam veya rakam-normalize eşleşme. Eşleşme
        // yoksa BAŞKA birime DÜŞÜLMEZ (eskiden tek-birim fallback,
        // SINA cache'inde sadece görevli birim varken onun verisini
        // başka başlıkla gösteriyordu → uyumsuzluk). Eşleşmezse
        // ok:false → panel "SINA verisi yok" (yanlış birim gösterilmez).
        // birimNo HİÇ verilmediyse  ilk birim.
        const _birimKeys = veri.birimMap ? Object.keys(veri.birimMap) : [];
        const _norm = s => (noSade(String(s).replace(/\D/g, '')) || String(s));
        let cozulenBirimNo = null;
        if (birimNo && veri.birimMap) {
          if (veri.birimMap[birimNo]) cozulenBirimNo = birimNo;
          else {
            const k = _birimKeys.find(k => _norm(k) === _norm(birimNo));
            if (k) cozulenBirimNo = k;
          }
        } else if (!birimNo && _birimKeys.length) {
          cozulenBirimNo = _birimKeys[0]; // birim bilinmiyor: ilk birim
        }
        const kayitli = cozulenBirimNo ? veri.birimMap[cozulenBirimNo] : null;
        if (!kayitli) { sendResponse({ ok: false }); return; }
        // Eski sürümün sakladığı kayıtlarda mevzuat dışı hedef bulunabilir
        const hedefler = hypMevzuat.ayikla(kayitli, istenenAy, istenenYil);
        const otizmVar = hypMevzuat.otizmVar(istenenAy, istenenYil);
        const hesap = hedefHesapla(hedefler);
        // Otizm verisini chrome.storage.local'dan oku (SINA scrape'ten gelir)
        const otizmKey = otizmAnahtari(istenenYil, istenenAy);
        const otizmRaw = (otizmVar && (await chrome.storage.local.get(otizmKey))[otizmKey]) || null;
        // Görevlendirme: birime özel otizm. otizmRaw.birimler { bNo:{...} }
        // varsa istenen birimNo'nun verisini seç (baştaki 0'lara duyarsız);
        // bulunamazsa aggregate'e düş. Şekil {hedef,yapilan} korunur →
        // hyp-content.js değişmeden çalışır.
        let otizmVeri = otizmRaw;
        if (otizmRaw && otizmRaw.birimler && birimNo) {
          const bm = otizmRaw.birimler;
          let hit = bm[birimNo] || bm[noSade(birimNo) || '0'];
          if (!hit) {
            const e = Object.entries(bm).find(([k]) => noSade(k) === noSade(birimNo));
            if (e) hit = e[1];
          }
          if (hit) {
            otizmVeri = { hedef: hit.hedef || 0, yapilan: hit.yapilan || 0,
                          ay: istenenAy, yil: istenenYil };
          }
          // bulunamazsa otizmVeri = otizmRaw (aggregate) kalır
        }
        sendResponse({
          ...hesap,
          sinaGuncelleme: veri.guncelleme,
          sinaOkuma: veri.kayitZamani,          // eklentinin okuduğu an; sinaGuncelleme SINA sayfasındaki yazıdır
          sinaKesin: await sinaKesinMi(veri, istenenAy, istenenYil),
          sinaAy:  veri.ay  !== undefined ? veri.ay  : istenenAy,
          sinaYil: veri.yil !== undefined ? veri.yil : istenenYil,
          otizm: otizmVeri, otizmVar,
          birimNo: cozulenBirimNo,           // panel başlığı (HYP oturumu kapalıyken)
        });
      }).catch(() => sendResponse({ ok: false }));
    return true;
  }

  // ── Paneldeki sayılardan tarama-takip katsayısı ──────────
  case 'TT_HESAPLA':
    ttHesapla(msg)
      .then(sendResponse)
      .catch(err => { console.error('[BG] TT:', err); sendResponse(null); });
    return true;

  // ── HYP "yapılan" sayılarını sakla (birim bazlı) ─────────
  case 'HYP_CACHE_SAVE':
    hypCacheKaydet(msg.birimNo || '', msg.cache || {})
      .catch(err => console.error('[BG] HYP kayıt:', err));
    return false; // yanıt beklenmez

  // ── HYP "yapılan" sayılarını oku (yalnızca istenen birim) ─
  case 'HYP_CACHE_GET':
    hypCacheGetir(msg.birimNo || '')
      .then(sendResponse)
      .catch(() => sendResponse({}));
    return true;

  // ── Tüm yerel tarama/izlem verilerini sil ────────────────
  case 'VERILERI_SIL':
    verileriSil()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;

  // ── HYP, SİNA, maaş ya da ayarlar sekmesine geç (açık değilse aç) ─
  case 'HYP_SEKME_AC':
  case 'SINA_SEKME_AC':
  case 'MAAS_AC':
  case 'AYARLAR_AC':
    sekmeAc(...SAYFALAR[msg.type])
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;

  // ── Maaş sayfası → HYP'de "HYP verisi güncelle" tuşunu işaretle ─────────
  case 'HYP_GUNCELLE_ISTE':
    hypGuncelleIste(_sender?.tab?.id, msg.birimNo || '')
      .then(sendResponse)
      .catch(err => sendResponse({ ok: false, neden: err.message }));
    return true;

  // ── HYP sayfası açıldı: bekleyen işaretleme talebi var mı? ─
  case 'HYP_TALEP_KONTROL':
    hypTalepOku()
      .then(t => sendResponse(t && _sender?.tab?.id === t.hypTabId ? { birimNo: t.birimNo } : null))
      .catch(() => sendResponse(null));
    return true;

  // ── HYP yapılanları okundu ya da vazgeçildi → maaş sayfasına dön ─
  case 'HYP_TALEP_BITTI':
    hypTalepOku().then(async (t) => {
      await chrome.storage.session.remove('hypTalep');
      if (t?.maasTabId) await sekmeyeGit(t.maasTabId);
    }).catch(() => {}); // maaş sekmesi kapatılmış olabilir
    return false;

  // ── SINA alarm saatini güncelle ───────────────────────────
  case 'SINA_ALARM_YENILE':
    if (typeof msg.saat === 'number') alarmKur(msg.saat); // aynı adlı alarmın yerine geçer
    return false;

  // ── HYP → "Hedefleri çek": SINA sekmesi aç/bul, scrape başlat ──
  case 'SINA_HEDEF_CEK': {
    const hedefAy  = msg.ay;
    const hedefYil = msg.yil;
    const hypTabId = _sender?.tab?.id;
    (async () => {
      const talep = { ay: hedefAy, yil: hedefYil, hypTabId, maas: msg.maas || null };
      const [acik] = await chrome.tabs.query({ url: '*://sina.saglik.gov.tr/*' });
      if (acik) {
        await talepYaz({ ...talep, sinaTabId: acik.id, yeniTab: false });
        sinaSekmesineIlet(acik.id, hedefAy, hedefYil);
        chrome.tabs.update(acik.id, { active: true });
      } else {
        const tab = await chrome.tabs.create({ url: 'https://sina.saglik.gov.tr/showcases', active: true });
        await talepYaz({ ...talep, sinaTabId: tab.id, yeniTab: true });
      }
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  // ── SINA sekmesi: harici talep var mı? ───────────────────
  case 'SINA_HARICI_KONTROL':
    talepOku()
      .then(t => sendResponse(t && _sender?.tab?.id === t.sinaTabId ? { ay: t.ay, yil: t.yil, maas: t.maas || null, hypTabId: t.hypTabId } : null))
      .catch(() => sendResponse(null));
    return true;

  // ── SINA panelinde "Tekrar Dene": eksik biten talep yeniden açılır ─
  case 'SINA_TALEP_TEKRAR':
    talepYaz({ ...msg.talep, sinaTabId: _sender.tab.id, yeniTab: false })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;

  // ── SINA panelinde "Hedefleri Çek": kullanıcı başlattı, bekleyen talep geçersizdir ─
  case 'SINA_TALEP_IPTAL':
    talepKapat()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;

  // ── SINA veri çekme tamamlandı → isteyen sekmeye dön (eksikse SINA'da kal) ─
  case 'SINA_HARICI_TAMAM':
    talepOku()
      .then(async (talep) => {
        await talepKapat();
        if (talep?.hypTabId && !msg.eksik) sekmeyeGit(talep.hypTabId).catch(() => {});
        if (msg.hedefYok)
          for (const tab of await chrome.tabs.query({ url: '*://hyp.saglik.gov.tr/*' }))
            chrome.tabs.sendMessage(tab.id, { type: 'SINA_KAYIT_YOK' }).catch(() => {});
        sendResponse({ ok: true });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;

  }
});

// ── Alarmlar ──────────────────────────────────────────────────
// Alarm yoksa ayarlarda kayıtlı saate kurulur (öntanımlı 12:30).
chrome.alarms.get('sinaGuncelleAlarm', async (var_olan) => {
  if (var_olan) return;
  const { hypAyarlar } = await chrome.storage.local.get('hypAyarlar');
  alarmKur(hypAyarlar?.sinaSaati ?? 750);
});
chrome.alarms.clear('updateCheckAlarm'); // eski sürümden kalan güncelleme alarmı

// saat: gece yarısından itibaren dakika (HH*60+MM)
function alarmKur(saat) {
  const hedef = new Date();
  hedef.setHours(Math.floor(saat / 60), saat % 60, 0, 0);
  if (hedef <= new Date()) hedef.setDate(hedef.getDate() + 1);
  chrome.alarms.create('sinaGuncelleAlarm', { when: hedef.getTime(), periodInMinutes: 24 * 60 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'sinaGuncelleAlarm') zamanlanmisCekim().catch(err => console.error('[BG] çekim:', err));
  if (alarm.name === 'sinaTalepSonu') talepSuresiDoldu();
});
