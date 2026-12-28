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
const VARSAYILAN_OZET_ESIK = { hypYesil: 80, hypMavi: 50, khtYesil: 90, khtMavi: 70 };

// Görünen kısa etiket (uzun "KANSER ..." → kısalt)
function _esikEtiket(k) {
  return k
    .replace('KANSER KOLOREKTAL TARAMASI', 'KOLOREKTAL TARAMASI')
    .replace('KANSER MAMOGRAFİ TARAMASI',  'MAMOGRAFİ TARAMASI')
    .replace('KANSER SERVİKS TARAMASI',    'SERVİKS TARAMASI');
}
// Form id'lerinde Türkçe/■ boşluk sorun olmasın diye indeks bazlı id
const _esikId = (i, k) => `esik-${i}-${k}`; // k = 'alt' | 'ust'

const VARSAYILAN = {
  panelAcik:          true,
  panelGenislik:      360,
  sinaPanelAcik:      true,
  sinaPanelGenislik:  300,
  sinaSaati:          750, // gece yarısından dakika (12:30 öntanımlı)
  esikler:  JSON.parse(JSON.stringify(VARSAYILAN_ESIKLER)),
  ozetEsik: { ...VARSAYILAN_OZET_ESIK },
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
  document.getElementById('panel-genislik-val').textContent  = a.panelGenislik + 'px';
  document.getElementById('sina-panel-acik').checked         = a.sinaPanelAcik;
  document.getElementById('sina-panel-genislik').value       = a.sinaPanelGenislik;
  document.getElementById('sina-panel-genislik-val').textContent = a.sinaPanelGenislik + 'px';
  // sinaSaati "gece yarısından dakika" (HH*60+MM). Seçenek listesinde olmayan
  // değer geldiyse (bozuk storage / manuel müdahale) öntanımlıya (12:30=750) düş.
  {
    const GECERLI = ['510','570','630','690','750'];
    let sv = String(a.sinaSaati);
    if (GECERLI.indexOf(sv) === -1) sv = '750';
    document.getElementById('sina-saati').value = sv;
  }
  esikTablosunuUygula(a.esikler || {}, a.ozetEsik || {});
}

// ── Eşik tablosu: DOM oluştur + değerleri yaz ────────────────
function esikTablosunuUygula(esikler, ozet) {
  const tablo = document.getElementById('esik-tablo');
  if (tablo) {
    tablo.innerHTML = ESIK_TURLER.map((k, i) => {
      const e   = esikler[k] || VARSAYILAN_ESIKLER[k] || { alt: 70, ust: 90 };
      const alt = Number(e.alt), ust = Number(e.ust);
      return `<div class="esik-satir">
        <span class="esik-ad">${_esikEtiket(k)}</span>
        <input type="number" class="num-input esik-input" id="${_esikId(i,'alt')}" min="0" max="99"  value="${alt}">
        <input type="number" class="num-input esik-input" id="${_esikId(i,'ust')}" min="1" max="100" value="${ust}">
      </div>`;
    }).join('');
  }
  const oe = Object.assign({}, VARSAYILAN_OZET_ESIK, ozet || {});
  document.getElementById('ozet-hyp-yesil').value = oe.hypYesil;
  document.getElementById('ozet-hyp-mavi').value  = oe.hypMavi;
  document.getElementById('ozet-kht-yesil').value = oe.khtYesil;
  document.getElementById('ozet-kht-mavi').value  = oe.khtMavi;
}

// ── Formdan oku ──────────────────────────────────────────────

function formadanOku() {
  return {
    panelAcik:          document.getElementById('panel-acik').checked,
    panelGenislik:      parseInt(document.getElementById('panel-genislik').value, 10),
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

function bildirimGoster(mesaj, renk) {
  const el = document.getElementById('bildirim');
  el.textContent = mesaj;
  // Renk varyantı — inline style yerine CSS class ile uygulanır (CSP uyumlu)
  el.classList.remove('bildirim-hata', 'bildirim-uyari', 'bildirim-bilgi');
  if (renk === '#e74c3c')      el.classList.add('bildirim-hata');
  else if (renk === '#e67e22') el.classList.add('bildirim-uyari');
  else if (renk === '#2980b9') el.classList.add('bildirim-bilgi');
  // renk yoksa veya tanınmıyorsa varsayılan yeşil (#27ae60) CSS'ten gelir
  el.classList.add('goster');
  setTimeout(() => el.classList.remove('goster'), 2200);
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

versiyonuGoster();
sinaBilgisiYukle();

ayarlariYukle((a) => {
  formaUygula(a);
});

// Range canlı güncelle
document.getElementById('panel-genislik').addEventListener('input', (e) => {
  document.getElementById('panel-genislik-val').textContent = e.target.value + 'px';
});
document.getElementById('sina-panel-genislik').addEventListener('input', (e) => {
  document.getElementById('sina-panel-genislik-val').textContent = e.target.value + 'px';
});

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
    bildirimGoster('Özet eşikleri geçersiz — mavi < yeşil, 0–100 olmalı', '#e74c3c');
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
