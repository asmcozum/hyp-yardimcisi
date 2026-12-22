// ============================================================
// sina-content.js — SINA Pozitif Performans Hekim Ekranı
//
// Panel Mimarisi:
//   Sağ orta kayar panel (sağ kenar toggle butonu)
//   Kullanıcı "Hedefleri Çek" tuşuna basar → veri çekme başlar
//   Giriş sayfası: "SİNA'ya giriş yapınız" mesajı
//
// Veri çekme akışı:
//   1. Hekim Ekranı'na git
//   2. Yıl + Ay filtresi uygula
//   3. Tablo gelirse → scrape
//   4. "Sonuç bulunamadı" ise → Otizm sekmesine geç
//   5. Otizm filtrelerini uygula → veri al
// ============================================================

(function () {
  'use strict';

  // SINA auth sayfası mı (/auth/login, /auth/sso-login, /auth/callback ...).
  // Content script OAuth'u BOZMAZ (ağ patch'lemez; o MAIN-world interceptor'dı
  // ve manifest'te /auth/* hariç). Ancak auth sayfalarında NAVİGASYON/scrape
  // tetiklenmesin diye basla() burada erken çıkar — yalnız panel iskeleti.
  // SPA ile auth→veri sayfasına geçince (reload yok) _routeIzle paneli başlatır.
  function _authSayfasiMi() {
    return /^\/auth(\/|$)/i.test(location.pathname);
  }

  // ── SINA sayfa adresleri ──────────────────────────────────
  const SHOWCASE_URL = 'https://sina.saglik.gov.tr/showcases';
  const HEKIM_URL    = SHOWCASE_URL + '/SC-DBBEMXEEDFCCEAB/SCI-2N8Y5C2ADDC1FCD';
  const OTIZM_URL    = SHOWCASE_URL + '/SC-DBBEMXEEDFCCEAB/SCI-4N2O921XV9IX02M';

  // ── Filtre Widget ID'leri (SINA DB sabitleri — showcase ID'den bağımsız) ──
  // Değişirse DOM'dan yeniden keşfedilebilir; showcase/content ID'lerinden farklı
  const HEKIM_AY_WIDGET      = '252840';  // Hekim Ekranı – Ay filtresi
  const HEKIM_YIL_WIDGET     = '252916';  // Hekim Ekranı – Yıl filtresi
  const OTIZM_DONEM_WIDGET   = '372137';  // Otizm – Performans Dönemi (legacy, hâlâ set ediliyor)
  const OTIZM_YAPILAN_WIDGET = '372145';  // Otizm – Yapılan Tarama Dönemi (legacy, hâlâ set ediliyor)
  // Yeni Otizm ekranı (SCI-4N2O921XV9IX02M) tek "Ay" filtresi kullanıyor;
  // UYGULA bastığında ÜÇ parametreyi birden set ediyor (372137 + 372145 + bu yeni ID).
  // Backend'in hangisini tükettiği belirsiz → SINA'nın kendi davranışını birebir
  // taklit etmek için üçü de gönderilir.
  const OTIZM_AY_WIDGET_YENI = 'dbmfl-0eebb5447f112m8'; // Yeni "Ay" filtresi widget ID
  // AHB (birim) filtresi — görevlendirmeli hekimde her birimi AYRI çekmek için.
  // Değer: birimin tam adı (Hekim tablosundaki ad ile birebir aynı; kullanıcı
  // doğruladı). URL'de encodeURIComponent ile gönderilir.
  const OTIZM_AHB_WIDGET = '372121';
  const OTIZM_KOD_WIDGET = '372133'; // Zorunlu "Birim Kodu" filtresi

  // ── Navigasyon Metin Etiketleri (showcase ID değişse bile stabili) ──
  const HEKIM_VITRIN_METIN = 'Pozitif Performans AHB';
  const HEKIM_EKRAN_METIN  = 'Pozitif Performans Hekim Ekranı';
  // 'Otizm Tarama' — hem eski ('Otizm Tarama Performansı') hem yeni
  // ('Otizm TaramaPerformansı-AHB', boşluksuz) metni kapsayan stabil substring.
  const OTIZM_EKRAN_METIN  = 'Otizm Tarama';

  // Hekim Ekranı Ay dropdown değerleri (SINA formatı)
  const HEKIM_AY_ADLARI = ['OCAK','SUBAT','MART','NISAN','MAYIS','HAZIRAN','TEMMUZ','AGUSTOS','EYLÜL','EKIM','KASIM','ARALIK'];
  const AY_ISIM         = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];

  // ── State ─────────────────────────────────────────────────
  let _panelAcik     = true;
  let _panelGenislik = 300;
  // Kart rengi: ayarlardaki KHT başarı aralığı (hyp-content.js ile aynı varsayılan)
  let _khtEsik       = { khtYesil: 90, khtMavi: 70 };
  let _girisEkrani   = false;
  let _otoAktif      = false;
  let _otizmSonuc    = null;

  // Seçili ay/yıl (panelden)
  let _secAy  = new Date().getMonth();
  let _secYil = new Date().getFullYear();

  // Scrape durumu
  let scrapeYapildi       = false;

  // API interceptor buffer: sina-interceptor.js (MAIN world) tüm satırları yakalar,
  // document event olarak iletir. Content script sayfa yüklenir yüklenmez dinler.
  // Sanal scroll DOM scraping'in satır atlama sorununu tamamen ortadan kaldırır.
  let _apiVeriBuffer = null;

  // ── Yardımcı: Promise bekle ───────────────────────────────
  function bekle(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── Yardımcı: Path bekle ─────────────────────────────────
  function sparBekle(path, ms = 10000) {
    return new Promise(resolve => {
      const baslangic = Date.now();
      const kontrol = () => {
        if (window.location.pathname.startsWith(path)) { resolve(); return; }
        if (Date.now() - baslangic > ms) { resolve(); return; }
        setTimeout(kontrol, 200);
      };
      kontrol();
    });
  }

  // ── Vue Router URL filtre köprüsü ─────────────────────────
  // filtre : "WIDGET_ID1=DEGER1&WIDGET_ID2=DEGER2" ham string
  // path   : hedef path (varsayılan: mevcut path)
  // MAIN world bridge'i router.push({ path, query:{ filters } }) çağırır.
  // Dropdown yerine SINA'nın kendi URL-filtre mekanizmasını tetikler → çok daha hızlı.
  function routerPush(filtre, path) {
    return new Promise(resolve => {
      const zaman = setTimeout(() => {
        document.removeEventListener('__ASM_ROUTER_PUSH_DONE__', h);
        resolve(false);
      }, 4000);
      const h = e => {
        clearTimeout(zaman);
        document.removeEventListener('__ASM_ROUTER_PUSH_DONE__', h);
        resolve(!!e.detail);
      };
      document.addEventListener('__ASM_ROUTER_PUSH_DONE__', h);
      document.dispatchEvent(new CustomEvent('__ASM_ROUTER_PUSH__', {
        detail: { filtre: filtre || '', path: path || window.location.pathname }
      }));
    });
  }

  // ── Yardımcı: SPA Navigasyon ──────────────────────────────
  // Öncelik: URL tabanlı link → metin tabanlı link → üst vitrin üzerinden
  // Son çare: routerPush (pushState+popstate kullanılmaz — SINA router bug'ı)
  //
  // ekranMetin : tab/link metninin bir kısmı (showcase ID değişince devreye girer)
  // vitrinMetin: üst showcase grubunun metni (iç içe navigasyon için)
  async function navGit(hedefUrl, ekranMetin, vitrinMetin) {
    const hedefPath = new URL(hedefUrl).pathname;
    if (window.location.pathname.startsWith(hedefPath)) return;

    // ── SINA SPA hazırlık beklemesi ───────────────────────────
    // Login sonrası dashboard'a yönlendirmede Vue/React mount henüz tamamlanmamış
    // olabilir; navigation menüsü (showcase linkleri) görünene kadar max 5sn bekle.
    // Bu olmadan linkBul boş döner → fallback routerPush erken çalışır → URL push
    // edilir ama framework yakalamaz → sayfa hatalı state'te kalır.
    if (document.readyState !== 'complete') {
      await new Promise(r => window.addEventListener('load', r, { once: true }));
    }
    const navHazirlikBaslangic = Date.now();
    while (Date.now() - navHazirlikBaslangic < 5000) {
      // SINA navigation: showcase linkleri (sol menü) — bunlardan en az 1 tane varsa SPA hazır
      const navHazir = document.querySelector('a[href*="/showcase/"]') ||
                       document.querySelector('nav a, .menu a, .sidebar a');
      if (navHazir) break;
      await bekle(200);
    }

    // URL veya metin ile link bul
    function linkBul(path, metin) {
      let l = path ? document.querySelector(`a[href*="${path}"]`) : null;
      if (!l && metin) {
        l = [...document.querySelectorAll('a')]
          .filter(a => a.offsetParent !== null)
          .find(a => a.textContent.trim().includes(metin));
      }
      return l;
    }

    // 1. Direkt link (URL veya metin)
    let link = linkBul(hedefPath, ekranMetin);

    if (!link) {
      // 2. Üst showcase grubuna git → sonra direkt linki ara
      const parentPath = hedefPath.split('/').slice(0, -1).join('/');
      const parentLink = linkBul(parentPath, vitrinMetin);
      if (parentLink) {
        parentLink.click();
        await sparBekle(parentPath, 8000);
        await bekle(1200);
        link = linkBul(hedefPath, ekranMetin);
      }
    }

    if (!link) {
      // 3. Router push (son çare — pushState+popstate YOK)
      const ok = await routerPush('', hedefPath);
      if (!ok) window.history.pushState({}, '', hedefUrl);
      await sparBekle(hedefPath, 8000);
      await bekle(1500);
      return;
    }

    link.click();
    await sparBekle(hedefPath, 10000);
    await bekle(1500);
  }

  // ── Login sayfası tespiti ─────────────────────────────────
  function loginSayfasiMi() {
    if (document.querySelector('input[type="password"]')) return true;
    if (document.body?.id?.toLowerCase().includes('login')) return true;
    if ([...document.body.classList].some(c => c.toLowerCase().includes('login'))) return true;
    return false;
  }

  // ── Scraping Yardımcıları (orijinal) ─────────────────────

  function birimNumarasi(ad) {
    const m = (ad + '').match(/\b(\d+)\s*nolu/i);
    return m ? m[1] : (ad + '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function guncellemeTarihiAl() {
    const txt = document.body.textContent; // bir kez oku
    const m = txt.match(/G[üu]ncelleme\s+Tarihi[:\s]+(\d{4}-\d{2}-\d{2}[^0-9]\d{2}:\d{2})/i);
    if (m) return m[1];
    const m2 = txt.match(/(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2})/);
    return m2 ? m2[1] : new Date().toLocaleString('tr-TR');
  }

  function mapSatirSayisi(birimMap) {
    return Object.values(birimMap)
      .reduce((t, b) => t + Object.keys(b).filter(k => k !== '_tam').length, 0);
  }

  // ── Turboard tablo hücre değeri okuma ─────────────────────
  // Yeni SINA tablosu: <td class="cell"><div class="cell-container" data-value="...">
  // data-value ham sayısal/metinsel değeri taşır — formatlı text'ten (% 71,4 ) daha güvenilir.
  // data-value yoksa (ör. "Evet"/"Hayır" bazı sürümlerde attr'siz) .cell-text içeriğine düş.
  function turboardDegerAl(td) {
    if (!td) return '';
    const container = td.querySelector('.cell-container');
    if (container) {
      const dv = container.getAttribute('data-value');
      if (dv !== null && dv.trim() !== '') return dv.trim();
    }
    const textEl = td.querySelector('.cell-text');
    if (textEl) return textEl.textContent.trim();
    return td.textContent.trim();
  }

  // Skeleton (yüklenme) hücresi mi? — veri henüz gelmemiş placeholder satır
  function turboardSkeletonMi(tr) {
    return !!tr.querySelector('.pivot-skeleton-cell');
  }

  function satirlariTopla(birimMap) {
    // Yeni Turboard tablosu (Vuetify tabanlı) — eski ReactVirtualized yerine geldi.
    // Her satır <tr class="turboard-table-row"> (zebra alternatif satırlarda),
    // hücreler sırayla: Birim Adı, Kronik Hastalık, Aylık Gereken, Yapılan,
    // Devreden, Gerçekleşme Oranı, Devirli Yüzde, Devirli Yüzde Dahil mi?
    const satirlar = document.querySelectorAll('table.turboard-table tbody tr.turboard-table-row');
    for (const tr of satirlar) {
      if (turboardSkeletonMi(tr)) continue; // henüz yüklenmemiş satır — atla, sonraki taramada tekrar denenir

      const hucreler = tr.querySelectorAll('td.cell');
      if (hucreler.length < 4) continue;

      const birimAd        = turboardDegerAl(hucreler[0]);
      const kronikHastalik = turboardDegerAl(hucreler[1]).toUpperCase();
      const aylikGereken   = parseInt(turboardDegerAl(hucreler[2]), 10);
      const yapilan        = parseInt(turboardDegerAl(hucreler[3]), 10);
      // Sütun 4 = "Devreden" (önceki dönemden devreden tarama/izlem sayısı).
      // HYP panelde %10 eşik kuralıyla mevcut yapılana eklenir.
      const devir          = hucreler.length > 4 ? parseInt(turboardDegerAl(hucreler[4]), 10) : NaN;

      if (!birimAd || !kronikHastalik || isNaN(aylikGereken)) continue;
      const birimNo = birimNumarasi(birimAd);
      if (!birimMap[birimNo]) birimMap[birimNo] = { _tam: birimAd };
      if (!birimMap[birimNo][kronikHastalik]) {
        birimMap[birimNo][kronikHastalik] = {
          aylikGereken,
          yapilan: isNaN(yapilan) ? 0 : yapilan,
          devir:   isNaN(devir)   ? 0 : devir
        };
      }
    }
  }

  // ── Turboard: kaydırarak TÜM satırları okuma ──────────────
  // Satırlar DOM'da baştan var ama içerikleri yalnız görünüme kaydırılınca
  // yükleniyor (öncesinde .pivot-skeleton-cell); 50 satırdan sonrası da dibe
  // inilince ekleniyor. Kaydırmadan okumak birimleri eksik bırakır.
  function turboardKaydirici(tablo) {
    for (let el = tablo.parentElement; el; el = el.parentElement) {
      const o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 5) return el;
    }
    return null;
  }

  function skeletonSatirlari(tablo) {
    return [...tablo.querySelectorAll('tbody tr.turboard-table-row')].filter(turboardSkeletonMi);
  }

  function gorunurSkeletonVar(tablo, kap) {
    const k = kap.getBoundingClientRect();
    return skeletonSatirlari(tablo).some(tr => {
      const r = tr.getBoundingClientRect();
      return r.bottom > k.top && r.top < k.bottom;
    });
  }

  async function turboardTumunuOku(birimMap) {
    const sonZaman = Date.now() + 60000;
    let kap = null;

    // En fazla 3 tur: skeleton kalan satır olursa baştan tekrar kaydır
    for (let tur = 0; tur < 3 && Date.now() < sonZaman; tur++) {
      let tablo = document.querySelector('table.turboard-table');
      if (!tablo) return;
      kap = turboardKaydirici(tablo);
      if (kap) kap.scrollTop = 0;

      let sabit = 0, oncekiImza = '';
      while (Date.now() < sonZaman) {
        tablo = document.querySelector('table.turboard-table');
        if (!tablo) return;
        if (!kap || !kap.isConnected) kap = turboardKaydirici(tablo);

        // Görünen satırların dolmasını bekle (en çok 4 sn)
        for (let i = 0; i < 20 && kap && gorunurSkeletonVar(tablo, kap); i++) await bekle(200);
        satirlariTopla(birimMap);
        panelMesajGoster(`🔍 Tablo okunuyor... ${mapSatirSayisi(birimMap)} satır`);

        if (kap && kap.scrollTop + kap.clientHeight < kap.scrollHeight - 2) {
          kap.scrollTop += Math.floor(kap.clientHeight * 0.6);
          sabit = 0;
          await bekle(350);
          continue;
        }
        // Dipteyiz: yeni satır eklenebilir — 4 kontrol boyunca değişmezse bitti
        const imza = [kap?.scrollHeight, mapSatirSayisi(birimMap), skeletonSatirlari(tablo).length].join('|');
        sabit = imza === oncekiImza ? sabit + 1 : 0;
        oncekiImza = imza;
        // Tablo 50'lik parçalarla gelir ve toplam yazmaz. Sayı 50'nin tam katıysa
        // sonraki parça yolda olabilir (yavaş sunucu): 1,6 sn yerine ~10 sn beklenir.
        const parcaSonu = tablo.querySelectorAll('tbody tr.turboard-table-row').length % 50 === 0;
        if (sabit >= (parcaSonu ? 25 : 4)) break;
        await bekle(400);
      }
      if (!skeletonSatirlari(tablo).length) break;
    }
    if (kap) kap.scrollTop = 0;
  }

  // scrapeYap: Veriyi kazır, panelGuncelle ÇAĞIRMAZ — veriyi döndürür
  async function scrapeYap(secAy, secYil) {
    if (scrapeYapildi) return null;
    if (!document.querySelector('table.turboard-table')) return null;

    const birimMap = {};
    await turboardTumunuOku(birimMap);

    // Yüklenemeyen satır kaldıysa "okunan/beklenen" farkı panelde görünür
    const tablo = document.querySelector('table.turboard-table');
    const kalan = tablo ? skeletonSatirlari(tablo).length : 0;
    return _birimMapToScrapeData(birimMap, mapSatirSayisi(birimMap) + kalan, secAy, secYil);
  }

  // ── Tablo veya "Sonuç Bulunamadı" Bekleme ─────────────────
  async function tabloVeyaBosBekle(timeout = 45000) {
    return new Promise((resolve) => {
      const baslangic = Date.now();

      const kontrol = () => {
        // Filtre chip container'ı: Hekim sayfasında "applied-filters-bar"
        const chipContainer = document.querySelector('.applied-filters-bar');
        const chipBeklendi  = !!(chipContainer && chipContainer.textContent.trim().length > 2);

        // Yeni Turboard tablosu (Vuetify) — eski ReactVirtualized'ın yerine geldi.
        // Satır içeriği de yüklenmiş olmalı (en az 1 tbody satırı, skeleton olsa bile).
        const tablo = document.querySelector('table.turboard-table');
        if (tablo && tablo.offsetParent !== null) {
          const satirlar = tablo.querySelectorAll('tbody tr.turboard-table-row');
          // SINA bazen tabloyu önce yalnız 2 BOYUT sütunuyla (Birim Adı + Kronik
          // Hastalık) render ediyor; ölçü sütunları (Aylık Gereken / Yapılan /
          // Devreden ...) birkaç yüz ms sonra geliyor. Tam o anda kazınırsa satırlar
          // satirlariTopla'da hucreler.length<4 ile ATLANIR → EKSİK VERİ. Bu yüzden
          // en az bir iskelet-olmayan satır TAM sütun setine (>=5 td.cell: Birim,
          // Hastalık, Gereken, Yapılan, Devreden) sahip olana kadar bekle.
          const tamSatirVar = [...satirlar].some(tr =>
            !tr.querySelector('.pivot-skeleton-cell') &&
            tr.querySelectorAll('td.cell').length >= 5
          );
          if (tamSatirVar) { resolve('tablo'); return; }
          // Satır var ama sütunlar eksik VEYA hiç satır yok → "sonuç yok" mu?
          if (chipBeklendi && /sonuç\s*bulunamad|veri\s*bulunamad/i.test(document.body.innerText || '')) {
            resolve('bos'); return;
          }
        }

        // Eski ReactVirtualized sürümüyle geriye dönük uyumluluk (SINA eski
        // sürüme döner veya farklı ekranda hâlâ kullanıyorsa diye bırakıldı).
        const grid = document.querySelector('.ReactVirtualized__Grid.ReactVirtualized__List');
        if (grid && grid.offsetParent !== null) {
          const inner = grid.querySelector('.ReactVirtualized__Grid__innerScrollContainer');
          if (inner && inner.children.length > 0) { resolve('tablo'); return; }
          if (chipBeklendi && /sonuç\s*bulunamad|veri\s*bulunamad/i.test(document.body.innerText || '')) {
            resolve('bos'); return;
          }
        }

        // Chip uygulandıysa "sonuç bulunamadı" kontrolü (tablo olmadan da)
        if (chipBeklendi) {
          const bodyText = (document.body.innerText || '').toLowerCase();
          if (/sonuç\s*bulunamad|veri\s*bulunamad|no\s*result/i.test(bodyText)) {
            resolve('bos'); return;
          }
        }

        if (Date.now() - baslangic > timeout) { resolve('zaman_asimi'); return; }
        setTimeout(kontrol, 400);
      };
      kontrol();
    });
  }

  // ── Otizm Verisi Alma ─────────────────────────────────────
  // KPI kart yapısı (DOM'dan doğrulandı): v-row → [SPAN(sayı), SPAN(etiket)]
  // XPath ile etiket SPAN'ı bulunur → en yakın v-row'dan sayı alınır.
  // İki KPI döndürür: { hedef: N, yapilan: N } — ikisi de bulunamazsa null.
  function otizmVeriAl(doc = document) {
    // Tek bir KPI için sayıyı al (etiket metni → v-row → ilk sayısal SPAN)
    function kpiSayiAl(spanMetin) {
      // Yöntem 1: SPAN'ın tam text içeriği eşleşmesi
      try {
        const xp = doc.evaluate(
          `//span[normalize-space(text())="${spanMetin}"]`,
          doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
        );
        const span = xp.singleNodeValue;
        if (span && span.offsetParent !== null) {
          const vRow = span.closest('.v-row') || span.parentElement?.parentElement?.parentElement;
          if (vRow) {
            const sayiEl = [...vRow.querySelectorAll('span,div,p')]
              .find(e => e.children.length === 0 && e.offsetParent !== null && /^\d+$/.test(e.textContent.trim()));
            if (sayiEl) return parseInt(sayiEl.textContent.trim());
          }
        }
      } catch {}
      // Yöntem 2: "NMetin" bitişik format (sayı etiketle aynı container'da)
      try {
        const xp2 = doc.evaluate(
          `//*[contains(normalize-space(.),"${spanMetin}") and string-length(normalize-space(.)) < 40]`,
          doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
        );
        const el = xp2.singleNodeValue;
        if (el && el.offsetParent !== null) {
          const m = el.textContent.trim().match(/^(\d+)/);
          if (m) return parseInt(m[1]);
        }
      } catch {}
      return null;
    }

    const hedef  = kpiSayiAl('Taranacak Çocuk Sayısı');
    const yapilan = kpiSayiAl('Tarama Yapılan Çocuk Sayısı');

    // İkisi de gelmeden okuma sayma (yarım yüklenmiş ekranda yanlış değer)
    if (hedef === null || yapilan === null) return null;
    return { hedef, yapilan };
  }

  // ── Veri çekme durumu: URL Hash + sessionStorage ───────────
  // SINA filtreleri sadece component MOUNT sırasında URL'den okunur.
  // router.push URL'i değiştirir ama mount tetiklemez → filtre uygulanmaz.
  //
  // Çözüm: window.location.href (tam yenileme) + URL hash ile faz bilgisi taşıma.
  //   Hash → basla() sırasında ANINDA okunur (async storage bekleme yok)
  //   sessionStorage → scrapeData için (aynı origin, reload'da korunur)
  //
  // Hash formatı: #_asm=FAZ,SECAY,SECYIL
  //   FAZ 2 = Hekim scrape bekleniyor
  //   FAZ 3 = Otizm KPI bekleniyor
  //
  // Akış:
  //   Faz 1 → hekim?filters=...#_asm=2,ay,yil  RELOAD
  //   Faz 2 → scrape → sessionStorage → otizm?filters=...#_asm=3,ay,yil  RELOAD
  //   Faz 3 → sessionStorage oku → KPI → panel

  function filtreliUrlOlustur(path, filtreStr) {
    // filtreStr: "ID=VAL&ID=VAL" → "?filters=ID=VAL%26ID=VAL" (SINA URL formatı)
    return window.location.origin + path +
      '?filters=' + filtreStr.replace(/&/g, '%26');
  }

  // ── FAZ 1: Hekim'e git → filtreli URL'ye git (RELOAD) ───
  async function veriCekOto(secAy, secYil) {
    _otoAktif = true;
    _otizmSonuc = null;
    scrapeYapildi = false;

    try {
      panelMesajGoster('🔄 Hekim Ekranına gidiliyor...');
      await navGit(HEKIM_URL, HEKIM_EKRAN_METIN, HEKIM_VITRIN_METIN);

      const hekimPath = window.location.pathname; // mevcut path (ID bağımsız)
      const filtreStr = `${HEKIM_AY_WIDGET}=${HEKIM_AY_ADLARI[secAy]}&${HEKIM_YIL_WIDGET}=${secYil}`;
      const hedefUrl  = filtreliUrlOlustur(hekimPath, filtreStr);

      // sessionStorage: SINA Vue Router hash'i siliyor — sessionStorage reload'da korunur
      try { sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 2, secAy, secYil })); } catch(e) {}

      panelMesajGoster('🔧 Hekim filtreleri uygulanıyor...');
      window.location.href = hedefUrl; // RELOAD — SINA mount'ta filtre okur

    } catch (e) {
      console.error('[SINA OTO Faz1]', e);
      panelGuncelle('hata');
      _otoAktif = false;
    }
  }

  // ── Yardımcı: birimMap → scrapeData + chrome mesajı ─────
  // API buffer ve DOM scrape yolları aynı kodu paylaşır.
  // birimMap: { birimNo: { _tam, HASTALIK: { aylikGereken, yapilan } } }
  // beklenen: DOM'dan veya API'den gelen toplam satır sayısı (görüntüleme için)
  // Devreden eşik kuralı (hyp-content.js'teki _devirliYapilan ile aynı):
  // yapılan/hedef, devir eklenmeden önce %10 ve üzerindeyse devreden eklenir.
  function _devirliYapilan(yapilan, hedef, devir) {
    if (!devir || devir <= 0 || !hedef || hedef <= 0) return yapilan;
    return yapilan * 100 >= hedef * 10 ? yapilan + devir : yapilan;
  }

  function _birimMapToScrapeData(birimMap, beklenen, secAy, secYil) {
    const toplamSatir = mapSatirSayisi(birimMap);
    if (toplamSatir === 0) return null;

    scrapeYapildi = true;
    const guncelleme = guncellemeTarihiAl();

    const ilkTam = Object.values(birimMap)[0]?._tam;
    try { if (ilkTam) chrome.storage.local.set({ sinaBirimBilgi: ilkTam }); } catch(e) {}

    const birimMapTemiz = {};
    for (const [bNo, data] of Object.entries(birimMap)) {
      const { _tam, ...hedefler } = data;
      birimMapTemiz[bNo] = hedefler;
    }
    try {
      chrome.runtime.sendMessage({
        type: 'SINA_VERI_HAZIR',
        birimMap: birimMapTemiz,
        guncelleme, ay: secAy, yil: secYil
      }, () => { if (chrome.runtime.lastError) {} });
    } catch(e) {}

    const birimOzet = Object.keys(birimMap)
      .filter(k => k !== '_tam')
      .map(bNo => {
        const b = birimMap[bNo];
        let hedef = 0, yapilan = 0;
        for (const [k, v] of Object.entries(b)) {
          if (k === '_tam') continue;
          hedef   += v.aylikGereken || 0;
          // HYP paneliyle aynı kurallar: önce devreden eklenir, sonra hedefini aşan kalem en çok hedefi kadar
          // sayılır, eksik kalemleri kapatmaz (oran %100'ü geçmez).
          yapilan += Math.min(_devirliYapilan(v.yapilan || 0, v.aylikGereken || 0, v.devir || 0), v.aylikGereken || 0);
        }
        return { bNo, ad: b._tam || bNo, hedef, yapilan };
      });

    return { birimOzet, toplamSatir, beklenen: beklenen || toplamSatir, ay: secAy, yil: secYil };
  }

  // ── FAZ 2: Hekim veri al → Otizm URL'ye yönlendir (RELOAD) ──
  //
  // Strateji (güvenilir + hızlı):
  //   1. tabloVeyaBosBekle: tablo render edilene kadar bekle
  //      (bu sürede _apiVeriBuffer paralelde dolabilir)
  //   2. Tablo geldiyse:
  //      a. _apiVeriBuffer dolmuşsa → anında işle (interceptor yakalamış)
  //      b. Buffer yoksa → scrapeYap(): tabloyu kaydırarak tüm satırları okur
  //   3. Boş sonuç: scrapeData=null → Otizm'e geç (bu ay Hekim'de veri yok)
  async function veriCekOtoFaz2(secAy, secYil) {
    _otoAktif = true;
    scrapeYapildi = false;

    try {
      panelMesajGoster('⏳ Tablo bekleniyor...');

      const ayYilStr = `${secYil}-${String(secAy + 1).padStart(2, '0')}`;
      // Otizm "Ay" filtresinin UYGULA'da set ettiği 3 parametre (372137 +
      // 372145 + yeni dbmfl). Değer: YYYY-MM.
      const ayFiltre = `${OTIZM_DONEM_WIDGET}=${ayYilStr}&${OTIZM_YAPILAN_WIDGET}=${ayYilStr}&${OTIZM_AY_WIDGET_YENI}=${ayYilStr}`;

      // Kayıtlı birim adı → kod: otizmde açılır listeden seçme adımını atlatır.
      // Otizm, hekim tablosu bitmeden BAŞLATILMAZ: aynı anda yüklemek tabloyu
      // geciktirip satır kaybına ya da zaman aşımına yol açıyor.
      const kodlar = await new Promise(r => {
        try { chrome.storage.local.get('otizmKodlari', s => r(s?.otizmKodlari || {})); } catch(e) { r({}); }
      });

      // Tablo veya boş sonuç bekle (API buffer paralelde birikebilir)
      const tabloSonuc = await tabloVeyaBosBekle(30000);

      let scrapeData = null;

      if (tabloSonuc !== 'bos') {
        if (_apiVeriBuffer) {
          // API interceptor yakalamış → anında işle
          panelMesajGoster('📊 API verisi işleniyor...');
          scrapeData = _birimMapToScrapeData(
            _apiVeriBuffer.birimMap,
            _apiVeriBuffer.toplamSatir,
            secAy, secYil
          );
        } else {
          // DOM okuma: tabloyu kaydırarak tüm satırları toplar
          panelMesajGoster('🔍 Tablo inceleniyor...');
          scrapeData = await scrapeYap(secAy, secYil);
        }
      }

      if (!scrapeData) {
        panelGuncelle('hata', tabloSonuc === 'bos'
          ? `SINA, ${AY_ISIM[secAy]} ${secYil} için sonuç döndürmedi.`
          : 'Hekim tablosu yüklenemedi veya zaman aşımı.');
        _otoAktif = false;
        return;
      }

      // Otizm path: DOM'daki link > constant
      const otizmLink = [...document.querySelectorAll('a')]
        .filter(a => a.offsetParent !== null)
        .find(a => a.textContent.trim().includes(OTIZM_EKRAN_METIN));
      const otizmPath = otizmLink
        ? new URL(otizmLink.href).pathname
        : new URL(OTIZM_URL).pathname;

      // Birim adları Hekim tablosundan gelir (birimOzet[].ad); Otizm AHB filtre
      // değerleriyle birebir aynıdır. AHB filtresiz çekim tüm birimlerin toplamını
      // verir (görevlendirmeli hekimde yanlış), bu yüzden birim birim okunur.
      let birimler = (scrapeData.birimOzet || [])
        .filter(b => b && b.ad && (b.bNo || b.bNo === 0))
        .map(b => ({ bNo: String(b.bNo), ad: b.ad }));
      if (!birimler.length) birimler = [{ bNo: 'birim', ad: null }];

      panelMesajGoster(birimler.length > 1
        ? `📅 Otizm — ${birimler.length} birim birlikte okunuyor...`
        : '📅 Otizm verisi okunuyor...');
      const okunan = await Promise.all(birimler.map(b =>
        otizmBirimOku(otizmPath, ayFiltre, b.ad, kodlar[b.ad])));

      // Kod kaydı yalnız güncel birimleri tutar
      const yeniKodlar = {};
      birimler.forEach((b, i) => { const k = okunan[i].kod || kodlar[b.ad]; if (b.ad && k) yeniKodlar[b.ad] = k; });
      try { chrome.storage.local.set({ otizmKodlari: yeniKodlar }); } catch(e) {}

      const sonuclar = {};
      birimler.forEach((b, i) => { if (okunan[i].kpi) sonuclar[b.bNo] = okunan[i].kpi; });
      const kalan = birimler.filter((b, i) => !okunan[i].kpi);

      if (!kalan.length) {
        _otizmBitir(scrapeData, secAy, secYil, sonuclar, []);
        _otoAktif = false;
        return;
      }

      // Yedek yol: okunamayan birimler sayfa yenilenerek tek tek çekilir
      const durum = { birimler: kalan, idx: 0, sonuclar, ayFiltre };
      try {
        sessionStorage.setItem('_asm_sd', JSON.stringify(scrapeData));
        sessionStorage.setItem('_asm_otz_path', otizmPath);
        sessionStorage.setItem('_asm_otz', JSON.stringify(durum));
        sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 3, secAy, secYil }));
      } catch(e) {}
      panelMesajGoster('📅 Otizm sayfasına geçiliyor...');
      window.location.href = _otizmBirimUrl(otizmPath, kalan[0], ayFiltre);

    } catch (e) {
      console.error('[SINA OTO Faz2]', e);
      panelGuncelle('hata');
      _otoAktif = false;
    }
  }

  // ── FAZ 3: Otizm KPI oku ─────────────────────────────────
  // İki mod:
  //  • Per-unit (görevlendirme, ≥2 birim): _asm_otz durumu var. Her reload'da
  //    aktif birimin KPI'sı okunur, biriktirilir; sonraki birim AHB filtreli
  //    URL ile açılır (reload). Tüm birimler bitince finalize.
  //  • Single (tek birim/görevlendirme yok): mevcut davranış (aggregate).
  // ── Otizm bilgilendirme modalını kapat ────────────────────
  // SINA Otizm ekranına YENİ bir "Otizm Tarama Performansı (OKUMADAN GEÇMEYİNİZ!)"
  // bilgilendirme modalı ekledi; TAMAM'a basılana kadar modal filtreyi ve KPI
  // widget'larını bloke ediyor → otizm "filtre kısmında takılıyor". Modal açıksa
  // (yalnız o modalda geçen "OKUMADAN GEÇMEYİNİZ" metniyle tespit) TAMAM'a bas.
  function otizmUyariKapat(doc) {
    try {
      if (!/OKUMADAN\s*GEÇMEY/i.test(doc.body?.innerText || '')) return false;
      const gorunur = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      const btn = [...doc.querySelectorAll('button, .v-btn, a')]
        .find(b => gorunur(b) && /^\s*tamam\s*$/i.test(b.textContent.trim()));
      if (btn) { btn.click(); return true; }
    } catch (e) {}
    return false;
  }

  // ── Otizm: zorunlu "Birim Kodu" filtresi ──────────────────
  // SINA, AHB + Ay yanında "Birim Kodu" seçilmeden KPI göstermiyor. AHB
  // filtresi uygulanmışken listede o birime ait TEK kod kalıyor. Birden fazla
  // kod varsa tahmin ETME (yanlış birimin verisi yazılır).
  async function otizmBirimKoduSec(al, timeout = 30000) {
    const son = Date.now() + timeout;
    const kutuBul = () => al().querySelector('[data-sh-id="sh-Birim Kodu-widgetSelectfilter"]');
    const gorunur = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

    while (Date.now() < son) {
      otizmUyariKapat(al());
      if (decodeURIComponent(al().location.href).includes('372133=')) return true;
      if (otizmVeriAl(al()) !== null) return true; // filtre istemeyen ekran

      const kutu = kutuBul();
      if (kutu) {
        if (kutu.querySelector('input')?.value) return true;
        (kutu.querySelector('.mdi-plus') || kutu.querySelector('input'))?.click();

        let kodlar = [];
        for (let i = 0; i < 16 && !kodlar.length; i++) {
          await bekle(300);
          const ov = [...al().querySelectorAll('.v-overlay--active')].at(-1);
          kodlar = ov ? [...ov.querySelectorAll('.v-list-item')]
            .filter(e => gorunur(e) && /^\d+$/.test(e.textContent.trim())) : [];
        }
        if (kodlar.length > 1) return false;
        if (kodlar.length === 1) {
          kodlar[0].click();
          for (let i = 0; i < 20; i++) {
            await bekle(300);
            if (decodeURIComponent(al().location.href).includes('372133=') || kutuBul()?.querySelector('input')?.value) return true;
          }
        }
        al().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      await bekle(500);
    }
    return false;
  }

  async function _otizmKpiOku(al, sure = 30000) {
    await bekle(500); // ilk SINA render
    if (!(await otizmBirimKoduSec(al, sure))) return null;

    // Art arda iki aynı okuma → değer oturdu
    const son = Date.now() + sure;
    let onceki = null;
    while (Date.now() < son) {
      otizmUyariKapat(al());
      const s = otizmVeriAl(al());
      if (s && onceki && s.hedef === onceki.hedef && s.yapilan === onceki.yapilan) return s;
      onceki = s;
      await bekle(700);
    }
    return null;
  }

  // ── Otizm: birimler görünmez çerçevelerde AYNI ANDA yüklenir ──
  // Süre sunucu sorgularında geçtiği için sırayla yüklemek beklemeyi katlıyordu.
  // Eklenti betikleri çerçevelerde çalışmaz (manifest'te all_frames yok).
  async function otizmCerceveOku(path, ayFiltre, ad, kod) {
    const f = document.createElement('iframe');
    // Ekran dışına taşınmaz ve gizlenmez: SINA görünmeyen bileşeni yüklemeyebilir
    f.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:900px;opacity:0;pointer-events:none;z-index:-1';
    f.tabIndex = -1;
    f.src = filtreliUrlOlustur(path, [
      ad && `${OTIZM_AHB_WIDGET}=${encodeURIComponent(ad)}`,
      kod && `${OTIZM_KOD_WIDGET}=${kod}`,
      ayFiltre
    ].filter(Boolean).join('&'));
    document.body.appendChild(f);
    try {
      const al = () => f.contentDocument;
      const kpi = await _otizmKpiOku(al, 60000);
      const yeniKod = kpi && decodeURIComponent(al().location.href).match(/372133=(\d+)/)?.[1];
      return { kpi, kod: yeniKod || null };
    } catch (e) {
      console.warn('[SINA] Otizm çerçevesi okunamadı', e);
      return { kpi: null, kod: null };
    } finally {
      f.remove();
    }
  }

  // Kayıtlı kod sonuç vermezse (ya da 0 hedef dönerse) kod listeden yeniden alınır
  async function otizmBirimOku(path, ayFiltre, ad, kod) {
    if (kod) {
      const s = await otizmCerceveOku(path, ayFiltre, ad, kod);
      if (s.kpi && s.kpi.hedef > 0) return s;
    }
    return otizmCerceveOku(path, ayFiltre, ad, null);
  }

  function _faz3Finalize(scrapeData, secAy, secYil, otizmSonuc, otizmBirimler, otizmHata) {
    const msg = { type: 'OTIZM_VERI_HAZIR', ay: secAy, yil: secYil,
                  otizm: otizmSonuc || { hedef: 0, yapilan: 0 } };
    if (otizmBirimler) msg.otizmBirimler = otizmBirimler; // { bNo:{hedef,yapilan} }
    // Hiç okunamadıysa 0/0 yazma — önceki kayıt korunur, panel uyarır
    if (otizmSonuc) {
      try { chrome.runtime.sendMessage(msg, () => { if (chrome.runtime.lastError) {} }); } catch(e) {}
    }

    // Birim-bazlı otizm map'i (panelde ayrı kart YOK — her birimin kendi
    // kartına eklenecek). Per-unit modda durum.sonuclar; single modda tek
    // birimin otizm'i birimOzet[0]'a map'lenir.
    const bOzet = scrapeData?.birimOzet || [];
    let otizmMap = otizmBirimler || null;
    if (!otizmMap && otizmSonuc && bOzet.length === 1 && bOzet[0]) {
      otizmMap = { [String(bOzet[0].bNo)]: otizmSonuc };
    }

    panelGuncelle('tamam', {
      birimOzet:    bOzet,
      ay:           secAy,
      yil:          secYil,
      toplamSatir:  scrapeData?.toplamSatir || 0,
      beklenen:     scrapeData?.beklenen    || 0,
      otizmBirimler: otizmMap, // { bNo:{hedef,yapilan} } | null
      otizmHata
    });
    try {
      chrome.runtime.sendMessage({ type: 'SINA_HARICI_TAMAM' }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch(_) {}
  }

  function _otizmBirimUrl(path, birim, ayFiltre) {
    return filtreliUrlOlustur(path, birim.ad
      ? `${OTIZM_AHB_WIDGET}=${encodeURIComponent(birim.ad)}&${ayFiltre}`
      : ayFiltre);
  }

  function _otizmBitir(scrapeData, secAy, secYil, sonuclar, hatalar) {
    const degerler = Object.values(sonuclar);
    const hicYok = !degerler.length;
    // Okunamayan birim 0 kalır: listeden çıkarılırsa arka plan ona TÜM
    // birimlerin toplamını gösterir. Panelde ayrıca uyarılır.
    if (!hicYok) for (const bNo of hatalar) sonuclar[bNo] = { hedef: 0, yapilan: 0 };
    _otizmSonuc = hicYok ? null : {
      hedef:   degerler.reduce((n, v) => n + (v.hedef || 0), 0),
      yapilan: degerler.reduce((n, v) => n + (v.yapilan || 0), 0)
    };
    const birimBazli = !hicYok && !sonuclar.birim; // 'birim': hekim tablosunda birim yok
    _faz3Finalize(scrapeData, secAy, secYil, _otizmSonuc, birimBazli ? sonuclar : null,
      hatalar.length ? hatalar.join(', ') : null);
  }

  // ── FAZ 3: yedek yol — her yenilemede bir birim okunur ────
  async function veriCekOtoFaz3(secAy, secYil) {
    _otoAktif = true;
    try {
      const durum = JSON.parse(sessionStorage.getItem('_asm_otz') || 'null');
      if (!durum?.birimler?.length) { panelGuncelle('hata'); return; }

      const bu = durum.birimler[durum.idx];
      panelMesajGoster(`📊 Otizm — birim ${durum.idx + 1}/${durum.birimler.length} okunuyor...`);
      const kpi = await _otizmKpiOku(() => document);
      if (kpi) durum.sonuclar[bu.bNo] = kpi;
      else (durum.hatalar = durum.hatalar || []).push(bu.bNo);
      durum.idx++;

      if (durum.idx < durum.birimler.length) {
        sessionStorage.setItem('_asm_otz', JSON.stringify(durum));
        sessionStorage.setItem('_asm_faz', JSON.stringify({ faz: 3, secAy, secYil }));
        const path = sessionStorage.getItem('_asm_otz_path') || new URL(OTIZM_URL).pathname;
        window.location.href = _otizmBirimUrl(path, durum.birimler[durum.idx], durum.ayFiltre);
        return;
      }

      const scrapeData = JSON.parse(sessionStorage.getItem('_asm_sd') || 'null');
      for (const k of ['_asm_sd', '_asm_otz', '_asm_otz_path']) sessionStorage.removeItem(k);
      _otizmBitir(scrapeData, secAy, secYil, durum.sonuclar, durum.hatalar || []);
    } catch (e) {
      console.error('[SINA OTO Faz3]', e);
      panelGuncelle('hata');
    } finally {
      _otoAktif = false;
    }
  }

  // ── Panel DOM ─────────────────────────────────────────────

  function panelOlustur() {
    if (document.getElementById('sina-panel')) return;

    const toggle = document.createElement('button');
    toggle.id = 'sina-panel-toggle';
    toggle.title = 'ASM Çözüm Paneli';
    toggle.textContent = _panelAcik ? '◀' : '▶';
    if (_panelAcik) {
      toggle.classList.add('panel-acik');
      toggle.style.transform = `translateY(-50%) translateX(-${_panelGenislik}px)`;
    }
    document.body.appendChild(toggle);

    const panel = document.createElement('div');
    panel.id = 'sina-panel';
    panel.style.width = _panelGenislik + 'px';
    if (_panelAcik) panel.classList.add('panel-acik');
    panel.innerHTML = `
      <div id="sina-panel-header" class="tema-yukleniyor">
        <span class="sina-header-ikon">📋</span>
        <span class="sina-header-baslik">HYP Yardımcısı — ASM Çözüm</span>
      </div>
      <div id="sina-panel-body">
        <div class="sina-spinner-wrap">
          <div class="sina-spinner"></div>
          <span>Hazırlanıyor...</span>
        </div>
      </div>
      <div id="sina-panel-footer"></div>
    `;
    document.body.appendChild(panel);

    toggle.addEventListener('click', () => {
      _panelAcik = !_panelAcik;
      panel.classList.toggle('panel-acik', _panelAcik);
      toggle.classList.toggle('panel-acik', _panelAcik);
      toggle.textContent = _panelAcik ? '◀' : '▶';
      toggle.style.transform = _panelAcik
        ? `translateY(-50%) translateX(-${_panelGenislik}px)`
        : 'translateY(-50%)';
    });
  }

  // ── Panel Mesaj (veri çekilirken) ────────────────────
  function panelMesajGoster(mesaj) {
    const body   = document.getElementById('sina-panel-body');
    const footer = document.getElementById('sina-panel-footer');
    if (!body) return;
    _headerAyarla('tema-yukleniyor', '⏬', 'SINA Taranıyor...');
    if (footer) footer.innerHTML = '';
    body.innerHTML = `
      <div class="sina-spinner-wrap">
        <div class="sina-spinner"></div>
        <span>${mesaj}</span>
      </div>`;
  }

  // ── Panel İçeriği ─────────────────────────────────────────
  function _toggleRenk(renk) {
    const t = document.getElementById('sina-panel-toggle');
    if (t) t.style.background = renk;
  }

  function _headerAyarla(temaClass, ikon, baslik, ekstra) {
    const h = document.getElementById('sina-panel-header');
    if (!h) return;
    h.className = temaClass;
    h.innerHTML = `
      <span class="sina-header-ikon">${ikon}</span>
      <span class="sina-header-baslik">${baslik}</span>
      ${ekstra || ''}
    `;
  }

  function _ayYilSeciciHTML() {
    const simdi = new Date();
    const suAnki = { ay: simdi.getMonth(), yil: simdi.getFullYear() };

    // Yıl seçenekleri: 2021'den bu yıla
    let yilOpts = '';
    for (let y = 2021; y <= suAnki.yil; y++) {
      yilOpts += `<option value="${y}" ${y === _secYil ? 'selected' : ''}>${y}</option>`;
    }

    // Ay seçenekleri: bu yıl ise mevcut aya kadar, diğer yıllar hepsi
    let ayOpts = '';
    const maxAy = _secYil === suAnki.yil ? suAnki.ay : 11;
    for (let a = 0; a <= maxAy; a++) {
      ayOpts += `<option value="${a}" ${a === _secAy ? 'selected' : ''}>${AY_ISIM[a]}</option>`;
    }

    return `
      <div class="sina-sec-wrap">
        <div class="sina-sec-satir">
          <label class="sina-sec-etiket">Yıl</label>
          <select class="sina-sec-input" id="sina-sec-yil">${yilOpts}</select>
        </div>
        <div class="sina-sec-satir">
          <label class="sina-sec-etiket">Ay</label>
          <select class="sina-sec-input" id="sina-sec-ay">${ayOpts}</select>
        </div>
      </div>`;
  }

  function _seciciOlaylariBagla() {
    const simdi = new Date();
    const yilEl = document.getElementById('sina-sec-yil');
    const ayEl  = document.getElementById('sina-sec-ay');
    if (!yilEl || !ayEl) return;

    yilEl.addEventListener('change', () => {
      _secYil = parseInt(yilEl.value);
      // Bu yılsa ay seçeneklerini güncelle
      const maxAy = _secYil === simdi.getFullYear() ? simdi.getMonth() : 11;
      if (_secAy > maxAy) _secAy = maxAy;
      let ayOpts = '';
      for (let a = 0; a <= maxAy; a++) {
        ayOpts += `<option value="${a}" ${a === _secAy ? 'selected' : ''}>${AY_ISIM[a]}</option>`;
      }
      ayEl.innerHTML = ayOpts;
    });

    ayEl.addEventListener('change', () => {
      _secAy = parseInt(ayEl.value);
    });
  }

  // Showcases başlangıç sayfasına dön + bekle paneline geç
  function _yeniHedefBtn(ekstraClass) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = '📥 Yeni Hedef Çek';
    btn.addEventListener('click', () => {
      panelGuncelle('bekle');
      const link = document.querySelector('a[href*="/showcases"]');
      if (link) link.click();
      else window.location.href = SHOWCASE_URL;
    });
    return btn;
  }

  // HYP sekmesi varsa aktive et, yoksa yeni aç
  function _hypGitBtn(ekstraClass) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = '🏥 HYP\'ye Git →';
    btn.addEventListener('click', () => {
      try { chrome.runtime.sendMessage({ type: 'HYP_SEKME_AC' }); } catch(_) {}
    });
    return btn;
  }

  // Seçili ay/yıl için çekimi başlatan tuş (bekle: Hedefleri Çek, uyarı: Tekrar Dene)
  function _cekBtn(metin, ekstraClass) {
    const btn = document.createElement('button');
    btn.className = `sina-btn ${ekstraClass}`;
    btn.textContent = metin;
    btn.addEventListener('click', () => {
      if (_otoAktif) return;
      veriCekOto(_secAy, _secYil);
    });
    return btn;
  }

  function panelGuncelle(durum, veri) {
    const body   = document.getElementById('sina-panel-body');
    const footer = document.getElementById('sina-panel-footer');
    if (!body || !footer) return;

    footer.innerHTML = '';

    // ── Giriş sayfası ──────────────────────────────────────
    if (durum === 'giris') {
      _headerAyarla('tema-giris', '🔐', 'HYP Yardımcısı — ASM Çözüm');
      _toggleRenk('#636e72');
      body.innerHTML = `
        <div class="sina-giris-ikon">🔐</div>
        <div class="sina-giris-mesaj">
          Veri çekmek için<br>
          <b>SİNA'ya giriş yapınız</b>
        </div>`;
      return;
    }

    // ── Bekle (Idle) — Ay/Yıl seçici ─────────────────────
    if (durum === 'bekle') {
      _headerAyarla('tema-normal', '📋', 'HYP Yardımcısı — ASM Çözüm');
      _toggleRenk('#2980b9');
      body.innerHTML = _ayYilSeciciHTML();
      _seciciOlaylariBagla();

      footer.appendChild(_cekBtn('📥 Hedefleri Çek', 'sina-btn-yesil'));
      return;
    }

    // ── Hata ───────────────────────────────────────────────
    if (durum === 'hata') {
      _headerAyarla('tema-hata', '⚠️', 'Veri Alınamadı');
      _toggleRenk('#e74c3c');
      body.innerHTML = `<div class="sina-hata-mesaj">${veri || 'Tablo yüklenemedi veya zaman aşımı.'}</div>`;

      footer.appendChild(_cekBtn('🔄 Tekrar Dene', 'sina-btn-kirmizi'));
      return;
    }

    // ── Tamam (veri alındı) ────────────────────────────────
    if (durum === 'tamam') {
      const { birimOzet, ay, yil, toplamSatir, beklenen, otizmBirimler, otizmHata } = veri;
      const satirPill = toplamSatir > 0
        ? `<span class="sina-satir-pill">✓ ${toplamSatir}/${beklenen} satır</span>` : '';

      const eksik = !!otizmHata || toplamSatir < beklenen;
      if (eksik) {
        _headerAyarla('tema-uyari', '⚠️', 'Veri Eksik Alındı', satirPill);
        _toggleRenk('#e67e22');
      } else {
        _headerAyarla('tema-tamam', '✅', 'SINA Verisi Alındı', satirPill);
        _toggleRenk('#27ae60');
      }

      // Otizm AYRI kart olarak GÖSTERİLMEZ — her birimin otizm yapılan/hedef'i
      // o birimin kendi PP kartındaki sayılara eklenir (yüzde yeniden hesaplanır).
      const oMap = (otizmBirimler && typeof otizmBirimler === 'object') ? otizmBirimler : {};

      let kartlar = '';
      if (birimOzet && birimOzet.length > 0) {
        kartlar = birimOzet.map(b => {
          const o = oMap[String(b.bNo)] || null;
          const oH = o ? (o.hedef   || 0) : 0;
          const oY = o ? (o.yapilan || 0) : 0;
          const hedef   = (b.hedef   || 0) + oH;   // PP + Otizm
          const yapilan = (b.yapilan || 0) + Math.min(oY, oH);
          // Yuvarlama HYP panelindeki özetle aynı
          const yuzde   = hedef > 0 ? Math.round((yapilan / hedef) * 100) : 0;
          // HYP hedef panelindeki kartla aynı düzen
          const renk  = yuzde >= _khtEsik.khtYesil ? 'yesil' : yuzde >= _khtEsik.khtMavi ? 'mavi' : 'kirmizi';
          return `
          <div class="sina-kart sina-kart-${renk}">
            <div class="sina-kart-baslik">
              <span class="sina-kart-tur">${b.bNo} AHB Aylık Hedefler</span>
              <span class="sina-progress-yuzde ${renk}">%${yuzde}</span>
            </div>
            <div class="sina-progress-wrap">
              <div class="sina-progress-bar">
                <div class="sina-progress-dolu ${renk}" style="width:${yuzde}%"></div>
              </div>
            </div>
            <div class="sina-kart-detay">
              <span>📊 Hedef: <b>${hedef}</b></span>
              <span>✅ Yapılan: <b>${yapilan}</b></span>
              ${o ? `<span>🧩 Otizm: <b>${oY}/${oH}</b></span>` : ''}
            </div>
          </div>`;
        }).join('');
      }

      body.innerHTML = `
        <div class="sina-durum-satir">
          <span>📅 ${AY_ISIM[ay]} ${yil}</span>
          <span>${birimOzet?.length || 0} birim</span>
        </div>
        ${kartlar}
        ${otizmHata ? `<div class="sina-durum-satir" style="color:#c0392b">⚠️ Otizm okunamadı: ${otizmHata === 'birim' ? 'veri gelmedi' : 'birim ' + otizmHata}.</div>` : ''}`;

      if (eksik) {
        footer.appendChild(_cekBtn('🔄 Tekrar Dene', 'sina-btn-turuncu'));
        footer.appendChild(_hypGitBtn('sina-btn-mavi'));
      } else {
        footer.appendChild(_yeniHedefBtn('sina-btn-mavi'));
        footer.appendChild(_hypGitBtn('sina-btn-kirmizi'));
      }
    }
  }

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      // HYP'ten gelen harici scrape isteği (mevcut SINA sekmesi için)
      if (msg.type === 'SCRAPE_TALEP_HARICI') {
        if (_otoAktif) return;
        if (loginSayfasiMi()) return; // login sonrası sayfa yenilenince SINA_HARICI_KONTROL devreye girer
        veriCekOto(msg.ay, msg.yil);
      }
    });
  } catch(e) {}

  // API interceptor olayını sayfa yüklenir yüklenmez yakala (basla() gecikmesinden önce)
  // Faz 2'de tablo yüklendikten sonra buffer'dan okunur → sanal scroll sorunu yok
  document.addEventListener('__sina_api_veri__', function(e) {
    if (e.detail?.toplamSatir > 0) {
      _apiVeriBuffer = e.detail;
    }
  });

  // ── Başlat ───────────────────────────────────────────────
  const basla = () => {

    // Auth sayfasında (/auth/login, /auth/sso-login): panel iskeletini
    // göster ama navigasyon/scrape/SINA_HARICI tetikleme — OAuth redirect
    // zinciri content script tarafından da bozulmasın. SPA ile veri
    // sayfasına geçince _routeIzle basla()'yı tekrar çağırır.
    if (_authSayfasiMi()) {
      ayarlarYukle((ayarlar) => { panelHazirla(ayarlar); panelGuncelle('giris'); });
      return;
    }

    function ayarlarYukle(cb) {
      try {
        chrome.storage.local.get('hypAyarlar', (r) => {
          if (chrome.runtime.lastError) { cb({}); return; }
          cb(r?.hypAyarlar || {});
        });
      } catch(e) { cb({}); }
    }

    function panelHazirla(ayarlar, secAy, secYil) {
      _panelGenislik = Math.max(ayarlar.sinaPanelGenislik || 300, 300);
      _khtEsik       = { ..._khtEsik, ...(ayarlar.ozetEsik || {}) };
      _panelAcik     = ayarlar.sinaPanelAcik !== undefined ? ayarlar.sinaPanelAcik : true;
      _secAy  = secAy  !== undefined ? secAy  : new Date().getMonth();
      _secYil = secYil !== undefined ? secYil : new Date().getFullYear();
      panelOlustur();
    }

    function normalBaslangic(ayarlar) {
      panelHazirla(ayarlar);
      _girisEkrani = loginSayfasiMi();
      if (_girisEkrani) { panelGuncelle('giris'); return; }
      panelGuncelle('bekle');
    }

    // ── sessionStorage ile faz tespiti (senkron — async bekleme yok) ──
    // SINA'nın Vue Router'ı sayfa yüklenirken hash'i siliyor (history.replaceState).
    // sessionStorage ise reload'da korunur ve senkron okunur → güvenilir.
    //
    // Faz 1 → sessionStorage._asm_faz = {faz:2, secAy, secYil} → hekim URL → RELOAD
    // Faz 2 → sessionStorage._asm_faz = {faz:3, secAy, secYil} → otizm URL → RELOAD
    // Faz 3 → sessionStorage._asm_sd  = scrapeData (ayrı key)
    let fazDurum = null;
    try {
      const raw = sessionStorage.getItem('_asm_faz');
      if (raw) {
        fazDurum = JSON.parse(raw);
        sessionStorage.removeItem('_asm_faz'); // bir sonraki reload'da tekrar tetiklenmesin
      }
    } catch(e) {}

    if (fazDurum && (fazDurum.faz === 2 || fazDurum.faz === 3)) {
      const { faz, secAy, secYil } = fazDurum;

      if (loginSayfasiMi()) {
        ayarlarYukle((ayarlar) => { panelHazirla(ayarlar); panelGuncelle('giris'); });
        return;
      }

      ayarlarYukle((ayarlar) => {
        panelHazirla(ayarlar, secAy, secYil);
        if (faz === 2) {
          veriCekOtoFaz2(secAy, secYil);
        } else {
          veriCekOtoFaz3(secAy, secYil);
        }
      });
      return;
    }

    // Faz state yoksa: önce harici talep var mı diye sor
    ayarlarYukle((ayarlar) => {
      try {
        chrome.runtime.sendMessage({ type: 'SINA_HARICI_KONTROL' }, (talep) => {
          if (chrome.runtime.lastError || !talep || talep.ay === undefined) {
            normalBaslangic(ayarlar);
            return;
          }
          // HYP'ten gelen harici scrape talebi
          panelHazirla(ayarlar, talep.ay, talep.yil);
          _girisEkrani = loginSayfasiMi();
          if (_girisEkrani) {
            // Giriş yapılınca sayfa yenilenir → basla() tekrar çalışır → harici kontrol tekrar tetiklenir
            panelGuncelle('giris');
            return;
          }
          veriCekOto(talep.ay, talep.yil);
        });
      } catch(_) {
        normalBaslangic(ayarlar);
      }
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(basla, 800));
  } else {
    setTimeout(basla, 800);
  }

  // ── SPA Route Izleyici ──────────────────────────────────────
  // SINA Vue Router ile SSO sonrası /auth/sso-login → veri sayfasına
  // sayfa YENİLENMEDEN geçer. Content script yeniden enjekte olmaz,
  // bu yüzden basla() tekrar tetiklenmez ve panel belirmez.
  // location.pathname poll + popstate ile auth→veri geçişini yakala;
  // basla() tekrar çağrılır (panelOlustur idempotent — mevcut
  // #sina-panel varsa yeniden oluşturmaz). Interceptor (MAIN world)
  // manifest exclude ile /auth/* dışında tutulur — OAuth bozulmaz.
  let _sonPath = location.pathname;
  function _routeIzle() {
    if (location.pathname === _sonPath) return;
    const oncekiAuth = /^\/auth(\/|$)/i.test(_sonPath);
    _sonPath = location.pathname;
    if (oncekiAuth && !_authSayfasiMi()) {
      setTimeout(basla, 600);
    }
  }
  window.addEventListener('popstate', _routeIzle);
  // Perf: sekme arka plandayken yoklama yapma; popstate zaten anında
  // yakalar, görünür olunca _routeIzle bir kez çalışıp farkı kapatır.
  setInterval(() => { if (!document.hidden) _routeIzle(); }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) _routeIzle();
  });

})();