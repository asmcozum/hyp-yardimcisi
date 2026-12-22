// ============================================================
// background.js — Service Worker (Manifest V3)
// Mesaj yönlendirme, alarmlar, yerel veri saklama ve hedef hesabı.
// Tüm veriler bu tarayıcıda, chrome.storage.local alanında tutulur;
// hiçbir sunucuya gönderilmez.
//
//   sinaVeri_YYYY_MM  → { birimMap, guncelleme, kayitZamani, ay, yil, key }
//   otizmVeri_YYYY_MM → { hedef, yapilan, birimler, ay, yil, zaman }
//   hypCache          → { birimNo: { taramaTuru: sayı } }
// ============================================================

// ── Yerel veri saklama ve hedef hesabı ────────────────────────

const AY_ISIM = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                 'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];

const SINA_ANAHTAR = /^sinaVeri_(\d{4})_(\d{2})$/;

function sinaAnahtari(yil, ay) { // ay 0-bazlı
  return `sinaVeri_${yil}_${String(ay + 1).padStart(2, '0')}`;
}

async function sinaKaydet({ birimMap, guncelleme, ay, yil }) {
  const key = sinaAnahtari(yil, ay);
  await chrome.storage.local.set({
    [key]: { birimMap, guncelleme, kayitZamani: Date.now(), ay, yil, key },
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

// HYP'deki "yapılan" sayıları birim bazında ayrı tutulur; görevlendirmede
// bir birimin sayısı diğerinin görünümüne karışmaz.
async function hypCacheKaydet(birimNo, yapilan) {
  const { hypCache = {} } = await chrome.storage.local.get('hypCache');
  hypCache[birimNo || '_'] = yapilan || {};
  await chrome.storage.local.set({ hypCache });
}

async function hypCacheGetir(birimNo) {
  const { hypCache = {} } = await chrome.storage.local.get('hypCache');
  return hypCache[birimNo || '_'] || {};
}

// SINA ve HYP kayıtlarının tamamını siler; ayarlar kalır.
async function verileriSil() {
  const hepsi = await chrome.storage.local.get(null);
  const sil = Object.keys(hepsi).filter(
    k => k === 'hypCache' || k === 'otizmKodlari' || k.startsWith('sinaVeri_') || k.startsWith('otizmVeri_'));
  if (sil.length) await chrome.storage.local.remove(sil);
}

// Bugün dahil, ay sonuna kadar kalan hafta içi gün sayısı.
function kalanIsGunu(bugun) {
  const yil = bugun.getFullYear(), ay = bugun.getMonth();
  const son = new Date(yil, ay + 1, 0).getDate();
  let sayac = 0;
  for (let g = bugun.getDate(); g <= son; g++) {
    const gun = new Date(yil, ay, g).getDay();
    if (gun !== 0 && gun !== 6) sayac++;
  }
  return sayac;
}

function hedefHesapla(hedefler, istenenAy, istenenYil) {
  const simdi = new Date();
  const kalan = (istenenAy === simdi.getMonth() && istenenYil === simdi.getFullYear())
    ? kalanIsGunu(simdi) : 0;

  const gunlukHedefler = {};
  for (const [tur, h] of Object.entries(hedefler)) {
    const aylik = h.aylikGereken || 0, yapilan = h.yapilan || 0;
    gunlukHedefler[tur] = {
      aylikHedef: aylik,
      yapilan,
      kalanIsGunu: kalan,
      yuzde: aylik > 0 ? Math.min(100, Math.round(yapilan / aylik * 100)) : 0,
      devir: h.devir || 0,
    };
  }
  return { ok: Object.keys(gunlukHedefler).length > 0, gunlukHedefler, kalanIsGunu: kalan };
}

// ── Mesajlar ve alarmlar ──────────────────────────────────────

// HYP'ten ya da zamanlayıcıdan gelen SINA veri çekme talebi. Arka plan betiği
// boşta kalınca Chrome onu durdurur; talep bu yüzden bellekte değil
// chrome.storage.session içinde tutulur.
// { ay, yil, hypTabId, sinaTabId, yeniTab, zaman }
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
      birimMap: msg.birimMap || {}, guncelleme: msg.guncelleme || new Date().toISOString(), ay, yil,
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
    const key = `otizmVeri_${yil}_${String(ay + 1).padStart(2, '0')}`;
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
        const _norm = s => (String(s).replace(/\D/g, '').replace(/^0+/, '') || String(s));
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
        const hedefler = cozulenBirimNo ? veri.birimMap[cozulenBirimNo] : null;
        if (!hedefler) { sendResponse({ ok: false }); return; }
        const hesap = hedefHesapla(hedefler, istenenAy, istenenYil);
        // Otizm verisini chrome.storage.local'dan oku (SINA scrape'ten gelir)
        const otizmKey = `otizmVeri_${istenenYil}_${String(istenenAy + 1).padStart(2, '0')}`;
        const otizmRaw = (await chrome.storage.local.get(otizmKey))[otizmKey] || null;
        // Görevlendirme: birime özel otizm. otizmRaw.birimler { bNo:{...} }
        // varsa istenen birimNo'nun verisini seç (baştaki 0'lara duyarsız);
        // bulunamazsa aggregate'e düş. Şekil {hedef,yapilan} korunur →
        // hyp-content.js değişmeden çalışır.
        let otizmVeri = otizmRaw;
        if (otizmRaw && otizmRaw.birimler && birimNo) {
          const norm = s => (String(s).replace(/^0+/, '') || '0');
          const bm = otizmRaw.birimler;
          let hit = bm[birimNo] || bm[norm(birimNo)];
          if (!hit) {
            const e = Object.entries(bm).find(([k]) => norm(k) === norm(birimNo));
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
          sinaAy:  veri.ay  !== undefined ? veri.ay  : istenenAy,
          sinaYil: veri.yil !== undefined ? veri.yil : istenenYil,
          otizm: otizmVeri,
          birimNo: cozulenBirimNo,           // panel başlığı (HYP oturumu kapalıyken)
        });
      }).catch(() => sendResponse({ ok: false }));
    return true;
  }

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

  // ── SINA alarm saatini güncelle ───────────────────────────
  case 'SINA_ALARM_YENILE':
    if (typeof msg.saat === 'number') alarmKur(msg.saat); // aynı adlı alarmın yerine geçer
    return false;

  // ── HYP sekmesine git (varsa aktive et, yoksa yeni aç) ───
  case 'HYP_SEKME_AC':
    chrome.tabs.query({ url: '*://hyp.saglik.gov.tr/*' }, (tabs) => {
      if (tabs.length > 0) {
        chrome.tabs.update(tabs[0].id, { active: true });
      } else {
        chrome.tabs.create({ url: 'https://hyp.saglik.gov.tr', active: true });
      }
    });
    return false;

  // ── Ayarlar sayfasını aç ──────────────────────────────────
  case 'AYARLAR_AC':
    chrome.tabs.create({ url: chrome.runtime.getURL('src/settings.html') });
    return false;

  // ── HYP → "Hedefleri çek": SINA sekmesi aç/bul, scrape başlat ──
  case 'SINA_HEDEF_CEK': {
    const hedefAy  = msg.ay;
    const hedefYil = msg.yil;
    const hypTabId = _sender?.tab?.id;
    (async () => {
      const talep = { ay: hedefAy, yil: hedefYil, hypTabId };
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
      .then(t => sendResponse(t && _sender?.tab?.id === t.sinaTabId ? { ay: t.ay, yil: t.yil } : null))
      .catch(() => sendResponse(null));
    return true;

  // ── SINA veri çekme tamamlandı → HYP sekmesine dön ───────
  case 'SINA_HARICI_TAMAM':
    talepOku()
      .then(async (talep) => {
        await talepKapat();
        if (talep?.hypTabId) chrome.tabs.update(talep.hypTabId, { active: true });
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
