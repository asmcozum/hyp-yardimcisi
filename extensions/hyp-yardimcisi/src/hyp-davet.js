// ============================================================
// asm-davet.js — HYP Muayeneye Davet Paneli (salt-okunur)
// Panel yalnızca filtreye uyan hasta sayısını okur/gösterir.
// Sentetik etkileşim ve toplu gönderim akışı kaldırıldı.
// ============================================================
(function () {
  'use strict';

  const BEKLE = (ms) => new Promise(r => setTimeout(r, ms));

  let _davetAktif    = false;
  let _bodyObs       = null;

  let _toplamHasta    = 0; // filtreye uyan hasta sayısı (salt-okuma ile hesaplanır)
  let _smsSinir       = 0; // 0 = Tümü; bu sayıda bildirimden sonra gönderim durur
  let _pinnedBoxes    = []; // [{el, parent, nextSib}] — panel kapanınca geri yüklenir
  let _sayimDebounce  = null; // dropdown label değişimi sonrası debounce
  let _filtreObservers = []; // _filtreGozlemBaslat observer'ları — geriYukle'de disconnect edilir

  // ── Gönderim akışı (kullanıcı-tetikli, GERÇEK tuş taşıma; sentetik tık YOK) ──
  // Her hasta: isim → davet → bildirim → sonuç → sıradaki. Her adımda sayfanın
  // GERÇEK tuşu slota taşınır, kullanıcı basar (isTrusted=true), tuş yerine döner.
  let _gonderimDurum = 'kapali'; // kapali|isim|davet-bekle|davet|bildirim-bekle|bildirim|sonuc|sayfa|sayfa-bekle|bitti
  let _gonderimIndex = 0;        // mevcut sayfadaki hasta index
  let _gonderimPin   = null;     // {el,parent,nextSib} — slota taşınan aktif gerçek eleman
  let _gonderimAktifIsim = '';   // o an işlenen hasta adı (log satırları için)
  let _sGonderilen = 0, _sBasarisiz = 0, _sAtlanan = 0;

  // ── Toplam hasta sayısı: HYP'nin "Toplam: N hasta" yazısından okunur ──
  // HYP bu yazıyı filtre uygulandıkça kendisi günceller. Okunamazsa null.
  function _toplamOku() {
    const m = document.querySelector('.patient-count')?.textContent.match(/Toplam\s*:\s*([\d.]+)/i);
    return m ? parseInt(m[1].replace(/\./g, ''), 10) : null;
  }

  // ── Hedef sayı — ilerleme etiketi filtreye uyan toplam listeyi gösterir ─
  function _hedefSayi() {
    return _toplamHasta;
  }

  // ── İlerleme etiketini (0/X) ve çubuğu güncelle ───────────
  // İşlenen / hedef (SMS sınırı seçiliyse sınır, değilse toplam).
  function ilerlemeGuncelle() {
    const text = document.getElementById('asm-davet-ilerleme-text');
    const bar  = document.getElementById('asm-davet-progress-dolu');
    const h    = _hedefSayi();
    const islenen = _sGonderilen + _sBasarisiz + _sAtlanan; // gönderim akışında işlenen
    if (text) text.textContent = `${islenen} / ${h > 0 ? h : '—'}`;
    if (bar)  bar.style.width  = (h > 0 ? Math.min(100, Math.round(islenen / h * 100)) : 0) + '%';
  }

  // Geriye dönük uyumluluk için alias — çağrı yerleri korunur.
  function ilerlemeBaslangicGuncelle() { ilerlemeGuncelle(); }

  // ── HYP filtre kutusu bul (başlık metnine göre) ───────────
  function filterBoxBul(metin) {
    for (const fb of document.querySelectorAll('.filter-box')) {
      const title = fb.querySelector('.filter-title')?.textContent || '';
      if (title.toLowerCase().includes(metin.toLowerCase())) return fb;
    }
    return null;
  }

  // ── Orijinal HYP filtre kutularını panele taşı (pin) ────────
  // DOM node'u fiziksel olarak taşır → Angular event listener'ları sağlam kalır.
  // Gerçek filter-title değerleri DOM'dan okundu: "Hastalık:" ve "Takip tipi:"
  function filterKutulariniPinle() {
    const filtrelerDiv = document.getElementById('asm-davet-filtreler');
    if (!filtrelerDiv) return;

    // Önceki pini geri yükle (panel yeniden açıldıysa)
    filterKutulariniGeriYukle();
    filtrelerDiv.innerHTML = '';

    // Gerçek DOM title'larına göre bul: "Hastalık:" ve "Takip tipi:"
    const hastalikBox = filterBoxBul('Hastalık');
    const takipBox    = filterBoxBul('Takip') || filterBoxBul('Tarama');

    for (const box of [hastalikBox, takipBox]) {
      if (!box) continue;
      _pinnedBoxes.push({ el: box, parent: box.parentElement, nextSib: box.nextSibling });
      filtrelerDiv.appendChild(box); // fiziksel taşıma — Angular sağlam kalır
    }

    // SMS Maks. satırı dinamik ekle
    const sinirSatir = document.createElement('div');
    sinirSatir.className = 'hdf-satir';
    sinirSatir.innerHTML = `
      <label>SMS Sayısı:</label>
      <select id="hd-sms-sinir">
        <option value="0">Tümü</option>
        <option value="50">50</option>
        <option value="100">100</option>
        <option value="200">200</option>
        <option value="400">400</option>
        <option value="600">600</option>
        <option value="1200">1200</option>
      </select>`;
    filtrelerDiv.appendChild(sinirSatir);
    document.getElementById('hd-sms-sinir').addEventListener('change', () => {
      _smsSinir = parseInt(document.getElementById('hd-sms-sinir').value) || 0;
      ilerlemeGuncelle();
    });

    // SMS select stilini p-select computed stiliyle eşleştir
    _selectStilEsle();

    // Pinlenen kutuların dropdown label'larını izle → seçim değişince say
    _filtreGozlemBaslat();
  }

  // ── SMS için özel dropdown (custom) ─────────────────────────
  // Chrome/Windows native select → seçili arkaplan ve hover renkleri OS kilitli,
  // CSS ile değiştirilemiyor. Çözüm: native select'i gizle, tam özel dropdown yaz.
  // HYP tema renkleri stylesheet'ten okundu:
  //   highlight  → rgb(82,110,178) / #fff
  //   hover      → rgb(247,247,249) / rgb(29,30,31)
  function _selectStilEsle() {
    const uidd = document.querySelector('#asm-davet-filtreler .p-select');
    const sel  = document.getElementById('hd-sms-sinir');
    if (!uidd || !sel || document.getElementById('hd-sms-custom-dd')) return;

    // Computed stil — border ve yazı referansı
    const cs  = getComputedStyle(uidd);
    const lbl = uidd.querySelector('.p-select-label');
    const lcs = lbl ? getComputedStyle(lbl) : null;
    const borderW = cs.borderTopWidth  || '0.8px';
    const borderS = cs.borderTopStyle  || 'solid';
    const borderC = cs.borderTopColor  || 'rgb(204,204,204)';
    const radius  = cs.borderRadius    || '4px';
    const fgColor = lcs?.color         || 'rgb(73,80,87)';
    const fSize   = lcs?.fontSize      || '12px';
    const fFamily = lcs?.fontFamily    || 'inherit';
    const vPad    = lcs?.paddingTop    || '4px';
    const ddH     = uidd.offsetHeight  || 28;

    // HYP PrimeNG tema renkleri (stylesheet analizi ile doğrulandı)
    const hlBg    = 'rgb(82,110,178)';
    const hlColor = 'rgb(255,255,255)';
    const hvBg    = 'rgb(247,247,249)';
    const hvColor = 'rgb(29,30,31)';

    // Native select'i gizle — değer kaynağı olarak korunur
    sel.style.display = 'none';

    // Seçenek listesini native select'ten al
    const opts = [...sel.options].map(o => ({ value: o.value, text: o.text.trim() }));

    // Özel dropdown elemanı
    const dd = document.createElement('div');
    dd.id = 'hd-sms-custom-dd';
    sel.parentNode.insertBefore(dd, sel);

    dd.innerHTML = `
      <div id="hd-sms-trigger">
        <span id="hd-sms-lbl">${opts.find(o => o.value === sel.value)?.text || opts[0].text}</span>
      </div>
      <div id="hd-sms-panel">
        <ul id="hd-sms-list">
          ${opts.map(o => `<li data-value="${o.value}" class="${o.value === sel.value ? 'hd-hl' : ''}">${o.text}</li>`).join('')}
        </ul>
      </div>`;

    const trigger = dd.querySelector('#hd-sms-trigger');
    const panel   = dd.querySelector('#hd-sms-panel');
    const list    = dd.querySelector('#hd-sms-list');
    const lblEl   = dd.querySelector('#hd-sms-lbl');

    // Aç / kapat
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const acik = panel.style.display !== 'none';
      panel.style.display = acik ? 'none' : 'block';
      trigger.classList.toggle('hd-open', !acik);
    });

    // Seçim
    list.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-value]');
      if (!li || li.classList.contains('hd-hidden')) return;
      sel.value = li.dataset.value;
      // Native select değerini doğrudan senkronize et (sentetik olay yok).
      _smsSinir = parseInt(sel.value) || 0;
      ilerlemeGuncelle();
      list.querySelectorAll('li').forEach(l => l.classList.remove('hd-hl'));
      li.classList.add('hd-hl');
      lblEl.textContent = li.textContent.trim();
      panel.style.display = 'none';
      trigger.classList.remove('hd-open');
      // Tümü dışı seçilince trigger arkaplanı #fbeded (hyp-filtered-dropdown stili)
      trigger.classList.toggle('hd-filtered', li.dataset.value !== '0');
    });

    // Dışarı tıklanınca kapat
    const _kapat = () => { panel.style.display = 'none'; trigger.classList.remove('hd-open'); };
    document.addEventListener('click', _kapat);
    dd._kapat = _kapat; // geriYukle'de temizlenir
    dd.addEventListener('click', e => e.stopPropagation());

    // Stil enjeksiyonu
    document.getElementById('_hd-sms-stil')?.remove();
    const tag = document.createElement('style');
    tag.id = '_hd-sms-stil';
    tag.textContent = `
      #hd-sms-custom-dd {
        flex: 1; min-width: 0; position: relative;
        font-size: ${fSize}; font-family: ${fFamily};
      }
      #hd-sms-trigger {
        display: flex; align-items: center; justify-content: space-between;
        border: ${borderW} ${borderS} ${borderC};
        border-radius: ${radius};
        min-height: ${ddH}px; box-sizing: border-box;
        background: #fff; padding: ${vPad} 8px;
        color: ${fgColor}; cursor: pointer; user-select: none;
        transition: border-color .15s, box-shadow .15s;
      }
      #hd-sms-trigger::after {
        content: ''; display: inline-block; flex-shrink: 0;
        width: 10px; height: 6px; margin-left: 6px;
        background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath fill='%23888' d='M0 0l5 6 5-6z'/%3E%3C/svg%3E") no-repeat center;
        transition: transform .15s;
      }
      #hd-sms-trigger.hd-open::after { transform: rotate(180deg); }
      #hd-sms-trigger:hover:not(.hd-open) { border-color: #7a90bb; }
      #hd-sms-trigger.hd-open {
        border-color: #2c4a8c;
        box-shadow: 0 0 0 0.13em rgba(44,74,140,0.25);
      }
      /* Tümü dışı seçilince trigger arkaplanı — .hyp-filtered-dropdown ile aynı */
      #hd-sms-trigger.hd-filtered { background: #fbeded !important; }
      #hd-sms-panel {
        display: none; position: absolute;
        top: calc(100% + 2px); left: 0; right: 0;
        background: #fff; border: 1px solid ${borderC};
        border-radius: ${radius}; z-index: 10000;
        box-shadow: 0 3px 6px rgba(0,0,0,0.16);
        padding: 0.357em 0;
      }
      #hd-sms-list { list-style: none; margin: 0; padding: 0; }
      #hd-sms-list li {
		margin: 0;
        padding: 8px 20px; cursor: pointer;
        color: ${fgColor}; font-size: ${fSize};
        transition: background .1s, color .1s;
		line-height: 1;
      }
      #hd-sms-list li.hd-hidden { display: none !important; }
      #hd-sms-list li:hover:not(.hd-hl) { background: ${hvBg}; color: ${hvColor}; }
      #hd-sms-list li.hd-hl  { background: ${hlBg}; color: ${hlColor}; }
    `;
    document.head.appendChild(tag);
  }

  // ── Pinlenen kutuları orijinal konumuna geri yükle ────────
  // Ters sırada geri yükle: takipBox önce döner → hastalikBox'ın nextSib'i
  // (takipBox) parent'ta olur → insertBefore doğru çalışır.
  function filterKutulariniGeriYukle() {
    // Observer'ları disconnect et — panel kapalıyken dropdown değişimi sayımı tetiklemesin
    for (const obs of _filtreObservers) obs.disconnect();
    _filtreObservers = [];
    clearTimeout(_sayimDebounce);
    // Gönderim akışını sıfırla — taşınan gerçek eleman (isim/davet/bildirim/next) HYP'ye döner
    if (_gonderimDurum !== 'kapali') _gonderimDurdur();
    else _gonderimPinGeri();
    for (const { el, parent, nextSib } of [..._pinnedBoxes].reverse()) {
      try {
        if (nextSib && nextSib.parentElement === parent) {
          parent.insertBefore(el, nextSib);
        } else if (parent) {
          parent.appendChild(el);
        }
      } catch (e) {}
    }
    _pinnedBoxes = [];
    // Özel dropdown'ı temizle — click listener'ı document'tan kaldır
    const customDd = document.getElementById('hd-sms-custom-dd');
    if (customDd?._kapat) document.removeEventListener('click', customDd._kapat);
    customDd?.remove();
    // Dinamik SMS stil tag'ını temizle
    document.getElementById('_hd-sms-stil')?.remove();
  }

  // ── Hasta sayımı (tıklama gerekmez) ───────────────────────────
  // filterKutulariniPinle sonrası ve toplam yazısı değişince çağrılır.
  async function _sayimHazirla() {
    const panelEl = document.getElementById('asm-davet-panel');
    if (!panelEl?.classList.contains('goster')) return; // panel kapalıysa dur
    // Liste yüklenirken eski/eksik değer görünebilir: iki aynı okuma bekle
    let n = null, onceki = null;
    for (let i = 0; i < 20; i++) {
      await BEKLE(400);
      n = _toplamOku();
      if (n !== null && n === onceki) break;
      onceki = n;
    }
    if (!panelEl.classList.contains('goster')) return;
    if (n === null) {
      _toplamHasta = 0;
      smsSinirGuncelle(0);
      ilerlemeGuncelle();
      durumGuncelle('⚠️ Toplam hasta sayısı okunamadı.');
      return;
    }
    _toplamHasta = n;
    smsSinirGuncelle(n);
    ilerlemeGuncelle();
    durumGuncelle(n === 0 ? '⚠️ Seçilen filtreye uyan hasta bulunmamaktadır.' : `✅ Toplam ${n} hasta.`);
  }

  // ══ GÖNDERİM AKIŞI ══════════════════════════════════════════════
  // DİKKAT: offsetParent KULLANMA — position:fixed elemanlar (davet diyaloğu)
  // için her zaman null döner → görünür diyalog "kapalı" sanılırdı. rect + stil.
  const _gorunur = (el) => {
    if (!el) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // Görünür eleman gelene kadar bekle (poll, max timeout ms) — sentetik tık yok
  function _elemanBekle(selector, timeout, kok) {
    kok = kok || document;
    return new Promise((resolve) => {
      const bul = () => [...kok.querySelectorAll(selector)].filter(_gorunur)[0] || null;
      const ilk = bul();
      if (ilk) { resolve(ilk); return; }
      let t = 0;
      const iv = setInterval(() => {
        t += 120;
        const el = bul();
        if (el || t >= timeout) { clearInterval(iv); resolve(el); }
      }, 120);
    });
  }

  function _sayacGuncelle() {
    const g = document.getElementById('sayac-gonderilen');
    const b = document.getElementById('sayac-basarisiz');
    const a = document.getElementById('sayac-atlanan');
    if (g) g.textContent = _sGonderilen;
    if (b) b.textContent = _sBasarisiz;
    if (a) a.textContent = _sAtlanan;
    ilerlemeGuncelle(); // işlenen/toplam + çubuk
  }
  function _gonderimAdim(m) { const el = document.getElementById('asm-davet-gonderim-adim'); if (el) el.textContent = m || ''; }

  // Eski scriptteki gibi bildirim sonucunu karttaki log bölümüne yaz
  function _logEkle(mesaj, tur) {
    const log = document.getElementById('asm-davet-log');
    if (!log) return;
    if (log.dataset.temiz !== '1') { log.innerHTML = ''; log.dataset.temiz = '1'; } // ilk bilgi notunu temizle
    const renk = tur === 'basarili' ? '#1e8449' : tur === 'hata' ? '#c0392b' : tur === 'atlandi' ? '#8a8a8a' : '#555';
    const d = document.createElement('div');
    d.style.color = renk;
    d.textContent = mesaj;
    log.insertBefore(d, log.firstChild); // en yeni en üstte
  }

  // Gerçek DOM node'unu gönderim slotuna taşı (Angular listener node ile taşınır)
  function _gonderimSlotaTasi(el, etiket) {
    const slot = document.getElementById('asm-davet-gonderim-slot');
    if (!slot || !el) return false;
    _gonderimPinGeri();
    _gonderimPin = { el, parent: el.parentElement, nextSib: el.nextSibling };
    el.classList.add('asm-eylem');
    el.setAttribute('data-asm-etiket', etiket);
    slot.appendChild(el);
    return true;
  }
  function _gonderimPinGeri() {
    if (!_gonderimPin) return;
    const { el, parent, nextSib } = _gonderimPin;
    el.classList.remove('asm-eylem');
    el.removeAttribute('data-asm-etiket');
    try {
      if (nextSib && nextSib.parentElement === parent) parent.insertBefore(el, nextSib);
      else if (parent) parent.appendChild(el);
    } catch (e) {}
    _gonderimPin = null;
  }

  function _gonderimBaslat() {
    const panelEl = document.getElementById('asm-davet-panel');
    if (!panelEl?.classList.contains('goster')) return;
    _sGonderilen = 0; _sBasarisiz = 0; _sAtlanan = 0;
    _gonderimIndex = 0;
    const log = document.getElementById('asm-davet-log');
    if (log) { log.innerHTML = ''; log.dataset.temiz = '1'; } // log'u temizle
    _sayacGuncelle();
    _logEkle('▶ Gönderim başladı', 'info');
    const basla = document.getElementById('asm-davet-gonderim-basla');
    const akis  = document.getElementById('asm-davet-gonderim-akis');
    if (basla) basla.style.display = 'none';
    if (akis)  akis.style.display = 'block';
    _isimSlotaAl();
  }
  function _gonderimDurdur() {
    _gonderimPinGeri();
    _gonderimDurum = 'kapali';
    const basla = document.getElementById('asm-davet-gonderim-basla');
    const akis  = document.getElementById('asm-davet-gonderim-akis');
    if (akis)  akis.style.display = 'none';
    if (basla) basla.style.display = '';
    _gonderimAdim('');
    durumGuncelle('■ Gönderim durduruldu.');
  }

  // Adım 1: mevcut sayfadaki index'inci hastanın TÜM satırını (.list-item) slota al.
  // Tık handler'ı .list-item'da (test kanıtladı) → satırla birlikte taşınır, isme
  // tıklayınca kart açılır. (Sadece .patient-name taşınırsa tık ataya köpüremez.)
  const PENCERE = '.p-dialog[role="dialog"]';
  const SONUC = '.p-message-success, .p-message-error, .p-message-warn, ' +
    '.p-toast-message-success, .p-toast-message-error, .p-toast-message-warn';
  let _oncekiMesajlar = new Set(); // bildirimden ÖNCE ekranda olan mesajlar

  const _acikPencere = () => [...document.querySelectorAll(PENCERE)].filter(_gorunur)[0] || null;

  // Açık kalan davet penceresi sıradaki hastaya tıklanınca KAPANMIYOR, içeriği
  // yeni hastaya dönüyor. Bu yüzden her hastadan sonra kullanıcı kapatır.
  function _pencereKapatAdimi() {
    const kapat = _acikPencere()?.querySelector('.p-dialog-header button');
    if (!kapat) return false;
    _gonderimSlotaTasi(kapat, 'Pencereyi kapat');
    _gonderimDurum = 'kapat';
    _gonderimAdim('👆 Davet penceresini kapatın:');
    return true;
  }

  async function _kapanmaBekle() {
    await BEKLE(0); // HYP'nin kendi tık handler'ı çalışsın
    _gonderimPinGeri();
    for (let i = 0; i < 25 && _acikPencere(); i++) await BEKLE(120);
    if (_gonderimDurum !== 'kapat-bekle') return;
    _isimSlotaAl(); // hâlâ açıksa kapatma adımı yeniden gelir
  }

  function _isimSlotaAl() {
    if (_acikPencere() && _pencereKapatAdimi()) return;
    // "SMS Sayısı" sınırı: gönderilen + başarısız denemeler sınıra ulaşınca dur.
    // Sonucu okunamayan gönderim de sayılır (gitmiş olabilir).
    if (_smsSinir > 0 && _sGonderilen + _sBasarisiz >= _smsSinir) {
      _gonderimDurum = 'bitti';
      _gonderimAdim(`✅ Seçilen SMS sayısına ulaşıldı (${_smsSinir}).`);
      _logEkle(`✅ Sınıra ulaşıldı — Gönderildi:${_sGonderilen} Atlandı:${_sAtlanan} Başarısız:${_sBasarisiz}`, 'basarili');
      return;
    }
    const hastalar = document.querySelectorAll('div.list-item');
    if (_gonderimIndex >= hastalar.length) { _gonderimSayfaSonu(); return; }
    const hasta    = hastalar[_gonderimIndex];
    const isimSpan = hasta.querySelector('.patient-name .name span');
    const isim     = isimSpan ? isimSpan.textContent.trim() : `Hasta ${_gonderimIndex + 1}`;
    _gonderimAktifIsim = isim;
    _gonderimSlotaTasi(hasta, 'Hasta kartını aç');
    _gonderimDurum = 'isim';
    _gonderimAdim('👆 Hasta satırına tıklayın:');
    durumGuncelle(`🔄 ${isim}`);
  }

  // Adım 2: isme tıklandı → hasta kartındaki "Muayeneye davet et"i bekle/taşı
  async function _davetTusunuBekle() {
    _gonderimAdim('⏳ Kart açılıyor…');
    // Kart yeni hastaya geçene kadar bekle: aksi halde önceki hastanın davet
    // tuşu alınabilir.
    let kartHazir = false;
    for (let i = 0; i < 40 && !kartHazir; i++) {
      kartHazir = !!document.querySelector('.selected-patient-div label.patient-name')?.textContent.includes(_gonderimAktifIsim);
      if (!kartHazir) await BEKLE(150);
    }
    if (_gonderimDurum !== 'davet-bekle') return;
    if (!kartHazir) {
      _sBasarisiz++; _logEkle(`❌ ${_gonderimAktifIsim}: hasta kartı açılmadı`, 'hata'); _sayacGuncelle();
      _gonderimPinGeri(); _gonderimIndex++; _isimSlotaAl();
      return;
    }
    const davetBtn = await _elemanBekle('button.notification-button-lg', 2500);
    if (_gonderimDurum !== 'davet-bekle') return;
    if (!davetBtn) { // davet edilemez / zaten edilmiş → atla
      _sAtlanan++; _logEkle(`— ${_gonderimAktifIsim}: davet edilemez (atlandı)`, 'atlandi'); _sayacGuncelle();
      _gonderimPinGeri(); _gonderimIndex++; _isimSlotaAl();
      return;
    }
    _gonderimSlotaTasi(davetBtn, 'Muayeneye davet et'); // ismi geri koyar, davet tuşunu slota alır
    _gonderimDurum = 'davet';
    _gonderimAdim('👆 "Muayeneye davet et"e tıklayın:');
  }

  // Adım 3: davet'e basıldı → diyalog + "Bildirim gönder"i bekle/taşı
  async function _bildirimTusunuBekle() {
    _gonderimAdim('⏳ Davet penceresi açılıyor…');
    _gonderimPinGeri(); // davet tuşunu yerine koy
    const dialog = await _elemanBekle(PENCERE, 4000);
    if (_gonderimDurum !== 'bildirim-bekle') return;
    const bildirimBtn = dialog ? dialog.querySelector('button.notification-button') : null;
    if (!bildirimBtn) { // diyalog/buton yok → başarısız, sıradaki
      _sBasarisiz++; _logEkle(`❌ ${_gonderimAktifIsim}: davet penceresi açılmadı`, 'hata'); _sayacGuncelle();
      _gonderimIndex++; _isimSlotaAl();
      return;
    }
    _oncekiMesajlar = new Set(document.querySelectorAll(SONUC));
    _gonderimSlotaTasi(bildirimBtn, 'Bildirim gönder');
    _gonderimDurum = 'bildirim';
    _gonderimAdim('👆 "Bildirim gönder"e tıklayın:');
  }

  // Adım 4: bildirim gönderildi → sonucu OKU (eski mantık), sayaç, sıradaki
  async function _sonucuBekle() {
    _gonderimAdim('⏳ Sonuç bekleniyor…');
    _gonderimPinGeri(); // bildirim tuşunu diyaloğa geri koy
    let sonucEl = null;
    for (let i = 0; i < 80 && !sonucEl; i++) {
      await BEKLE(125);
      sonucEl = [...document.querySelectorAll(SONUC)]
        .find(e => !_oncekiMesajlar.has(e) && e.textContent.trim()) || null;
    }
    if (_gonderimDurum !== 'sonuc') return;
    if (!sonucEl) {
      _sBasarisiz++; _logEkle(`⚠️ ${_gonderimAktifIsim}: sonuç okunamadı — HYP'de kontrol edin`, 'hata');
    } else {
      const mesaj = sonucEl.textContent.trim();
      if (sonucEl.matches('.p-message-success, .p-toast-message-success'))          { _sGonderilen++; _logEkle(`✅ ${_gonderimAktifIsim}: ${mesaj}`, 'basarili'); }
      else if (/gün|gönderilmiş|gönderildi/i.test(mesaj))    { _sAtlanan++;    _logEkle(`— ${_gonderimAktifIsim}: ${mesaj}`, 'atlandi'); }
      else                                                  { _sBasarisiz++;  _logEkle(`❌ ${_gonderimAktifIsim}: ${mesaj}`, 'hata'); }
    }
    _sayacGuncelle();
    _gonderimIndex++;
    _isimSlotaAl(); // pencere açıksa önce kapatma adımı gelir
  }

  // Sayfa sonu: sonraki-sayfa GERÇEK tuşunu slota al
  function _gonderimSayfaSonu() {
    const next = document.querySelector('button.p-paginator-next:not(.p-disabled)');
    if (!next || !_gorunur(next)) {
      _gonderimDurum = 'bitti';
      _gonderimAdim('✅ Tüm liste bitti.');
      _logEkle(`✅ Tamamlandı — Gönderildi:${_sGonderilen} Atlandı:${_sAtlanan} Başarısız:${_sBasarisiz}`, 'basarili');
      durumGuncelle('✅ Davet gönderimi tamamlandı.');
      _gonderimPin = null;
      return;
    }
    _gonderimSlotaTasi(next, 'Sonraki sayfa');
    _gonderimDurum = 'sayfa';
    _gonderimAdim('👆 Sonraki sayfaya geçin:');
  }
  async function _sonrakiSayfaBekle() {
    _gonderimAdim('⏳ Sonraki sayfa yükleniyor…');
    _gonderimPinGeri(); // next tuşunu paginator'a geri koy
    await BEKLE(900);    // dataview içeriği otursun
    if (_gonderimDurum !== 'sayfa-bekle') return;
    _gonderimIndex = 0;
    _isimSlotaAl();
  }

  // Slot delege dinleyici — kullanıcının GERÇEK tıkına (isTrusted=true) tepki.
  // Taşınan elemanın kendi Angular handler'ı navigasyonu/gönderimi yapar; biz
  // yalnızca akışı ilerletiriz.
  function _gonderimSlotClick(e) {
    if      (_gonderimDurum === 'isim'     && e.target.closest('div.list-item'))            { _gonderimDurum = 'davet-bekle';    _davetTusunuBekle(); }
    else if (_gonderimDurum === 'davet'    && e.target.closest('button.notification-button-lg')) { _gonderimDurum = 'bildirim-bekle'; _bildirimTusunuBekle(); }
    else if (_gonderimDurum === 'bildirim' && e.target.closest('button.notification-button'))     { _gonderimDurum = 'sonuc';          _sonucuBekle(); }
    else if (_gonderimDurum === 'kapat'    && e.target.closest('button'))                          { _gonderimDurum = 'kapat-bekle';    _kapanmaBekle(); }
    else if (_gonderimDurum === 'sayfa'    && e.target.closest('button.p-paginator-next'))            { _gonderimDurum = 'sayfa-bekle';    _sonrakiSayfaBekle(); }
  }

  // ── Toplam yazısını izle → değişince yeniden oku ─────────
  // Hastalık / Takip tipi / Durumu filtreleri ve arama kutusu hepsini kapsar.
  // Observer _filtreObservers'a eklenir → panel kapanınca disconnect edilir.
  function _filtreGozlemBaslat() {
    const kok = document.querySelector('.patient-count')?.closest('p-dataview') ||
                document.querySelector('.layout-main') || document.body;
    const obs = new MutationObserver(() => {
      const n = _toplamOku();
      if (n === null || n === _toplamHasta) return;
      clearTimeout(_sayimDebounce);
      _sayimDebounce = setTimeout(_sayimHazirla, 300);
    });
    obs.observe(kok, { childList: true, subtree: true, characterData: true });
    _filtreObservers.push(obs);
  }

  // ── SMS sinir seçicisini güncelle ─────────────────────────
  // toplamHasta > 0 ise bu sayıdan büyük seçenekleri gizle.
  // toplamHasta = 0 ise tüm seçenekler görünür (henüz sayılmadı).
  function smsSinirGuncelle(toplamHasta) {
    const sinirSec = document.getElementById('hd-sms-sinir');
    if (!sinirSec) return;
    for (const opt of sinirSec.options) {
      const val = parseInt(opt.value);
      if (val === 0) { opt.hidden = false; continue; } // Tümü her zaman görünür
      opt.hidden = toplamHasta > 0 && val > toplamHasta;
    }
    // Seçili değer gizlendiyse "Tümü"ye dön
    const secilenVal = parseInt(sinirSec.value);
    if (secilenVal > 0 && toplamHasta > 0 && secilenVal > toplamHasta) {
      sinirSec.value = '0';
    }
    _smsSinir = parseInt(sinirSec.value) || 0;
    // Özel dropdown UI'ını native select ile senkronize et
    _customDdSinirGuncelle(sinirSec.value, toplamHasta);
  }

  // Özel dropdown görünümünü native select'e göre güncelle
  function _customDdSinirGuncelle(curVal, toplamHasta) {
    const list  = document.getElementById('hd-sms-list');
    const lblEl = document.getElementById('hd-sms-lbl');
    if (!list) return;
    list.querySelectorAll('li[data-value]').forEach(li => {
      const val = parseInt(li.dataset.value);
      // Gizlilik
      const gizle = val !== 0 && toplamHasta > 0 && val > toplamHasta;
      li.classList.toggle('hd-hidden', gizle);
      // Seçili vurgu
      li.classList.toggle('hd-hl', li.dataset.value === curVal);
    });
    // Label güncelle
    if (lblEl) {
      const selLi = list.querySelector(`li[data-value="${curVal}"]`);
      if (selLi) lblEl.textContent = selLi.textContent.trim();
    }
    // Filtered arkaplan — Tümü dışı seçilince #fbeded
    const triggerEl = document.getElementById('hd-sms-trigger');
    if (triggerEl) triggerEl.classList.toggle('hd-filtered', curVal !== '0');
  }

  // ── Toggle butonu (idempotent, panelden bağımsız) ──────────
  // KÖK NEDEN/ÖNLEM: Toggle eskiden yalnızca panelOlustur() içinde ve
  // yalnızca 'p-dataview .p-dataview-content' selektörü eşleşince
  // oluşturuluyordu. HYP DOM'u değişince (v2.8.8) veya Angular SPA
  // body'i yeniden render edince toggle kayboluyor, sadece-liste-sayfası
  // koşulu yüzünden geri gelmiyordu. Toggle global bir başlatıcı —
  // liste sayfasında değilse zaten dashboard'a yönlendiriyor. Bu yüzden
  // panelden ve o kırılgan selektörden ayrıştırıldı; sayfaKontrol() her
  // body mutasyonunda bunu çağırarak toggle'ı garanti eder.
  // HYP oturumu AÇIK mı? Angular kabuğu (app-root/app-topbar/.topbar-right/
  // layout-main) landing/login sayfasında DA bulunduğundan giriş sinyali
  // değildir. Kimliği doğrulanmış sayfalarda olan, landing'de OLMAYAN
  // öğelerle ayırt edilir: PrimeNG tab menüsü, kurum dropdown'u veya
  // HYP'nin oturum kullanıcı/birim çubuğu.
  function _hypGirisliMi() {
    return !!(
      document.querySelector('p-tab') ||
      document.querySelector('p-select[optionlabel="OrganizationName"]') ||
      document.querySelector('.hyp-topbar-user-role')
    );
  }

  function toggleBtnOlustur() {
    if (document.getElementById('asm-davet-toggle')) return; // idempotent
    // HYP oturumu kapalıyken (landing/login) davet paneli kullanılamaz —
    // toggle gösterilmez. Giriş yapılınca _bodyObs→sayfaKontrol tekrar oluşturur.
    if (!_hypGirisliMi()) return;

    // Toggle CSS'i eskiden yalnızca panelOlustur()'un büyük <style>
    // bloğundaydı; toggle panelsiz sayfada tek oluşturulunca stilsiz
    // kalıyordu. Ayrı, idempotent stil → toggle her zaman doğru konumda.
    if (!document.getElementById('_asm-dts')) {
      const ts = document.createElement('style');
      ts.id = '_asm-dts';
      ts.textContent =
        "#asm-davet-toggle{position:fixed;right:0;top:calc(50% + 36px);" +
        "z-index:99999;background:#2980b9;color:#fff;border:none;" +
        "border-radius:6px 0 0 6px;width:28px;height:48px;cursor:pointer;" +
        "font-size:15px;display:flex;align-items:center;justify-content:center;" +
        "box-shadow:-2px 0 8px rgba(0,0,0,0.2);transition:background .2s;" +
        "font-family:'Poppins',sans-serif;padding:0;line-height:1}" +
        "#asm-davet-toggle:hover{filter:brightness(0.8)}";
      document.head.appendChild(ts);
    }

    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'asm-davet-toggle';
    toggleBtn.title = 'Muayeneye Davet Yardımcısı';
    toggleBtn.textContent = '📨';
    toggleBtn.addEventListener('click', () => {
      // Panel yoksa (toggle liste dışı sayfada veya SPA re-render sonrası
      // tek başına yeniden oluşturulduysa) önce paneli garanti et.
      if (!document.getElementById('asm-davet-panel')) panelOlustur();
      const panel = document.getElementById('asm-davet-panel');
      const ov    = document.getElementById('asm-davet-overlay');
      if (!panel || !ov) return;

      // Zaten açıksa kapat
      if (panel.classList.contains('goster')) {
        panel.classList.remove('goster');
        ov.classList.remove('goster');
        toggleBtn_gizle(false);
        filterKutulariniGeriYukle();
        return;
      }

      // Toggle'ı gizle
      toggleBtn_gizle(true);

      // HYP tarama paneli açıksa kapat
      hypPanelKapat();

      // Hasta listesi sayfasında mıyız?
      const listeVar = document.querySelector('p-dataview .p-dataview-content');
      if (listeVar) {
        panel.classList.add('goster');
        ov.classList.add('goster');
        _toplamHasta = 0; // önceki seçim sıfırla
        ilerlemeGuncelle();
        filterKutulariniPinle();
        // İlk açılışta toplamı oku — DOM'dan filtreye uyan hasta sayısını oku
        _sayimHazirla();
        return;
      }

      // Hasta listesi sayfasına git — Angular router ile
      window.location.href = 'https://hyp.saglik.gov.tr/dashboard';
      // Sayfa yüklenince panel açılacak — sayfaKontrol() zaten paneli oluşturuyor
      // Paneli açmak için sessionStorage'a işaret bırak
      sessionStorage.setItem('asm-davet-ac', '1');
    });
    // HYP panel toggle butonunun altına ekle (body'e fixed)
    document.body.appendChild(toggleBtn);
    toggleBtn_gizGoster(); // HYP paneli zaten açıksa görünmeden oluşsun
  }

  // ── Panel ──────────────────────────────────────────────────
  function panelOlustur() {
    toggleBtnOlustur();                                       // toggle'ı her zaman garanti et (idempotent)
    if (document.getElementById('asm-davet-panel')) return;

    // NOT: Eski sürümde HYP davet diyaloğunu arka planda gizleyen
    // `.ui-widget-overlay` global CSS bloğu, o akış kaldırıldığı için
    // silindi — HYP'nin kendi modalleri normal çalışsın.

    const stil = document.createElement('style');
    stil.textContent = `
      #asm-davet-overlay {
        position: fixed; inset: 0;
        background-color: #000000;
        opacity: 0.5;
        z-index: 4999;
        display: none;
      }
      #asm-davet-overlay.goster { display: block; }
      #asm-davet-panel {
        position: fixed;
        top: 50%; left: 50%;
        transform: translate(-50%, -50%);
        z-index: 5000; /* HYP davet penceresinin (1101+) önünde */
        width: 760px;
        height: 560px;
        max-height: calc(100vh - 16px);
        display: flex;
        flex-direction: column;
        background: #fff;
        border-radius: 12px;
        box-shadow: 0 16px 48px rgba(0,0,0,0.28);
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 13px;
        overflow: hidden;
        display: none;
      }
      #asm-davet-panel.goster { display: flex; }
      #asm-davet-body {
        flex: 1;
        overflow-y: auto;
        padding: 6px 18px;
        display: flex;
        flex-direction: column;
      }
      #asm-davet-log {
        flex: 1;
        min-height: 0;
      }
      #asm-davet-toggle {
        position: fixed;
        right: 0;
        top: calc(50% + 36px); /* HYP panel toggle'ının (56px) hemen altında */
        z-index: 99999;
        /* background: JS'den topbar rengi */
        color: #fff;
        border: none;
        border-radius: 6px 0 0 6px;
        width: 28px;
        height: 48px;
        cursor: pointer;
        font-size: 15px;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: -2px 0 8px rgba(0,0,0,0.2);
        transition: background 0.2s;
        font-family: 'Poppins', sans-serif;
        padding: 0;
        line-height: 1;
      }
      #asm-davet-toggle:hover { filter: brightness(0.8); }
      #asm-davet-header {
        background: linear-gradient(135deg,#0f1e36,#1a2a4a,#2c4a8c);
        color: #fff;
        padding: 12px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
      }
      #asm-davet-header span { font-weight: 800; font-size: 16px; }
      #asm-davet-header-kapat {
        background: rgba(255,255,255,0.15);
        border: none; color: #fff;
        border-radius: 6px; width: 28px; height: 28px;
        cursor: pointer; font-size: 15px; line-height: 1;
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0; transition: background .15s;
      }
      #asm-davet-header-kapat:hover { background: rgba(255,255,255,0.3); }

      #asm-davet-timer-bar-wrap {
        height: 4px; flex-shrink: 0;
        background: rgba(44,74,140,0.12);
        overflow: hidden;
      }
      #asm-davet-timer-bar-dolu {
        height: 100%; width: 0%;
        background: linear-gradient(90deg, #27ae60, #a8f5c8);
      }

      /* Durum mesajı — ilerleme etiket satırında flex item olarak büyür */
      #asm-davet-durum {
        flex: 1; min-width: 0;
        font-size: 12px; font-weight: 500; color: #555;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #asm-davet-sayac { display: flex; gap: 10px; margin-bottom: 12px; }
      .asm-davet-kutu {
        flex: 1; text-align: center; border-radius: 8px; padding: 8px 4px;
      }
      .asm-davet-kutu .sayi { font-size: 22px; font-weight: 700; }
      .asm-davet-kutu .etiket { font-size: 11px; color: #888; }
      .kutu-yesil { background: #eafaf1; } .kutu-yesil .sayi { color: #27ae60; }
      .kutu-kirmizi { background: #fdf0f0; } .kutu-kirmizi .sayi { color: #e74c3c; }
      .kutu-gri { background: #f5f5f5; } .kutu-gri .sayi { color: #888; }
      #asm-davet-ilerleme-wrap { margin-top: 5px; margin-bottom: 15px; }
      #asm-davet-ilerleme-etiket {
        font-size: 12px; color: #555;
        display: flex; align-items: center; gap: 8px;
        margin-bottom: 6px;
      }
      #asm-davet-tahmin-text { color: #888; font-weight: 400; font-size: 11px; }
      /* İlerleme sayacı (X / Y) sağa yasla */
      #asm-davet-ilerleme-text { color: #29385c; font-weight: 700; margin-left: auto; }
      #asm-davet-progress-wrap {
        background: #dde3f0; border-radius: 6px; height: 12px; overflow: hidden;
      }
      #asm-davet-progress-dolu {
        height: 100%; width: 0%; border-radius: 6px;
        background: linear-gradient(90deg, #0f1e36, #2c4a8c, #3498db);
        transition: width 0.4s ease;
      }
      /* ── Gönderim akışı (log'un altında, kartın en altında) ── */
      #asm-davet-gonderim { margin-top: 10px; flex-shrink: 0; }
      #asm-davet-gonderim-basla {
        width: 100%; padding: 10px; border: none; border-radius: 8px; cursor: pointer;
        background: #27ae60; color: #fff; font-size: 13px; font-weight: 700;
      }
      #asm-davet-gonderim-basla:hover { background: #219150; }
      #asm-davet-gonderim-akis {
        background: #eef4ff; border: 1px solid #cfe0ff; border-radius: 8px; padding: 10px 12px;
      }
      #asm-davet-gonderim-dur {
        flex-shrink: 0; padding: 5px 12px; border: 1px solid #e74c3c; border-radius: 6px;
        background: #fff; color: #c0392b; font-size: 11px; font-weight: 700; cursor: pointer;
      }
      #asm-davet-gonderim-dur:hover { background: #fdecea; }
      #asm-davet-gonderim-adim { flex: 1; min-width: 0; text-align: right; }
      #asm-davet-gonderim-satir {
        display: flex; align-items: center; gap: 10px; flex-wrap: nowrap;
        font-size: 12px; font-weight: 600; color: #29385c;
      }
      /* Sabit boyutlu alan: tuş değişince satır oynamaz */
      #asm-davet-gonderim-slot {
        display: flex; flex: none; width: 240px; height: 44px; margin-left: auto;
      }
      /* ── Slota taşınan GERÇEK HYP elemanı: dışı tek tip tuş, içi HYP DOM'u ──
         Eleman ve çocukları DOM'da kalır (tık handler'ları çalışsın); yalnız
         görünüm değişir. Etiket data özniteliğinden ::after ile yazılır. */
      #asm-davet-gonderim-slot > .asm-eylem {
        position: relative !important; display: block !important; flex: none !important;
        box-sizing: border-box !important; overflow: hidden !important;
        width: 240px !important; min-width: 240px !important; max-width: 240px !important;
        height: 44px !important; min-height: 44px !important; max-height: 44px !important;
        margin: 0 !important; padding: 0 !important; transform: none !important;
        border: 0 !important; border-radius: 8px !important; cursor: pointer !important;
        background: #29385c !important; box-shadow: 0 2px 8px rgba(41,56,92,0.35) !important;
      }
      #asm-davet-gonderim-slot > .asm-eylem:hover { background: #3498db !important; }
      #asm-davet-gonderim-slot > .asm-eylem:disabled { opacity: 0.6 !important; cursor: default !important; }
      #asm-davet-gonderim-slot > .asm-eylem > * { opacity: 0 !important; }
      /* Hasta satırı: isim alanı tuşun tamamını kaplar → tık her yerde ona gelir */
      #asm-davet-gonderim-slot > .asm-eylem > .patient-name {
        position: absolute !important; inset: 0 !important; margin: 0 !important; padding: 0 !important;
        width: 100% !important; max-width: 100% !important; cursor: pointer !important;
      }
      #asm-davet-gonderim-slot > .asm-eylem > .diseases { display: none !important; }
      #asm-davet-gonderim-slot > .asm-eylem::after {
        content: attr(data-asm-etiket);
        position: absolute; inset: 0; pointer-events: none;
        visibility: visible !important; width: auto !important; height: auto !important; margin: 0 !important;
        display: flex; align-items: center; justify-content: center;
        color: #fff; font: 700 13px 'Segoe UI', Arial, sans-serif; white-space: nowrap;
      }
      /* ── Filtre bölümü (pinlenen HYP kutuları + SMS satırı) ── */
      #asm-davet-filtreler {
        display: flex; flex-direction: row; align-items: center;
        gap: 10px; flex-wrap: nowrap;
        background: #f4f6fb; border-radius: 8px;
        border: 1px solid #dde3f0; padding: 8px 12px;
        margin-bottom: 10px; flex-shrink: 0;
      }
      /* Orijinal HYP .filter-box — tek satırda yan yana */
      #asm-davet-filtreler .filter-box {
        flex: 1 !important; min-width: 0 !important;
        display: flex !important; align-items: center !important;
        gap: 6px; margin-bottom: 0 !important;
      }
      #asm-davet-filtreler .filter-box:last-of-type { margin-bottom: 0; }
      #asm-davet-filtreler .filter-title {
        font-size: 12px; font-weight: 600; color: #29385c;
        white-space: nowrap; flex-shrink: 0;
        margin: 0 !important; padding: 0 !important;
      }
      /* HYP p-select: kök eleman flex olmalı (block olursa yazı sıkışır, ok alta düşer) */
      #asm-davet-filtreler .p-select {
        flex: 1 1 0 !important; min-width: 0 !important; width: auto !important;
        display: flex !important; align-items: center !important;
        height: 34px !important; box-sizing: border-box !important;
      }
      #asm-davet-filtreler .p-select-label {
        flex: 1 1 auto !important; width: auto !important; min-width: 0 !important;
        display: block !important; font-size: 12px !important; line-height: 20px !important;
        padding: 4px 8px !important;
        overflow: hidden !important; text-overflow: ellipsis !important;
        white-space: nowrap !important;
      }
      #asm-davet-filtreler .p-select-dropdown {
        flex: 0 0 28px !important; width: 28px !important;
        display: flex !important; align-items: center !important; justify-content: center !important;
      }
      /* SMS Maks. satırı (bizim eklediğimiz) — tek satırda */
      .hdf-satir {
        flex: 1; min-width: 0;
        display: flex; align-items: center; gap: 6px; margin-bottom: 0;
      }
      .hdf-satir label {
        font-size: 12px; font-weight: 600; color: #29385c;
        white-space: nowrap; flex-shrink: 0;
      }
      /* select temel layout — wrapper div flex item olur, select wrapper'ı doldurur */
      .hdf-satir select { box-sizing: border-box; }
      /* wrapper _selectStilEsle() tarafından dinamik eklenir — flex:1 orada verilir */
      #asm-davet-log {
        max-height: 240px; overflow-y: auto; font-size: 12px;
        color: #555; border: 1px solid #eee; border-radius: 4px;
        padding: 8px 10px; margin-bottom: 0; background: #fafafa;
      }
      #asm-davet-log div { padding: 2px 0; border-bottom: 1px solid #f0f0f0; }
      #asm-davet-log div:last-child { border-bottom: none; }
    `;
    document.head.appendChild(stil);

    // Overlay
    const overlay = document.createElement('div');
    overlay.id = 'asm-davet-overlay';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', () => {
      panel.classList.remove('goster');
      overlay.classList.remove('goster');
      toggleBtn_gizle(false);
      filterKutulariniGeriYukle();
    });

    // Toggle butonu artık panelden bağımsız toggleBtnOlustur() ile
    // oluşturulur (panelOlustur başında çağrıldı) — burada tekrar yok.

    const panel = document.createElement('div');
    panel.id = 'asm-davet-panel';
    panel.innerHTML = `
      <div id="asm-davet-header">
        <span>📨 Muayeneye Davet Yardımcısı</span>
        <button id="asm-davet-header-kapat">×</button>
      </div>
      <div id="asm-davet-timer-bar-wrap">
        <div id="asm-davet-timer-bar-dolu"></div>
      </div>
      <div id="asm-davet-body">
        <div id="asm-davet-filtreler">
          <!-- HYP filter-box'ları + SMS satırı filterKutulariniPinle() ile dinamik eklenir -->
        </div>
        
        <div id="asm-davet-ilerleme-wrap">
          <div id="asm-davet-ilerleme-etiket">
            <div id="asm-davet-durum">📊 Hasta listesi hesaplanıyor...</div>
            <span id="asm-davet-tahmin-text"></span>
            <span id="asm-davet-ilerleme-text">0 / —</span>
          </div>
          <div id="asm-davet-progress-wrap">
            <div id="asm-davet-progress-dolu"></div>
          </div>
        </div>
        <div id="asm-davet-sayac">
          <div class="asm-davet-kutu kutu-yesil">
            <div class="sayi" id="sayac-gonderilen">0</div>
            <div class="etiket">Gönderildi</div>
          </div>
          <div class="asm-davet-kutu kutu-kirmizi">
            <div class="sayi" id="sayac-basarisiz">0</div>
            <div class="etiket">Başarısız</div>
          </div>
          <div class="asm-davet-kutu kutu-gri">
            <div class="sayi" id="sayac-atlanan">0</div>
            <div class="etiket">Atlandı</div>
          </div>
        </div>
        <div id="asm-davet-log"><div style="color:#aaa">
          ℹ️ <b>Bu ay boyunca performansa dahil olacak</b> listesindeki kişi sayısı gösterilir.
        </div></div>
        <div id="asm-davet-gonderim">
          <button id="asm-davet-gonderim-basla">📨 Davet gönderimine başla</button>
          <div id="asm-davet-gonderim-akis" style="display:none">
            <div id="asm-davet-gonderim-satir">
              <button id="asm-davet-gonderim-dur">■ Durdur</button>
              <span id="asm-davet-gonderim-adim"></span>
              <span id="asm-davet-gonderim-slot"></span>
            </div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(panel);

    document.getElementById('asm-davet-header-kapat').addEventListener('click', () => {
      panel.classList.remove('goster');
      document.getElementById('asm-davet-overlay').classList.remove('goster');
      toggleBtn_gizle(false);
      filterKutulariniGeriYukle();
    });

    // ── Gönderim akışı kontrolleri ──
    document.getElementById('asm-davet-gonderim-basla')?.addEventListener('click', _gonderimBaslat);
    document.getElementById('asm-davet-gonderim-dur')?.addEventListener('click', _gonderimDurdur);
    document.getElementById('asm-davet-gonderim-slot')?.addEventListener('click', _gonderimSlotClick);

    // Filtre event listener'ları filterKutulariniPinle() içinde dinamik eklenir

    // topbar rengi — toggle'a uygula
    // Interval sonsuza çalışır: SPA geçişlerinde .topbar-right yeniden oluşur,
    // MutationObserver eski elemana bağlı kalır ve ölür. Interval + dedup tercih edilir.
    let _sonDavetRenk = '';

    const _davetRenkUygula = () => {
      if (document.hidden) return; // perf: arka planda getComputedStyle yapma
      const tb = document.querySelector('.topbar-right');
      if (!tb) return;
      let renk = getComputedStyle(tb).backgroundColor;
      if (!renk || renk === 'rgba(0, 0, 0, 0)') {
        const m = getComputedStyle(tb).backgroundImage.match(/rgb[a]?\([^)]+\)/);
        if (m) renk = m[0];
      }
      if (!renk || renk === 'rgba(0, 0, 0, 0)' || renk === _sonDavetRenk) return;
      _sonDavetRenk = renk;

      let stil = document.getElementById('_asm-drs');
      if (!stil) {
        stil = document.createElement('style');
        stil.id = '_asm-drs';
        document.head.appendChild(stil);
      }
      stil.textContent =
        `#asm-davet-toggle{background:${renk}!important}`;
    };

    _davetRenkUygula();
    setInterval(_davetRenkUygula, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) _davetRenkUygula(); });
  }

  // Toggle butonu gizle/göster
  function toggleBtn_gizle(gizle) {
    const btn = document.getElementById('asm-davet-toggle');
    if (btn) btn.style.display = gizle ? 'none' : 'flex';
  }

  // HYP panel açıkken veya davet paneli açıkken toggle'ı gizle
  function toggleBtn_gizGoster() {
    const davetAcik = document.getElementById('asm-davet-panel')?.classList.contains('goster');
    const hypPanelAcik = document.getElementById('asm-tarama-panel')?.classList.contains('panel-acik');
    toggleBtn_gizle(davetAcik || hypPanelAcik);
  }

  function durumGuncelle(m) { const e = document.getElementById('asm-davet-durum'); if (e) e.textContent = m; }

  // ── HYP tarama panelini kapat (davet paneli açılmadan önce) ──
  function hypPanelKapat() {
    const hypPanel     = document.getElementById('asm-tarama-panel');
    const hypHeader    = document.getElementById('asm-panel-header');
    const hypToggleBtn = document.getElementById('asm-panel-toggle-btn');
    if (!hypPanel?.classList.contains('panel-acik')) return;
    hypPanel.classList.remove('panel-acik');
    hypHeader?.classList.remove('panel-acik');
    if (hypToggleBtn) {
      hypToggleBtn.textContent = '◀';
      hypToggleBtn.style.transform = 'translateY(-50%)';
    }
    hypToggleBtn?.classList.remove('panel-acik');
    const topbarItems = document.querySelector('.topbar-right ul.topbar-items');
    if (topbarItems) topbarItems.classList.remove('asm-topbar-shifted');
  }

  // ── Sayfa kontrolü ─────────────────────────────────────────
  function sayfaKontrol() {
    if (!_davetAktif) return;
    // HYP oturumu kapalıysa (landing/login) toggle/panel gösterilmez;
    // varsa kaldır. Giriş yapılınca (DOM değişir → _bodyObs) yeniden gelir.
    if (!_hypGirisliMi()) {
      document.getElementById('asm-davet-toggle')?.remove();
      return;
    }
    // Toggle'ı HER body mutasyonunda garanti et — SPA yeniden render veya
    // HYP DOM değişikliği toggle'ı silse bile anında geri gelir (idempotent).
    // Panelden ve kırılgan 'p-dataview' selektöründen bağımsız.
    toggleBtnOlustur();
    if (document.querySelector('p-dataview .p-dataview-content') &&
        !document.getElementById('asm-davet-panel')) {
      panelOlustur();
      // Navigasyondan geliyorsa paneli aç
      if (sessionStorage.getItem('asm-davet-ac') === '1') {
        sessionStorage.removeItem('asm-davet-ac');
        setTimeout(() => {
          // Dashboard'a navigasyon sonrası HYP paneli kendiliğinden açılır — kapat
          hypPanelKapat();
          const p = document.getElementById('asm-davet-panel');
          const o = document.getElementById('asm-davet-overlay');
          if (p) p.classList.add('goster');
          if (o) o.classList.add('goster');
          toggleBtn_gizle(false);
          _toplamHasta = 0;
          ilerlemeBaslangicGuncelle();
          filterKutulariniPinle();
          _sayimHazirla();
        }, 500);
      }
    }
    toggleBtn_gizGoster();
  }

  // Navigasyon tespiti: childList+subtree yeterli — attributes body genelinde çok pahalı
  let _sayfaKontrolTimer = null;

  function _bodyObsBaslat() {
    if (_bodyObs) return;
    _bodyObs = new MutationObserver(() => {
      if (document.hidden) return; // perf: arka planda SPA mutasyonlarını işleme
      clearTimeout(_sayfaKontrolTimer);
      _sayfaKontrolTimer = setTimeout(sayfaKontrol, 150);
    });
    // Perf-4 (canlı SPA testi ile doğrulandı): HYP SPA içeriği
    // div.layout-main içinde değişir, bu düğüm geçişlerde aynı kalır
    // (observer ölmez). sayfaKontrol'ün aradığı p-dataview listesi de
    // burada render olur → body yerine layout-main yeterli, kendi
    // panel gürültümüzü dışlar. Bulunamazsa body fallback.
    _bodyObs.observe(document.querySelector('div.layout-main') || document.body, { childList: true, subtree: true });
    // Görünür olunca kaçırılan durum değişikliğini bir kez yakala.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && _davetAktif) {
        clearTimeout(_sayfaKontrolTimer);
        _sayfaKontrolTimer = setTimeout(sayfaKontrol, 150);
      }
    });
  }

  function _davetBaslat() {
    _davetAktif = true;
    _bodyObsBaslat();
    sayfaKontrol();
  }

  // Panel class değişimlerini (aç/kapat) hedefli izle — body attributes yerine
  (function _watchPanelClass(kalan) {
    const hypPanel = document.getElementById('asm-tarama-panel');
    if (hypPanel) {
      new MutationObserver(toggleBtn_gizGoster)
        .observe(hypPanel, { attributes: true, attributeFilter: ['class'] });
      toggleBtn_gizGoster(); // panel izlemeden önce açılmış olabilir
      return;
    }
    if (kalan > 0) setTimeout(() => _watchPanelClass(kalan - 1), 500);
  })(30); // max 15s — asm-content.js paneli geç oluşturabilir

  _davetBaslat();
})();
