// settings.js — Ayarlar sayfası mantığı

// Eşik tablosu — sıra + tür anahtarı (hyp-content.js anahtarlarıyla BİREBİR
// aynı olmalı). Salt görsel: rozet "Kalan min.(%X)" + kart rengi.
const ESIK_TURLER = [
  'HİPERTANSİYON TARAMASI',
  'HİPERTANSİYON İZLEM',
  'DİYABET TARAMASI',
  'DİYABET İZLEMİ',
  'KVR TARAMASI',
  'KVR İZLEMİ',
  'OBEZİTE TARAMASI',
  'OBEZİTE İZLEMİ',
  'YAŞLI SAĞLIĞI İZLEMİ',
  'KORONERARTER İZLEMİ',
  'İNME İZLEMİ',
  'KRONİK BOBREK İZLEMİ',
  'KOAH İZLEMİ',
  'ASTIM İZLEMİ',
  'OTİZM TARAMASI',
  'KANSER KOLOREKTAL TARAMASI',
  'KANSER MAMOGRAFİ TARAMASI',
  'KANSER SERVİKS TARAMASI',
];

const VARSAYILAN_ESIKLER = {
  'HİPERTANSİYON TARAMASI':     { alt: 70, ust: 90 },
  'HİPERTANSİYON İZLEM':        { alt: 50, ust: 90 },
  'DİYABET TARAMASI':           { alt: 70, ust: 90 },
  'DİYABET İZLEMİ':             { alt: 50, ust: 90 },
  'KVR TARAMASI':               { alt: 70, ust: 90 },
  'KVR İZLEMİ':                 { alt: 50, ust: 90 },
  'OBEZİTE TARAMASI':           { alt: 70, ust: 90 },
  'OBEZİTE İZLEMİ':             { alt: 50, ust: 90 },
  'YAŞLI SAĞLIĞI İZLEMİ':       { alt: 50, ust: 90 },
  'KORONERARTER İZLEMİ':        { alt: 40, ust: 85 },
  'İNME İZLEMİ':                { alt: 40, ust: 85 },
  'KRONİK BOBREK İZLEMİ':       { alt: 40, ust: 85 },
  'KOAH İZLEMİ':                { alt: 40, ust: 85 },
  'ASTIM İZLEMİ':               { alt: 40, ust: 85 },
  'OTİZM TARAMASI':             { alt: 40, ust: 90 },
  'KANSER KOLOREKTAL TARAMASI': { alt: 50, ust: 90 },
  'KANSER MAMOGRAFİ TARAMASI':  { alt: 40, ust: 90 },
  'KANSER SERVİKS TARAMASI':    { alt: 50, ust: 90 },
};
const VARSAYILAN_OZET_ESIK = asmTT.VARSAYILAN_OZET;

// Sayfada görünen ad
const ESIK_ADLARI = {
  'HİPERTANSİYON TARAMASI':     'Hipertansiyon taraması',
  'HİPERTANSİYON İZLEM':        'Hipertansiyon izlemi',
  'DİYABET TARAMASI':           'Diyabet taraması',
  'DİYABET İZLEMİ':             'Diyabet izlemi',
  'KVR TARAMASI':               'Kardiyovasküler taraması',
  'KVR İZLEMİ':                 'Kardiyovasküler izlemi',
  'OBEZİTE TARAMASI':           'Obezite taraması',
  'OBEZİTE İZLEMİ':             'Obezite izlemi',
  'YAŞLI SAĞLIĞI İZLEMİ':       'Yaşlı sağlığı izlemi',
  'KORONERARTER İZLEMİ':        'Koroner arter izlemi',
  'İNME İZLEMİ':                'İnme izlemi',
  'KRONİK BOBREK İZLEMİ':       'Kronik böbrek izlemi',
  'KOAH İZLEMİ':                'KOAH izlemi',
  'ASTIM İZLEMİ':               'Astım izlemi',
  'OTİZM TARAMASI':             'Otizm taraması',
  'KANSER KOLOREKTAL TARAMASI': 'Kolorektal taraması',
  'KANSER MAMOGRAFİ TARAMASI':  'Mamografi taraması',
  'KANSER SERVİKS TARAMASI':    'Serviks taraması',
};
const _esikEtiket = (k) => ESIK_ADLARI[k] || k;
// Form id'lerinde Türkçe/■ boşluk sorun olmasın diye indeks bazlı id
const _esikId = (i, k) => `esik-${i}-${k}`; // k = 'alt' | 'ust'

const VARSAYILAN = {
  panelAcik:          true,
  panelGenislik:      360,
  sinaKesinGun:       8,   // SINA verisi sonraki ayın bu gününde kesinleşir (1–10)
  sinaPanelAcik:      true,
  sinaPanelGenislik:  300,
  sinaSaati:          750, // gece yarısından dakika (12:30 öntanımlı)
  esikler:  JSON.parse(JSON.stringify(VARSAYILAN_ESIKLER)),
  ozetEsik: { ...VARSAYILAN_OZET_ESIK },
  ttEsik:   { ...asmTT.VARSAYILAN },
};

function ayarlariYukle(cb) {
  chrome.storage.local.get('hypAyarlar', (r) => {
    cb(Object.assign({}, VARSAYILAN, r.hypAyarlar || {}));
  });
}

function ayarlariKaydet(ayarlar, cb) {
  chrome.storage.local.set({ hypAyarlar: ayarlar }, cb);
}

// ── Forma yükle ──────────────────────────────────────────────

function formaUygula(a) {
  document.getElementById('panel-acik').checked              = a.panelAcik;
  document.getElementById('panel-genislik').value            = a.panelGenislik;
  surguGoster('panel-genislik');
  document.getElementById('sina-kesin-gun').value            = a.sinaKesinGun;
  document.getElementById('sina-panel-acik').checked         = a.sinaPanelAcik;
  document.getElementById('sina-panel-genislik').value       = a.sinaPanelGenislik;
  surguGoster('sina-panel-genislik');
  // sinaSaati "gece yarısından dakika" (HH*60+MM). Seçenek listesinde olmayan
  // değer geldiyse (bozuk storage / manuel müdahale) öntanımlıya (12:30=750) düş.
  {
    const GECERLI = ['510','570','630','690','750'];
    let sv = String(a.sinaSaati);
    if (GECERLI.indexOf(sv) === -1) sv = '750';
    document.getElementById('sina-saati').value = sv;
  }
  esikleriUygula(a.esikler, a.ozetEsik, a.ttEsik);
}

// ── Panel genişliği sürgüsü ───────────────────────────────────
function surguGoster(id) {
  const el = document.getElementById(id);
  document.getElementById(`${id}-val`).textContent = `${el.value}px`;
  el.style.setProperty('--dolu', `${(el.value - el.min) / (el.max - el.min) * 100}%`);
}

// ── Hedef sınırları: satırları bir kez oluştur, sonra yalnız değer yaz ──
const _esikSatiri = (ad, altId, ustId, ek = { min: 0, max: 100, step: 1 }) => `
  <div class="esik-satir">
    <span class="esik-ad">${ad}</span>
    <span class="esik-cubuk"></span>
    <input type="number" class="esik-input" id="${altId}" min="${ek.min}" max="${ek.max}" step="${ek.step}" aria-label="${ad}, alt sınır">
    <input type="number" class="esik-input" id="${ustId}" min="${ek.min}" max="${ek.max}" step="${ek.step}" placeholder="${ek.bos || ''}" aria-label="${ad}, üst sınır">
  </div>`;

function esikSatirlariniOlustur() {
  document.getElementById('esik-ozet').innerHTML =
    _esikSatiri('KHT', 'ozet-kht-mavi', 'ozet-kht-yesil') +
    _esikSatiri('HYP', 'ozet-hyp-mavi', 'ozet-hyp-yesil') +
    _esikSatiri('TT hedef aralığı', 'tt-alt', 'tt-ust', { min: 0.9, max: 1.5, step: 0.01, bos: 'en çok' });
  const grup = (taramaMi) => ESIK_TURLER
    .map((k, i) => (k.endsWith('TARAMASI') === taramaMi ? _esikSatiri(_esikEtiket(k), _esikId(i, 'alt'), _esikId(i, 'ust')) : ''))
    .join('');
  document.getElementById('esik-tarama').innerHTML = grup(true);
  document.getElementById('esik-izlem').innerHTML  = grup(false);
  document.querySelectorAll('.esik-satir').forEach((satir) => satir.addEventListener('input', () => cubukBoya(satir)));
}

// Çubuk: alt sınıra kadar kırmızı, üst sınıra kadar mavi, sonrası yeşil
function cubukBoya(satir) {
  const [alt, ust] = satir.querySelectorAll('input');
  const yer = (deger) => Math.min(100, Math.max(0, (deger - alt.min) / (alt.max - alt.min) * 100));
  const a = yer(alt.value);
  const u = ust.value === '' ? 96 : yer(ust.value); // boş TT üst sınırı: birimin en yüksek TT'si, çubuğun sonu
  const cubuk = satir.querySelector('.esik-cubuk');
  cubuk.style.setProperty('--alt', `${a}%`);
  cubuk.style.setProperty('--ust', `${Math.max(a, u)}%`);
}

function esikleriUygula(esikler = {}, ozet = {}, ttEsik = {}) {
  const yaz = (id, deger) => { document.getElementById(id).value = deger; };
  ESIK_TURLER.forEach((k, i) => {
    const e = esikler[k] || VARSAYILAN_ESIKLER[k];
    yaz(_esikId(i, 'alt'), Number(e.alt));
    yaz(_esikId(i, 'ust'), Number(e.ust));
  });
  const oe = { ...VARSAYILAN_OZET_ESIK, ...ozet };
  yaz('ozet-hyp-yesil', oe.hypYesil);
  yaz('ozet-hyp-mavi',  oe.hypMavi);
  yaz('ozet-kht-yesil', oe.khtYesil);
  yaz('ozet-kht-mavi',  oe.khtMavi);
  const { alt, ust } = { ...asmTT.VARSAYILAN, ...ttEsik };
  yaz('tt-alt', alt);
  yaz('tt-ust', ust ?? '');
  document.querySelectorAll('.esik-satir').forEach(cubukBoya);
}

// ── Formdan oku ──────────────────────────────────────────────

function formadanOku() {
  return {
    panelAcik:          document.getElementById('panel-acik').checked,
    panelGenislik:      parseInt(document.getElementById('panel-genislik').value, 10),
    sinaKesinGun:       parseInt(document.getElementById('sina-kesin-gun').value, 10),
    sinaPanelAcik:      document.getElementById('sina-panel-acik').checked,
    sinaPanelGenislik:  parseInt(document.getElementById('sina-panel-genislik').value, 10),
    sinaSaati:          parseInt(document.getElementById('sina-saati').value, 10),
    esikler:            esikTablosundanOku(),
    ozetEsik: {
      hypYesil: parseInt(document.getElementById('ozet-hyp-yesil').value, 10),
      hypMavi:  parseInt(document.getElementById('ozet-hyp-mavi').value, 10),
      khtYesil: parseInt(document.getElementById('ozet-kht-yesil').value, 10),
      khtMavi:  parseInt(document.getElementById('ozet-kht-mavi').value, 10),
    },
    ttEsik: {
      alt: parseFloat(document.getElementById('tt-alt').value),
      ust: document.getElementById('tt-ust').value === '' ? null : parseFloat(document.getElementById('tt-ust').value),
    },
  };
}

// Eşik tablosundaki tüm satırları { tür: {alt,ust} } olarak oku
function esikTablosundanOku() {
  const out = {};
  ESIK_TURLER.forEach((k, i) => {
    const altEl = document.getElementById(_esikId(i, 'alt'));
    const ustEl = document.getElementById(_esikId(i, 'ust'));
    if (!altEl || !ustEl) return;
    out[k] = {
      alt: parseInt(altEl.value, 10),
      ust: parseInt(ustEl.value, 10),
    };
  });
  return out;
}

// ── Bildirim ─────────────────────────────────────────────────

let _bildirimSuresi;
function bildirimGoster(mesaj, renk) {
  const el = document.getElementById('bildirim');
  el.textContent = mesaj;
  // Renk varyantı — inline style yerine CSS class ile uygulanır (CSP uyumlu)
  el.classList.remove('bildirim-hata', 'bildirim-uyari');
  if (renk === '#e74c3c')      el.classList.add('bildirim-hata');
  else if (renk === '#e67e22') el.classList.add('bildirim-uyari');
  // renk yoksa veya tanınmıyorsa varsayılan yeşil (#27ae60) CSS'ten gelir
  el.classList.add('goster');
  clearTimeout(_bildirimSuresi); // sürüm yazısı bildirim bitince geri gelir
  _bildirimSuresi = setTimeout(() => el.classList.remove('goster'), 2200);
}

// ── SINA bilgileri ────────────────────────────────────────────

function sinaBilgisiYukle() {
  chrome.runtime.sendMessage({ type: 'GET_SINA_AYLAR', birimNo: '' }, (resp) => {
    const aylar = resp?.aylar || [];
    document.getElementById('sina-ay-sayisi').textContent =
      aylar.length > 0 ? `${aylar.length} ay` : 'Veri yok';

    if (aylar.length > 0) {
      const son = aylar[0]; // liste yeniden eskiye sıralı
      document.getElementById('son-sina-guncelleme').textContent =
        son.etiket || '—';
    }
  });
}

// ── Versiyon ─────────────────────────────────────────────────

function versiyonuGoster() {
  const manifest = chrome.runtime.getManifest();
  document.getElementById('versiyon-metin').textContent = `v${manifest.version}`;
}

// ── Alarm yeniden planla ──────────────────────────────────────

function alarmiYenile(sinaSaati) {
  chrome.runtime.sendMessage({ type: 'SINA_ALARM_YENILE', saat: sinaSaati });
}

// ── Başlat ───────────────────────────────────────────────────

esikSatirlariniOlustur();
versiyonuGoster();
sinaBilgisiYukle();

ayarlariYukle((a) => {
  formaUygula(a);
});

// Range canlı güncelle
for (const id of ['panel-genislik', 'sina-panel-genislik'])
  document.getElementById(id).addEventListener('input', () => surguGoster(id));

// HYP sekmesine geç (açık değilse yeni aç) ve maaş simülasyonu
document.getElementById('btn-hyp-git').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'HYP_SEKME_AC' }));
document.getElementById('btn-maas').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'MAAS_AC' }));

// Kaydet
document.getElementById('btn-kaydet').addEventListener('click', () => {
  const yeni = formadanOku();
  // Eşik doğrulama: her tür 0..100, alt < üst
  for (const k of ESIK_TURLER) {
    const e = yeni.esikler[k];
    if (!e || isNaN(e.alt) || isNaN(e.ust) ||
        e.alt < 0 || e.ust > 100 || e.alt >= e.ust) {
      bildirimGoster(`"${_esikEtiket(k)}" eşiği geçersiz — alt < üst, 0–100 olmalı`, '#e74c3c');
      return;
    }
  }
  const oz = yeni.ozetEsik;
  if ([oz.hypYesil, oz.hypMavi, oz.khtYesil, oz.khtMavi].some(v => isNaN(v) || v < 0 || v > 100) ||
      oz.hypMavi >= oz.hypYesil || oz.khtMavi >= oz.khtYesil) {
    bildirimGoster('Özet eşikleri geçersiz — alt < üst, 0–100 olmalı', '#e74c3c');
    return;
  }
  const { alt, ust } = yeni.ttEsik;
  if (!(alt >= 0.9 && alt <= 1.5) || (ust !== null && !(ust > alt && ust <= 1.5))) {
    bildirimGoster('TT hedef aralığı geçersiz: min. < maks., 0,90–1,50 olmalı', '#e74c3c');
    return;
  }
  ayarlariKaydet(yeni, () => {
    alarmiYenile(yeni.sinaSaati);
    bildirimGoster('✓ Ayarlar kaydedildi');
  });
});

// Yerel tarama/izlem verilerini sil (SINA hedef/devreden + HYP yapılan +
// Otizm cache). Ayarlar korunur.
document.getElementById('btn-sina-sil').addEventListener('click', () => {
  if (!confirm('Kayıtlı tüm yerel tarama/izlem verileri silinecek. Bu işlem geri alınamaz. Devam edilsin mi?')) return;
  chrome.runtime.sendMessage({ type: 'VERILERI_SIL' }, (resp) => {
    if (resp?.ok) {
      sinaBilgisiYukle();
      bildirimGoster('✓ Yerel veriler silindi', '#e67e22');
    } else {
      bildirimGoster('Silme başarısız', '#e74c3c');
    }
  });
});

// Sıfırla
document.getElementById('btn-sifirla').addEventListener('click', () => {
  formaUygula(VARSAYILAN);
  ayarlariKaydet(VARSAYILAN, () => {
    alarmiYenile(VARSAYILAN.sinaSaati);
    bildirimGoster('Ayarlar sıfırlandı', '#e67e22');
  });
});
