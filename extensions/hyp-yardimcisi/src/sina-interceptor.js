// ============================================================
// sina-interceptor.js — MAIN world (sayfa JS context'i)
//
// SINA'nın kendi tablo yanıtlarını okur ve sina-content.js'e iletir. İstek göndermez, yanıtı değiştirmez.
// Sunucu satırların toplam sayısını da bildirir; böylece tablonun eksiksiz geldiği tahminle değil sayıyla bilinir.
//
// Olay: __sina_api_veri__, içeriği JSON metni (Firefox sayfanın nesnelerine erişimi kısıtlar)
//   { cerceve, suzgec: [süzgeç değerleri], basliklar, satirlar, toplam }
//   cerceve: eklentinin açtığı görünmez çerçevenin adı, sayfanın kendisi için ''
// ============================================================

(function () {
  'use strict';

  // SINA SSO/OAuth login akışına KESİNLİKLE karışma. /auth/* sayfalarında
  // (login, sso-login, callback) fetch patch'lenmemeli — aksi halde
  // OAuth code-exchange bozulur ("GET metoduna izin verilmiyor", giriş
  // engellenir). Manifest exclude_matches ana koruma; bu, edge/SPA için.
  if (/^\/auth(\/|$)/i.test(location.pathname)) return;

  // Çerçevede yalnız eklentinin açtıklarında çalışır (sina-maas.js)
  const cerceve = window === window.top ? '' : window.frameElement?.name ?? '';
  if (window !== window.top && !cerceve.startsWith('asm-')) return;

  const YANIT = /\/pivot_table_data\/([^/?]+)\/(headers\/measure|headers\/datacell|headers\/row|init_composite|data\/flat)(?=[/?]|$)/;
  const tablolar = {}; // tablo kimliği → { sutunlar, suzgec, sayfalar: { ilk satır no: satırlar }, alanlar, toplam }

  function suzgecDegerleri(adres) {
    const metin = new URL(adres, location.origin).searchParams.get('filters') || '';
    return metin.split('&').map((p) => decodeURIComponent(p.slice(p.indexOf('=') + 1)));
  }

  // Bir yanıttaki satırlar: { alanlar, satirlar: [(sutunlar) => hücreler] }. Tanınmayan biçimde null.
  function satirlariCoz(tur, v, b) {
    if (v.void_measure_ids?.length) return null; // SINA bazı sütunları vermemiş
    const olculer = (kayit) => (sutunlar) => sutunlar.map((_, i) => kayit['m' + i] ?? null);
    if (tur === 'data/flat') return { alanlar: [], satirlar: v.data.map((r) => (sutunlar) => sutunlar.map((s) => r[s.id] ?? null)) };
    if (b.flat_rows) return { alanlar: b.dimension_field_names, satirlar: b.flat_rows.map((r, i) => (sutunlar) => [...r, ...olculer(b.measure_data[i])(sutunlar)]) };
    // Açılır kapanır tablo (il > ilçe > birim): ilk kayıt genel toplamdır, içinde yalnız sayılar bulunur
    const ilk = v.initial_data?.[0];
    if (tur !== 'init_composite') return null;
    if (!b.total_count) return { alanlar: [], satirlar: [] };
    return ilk && Object.keys(ilk).every((k) => /^m\d+$/.test(k)) ? { alanlar: [], satirlar: [olculer(ilk)], toplam: 1 } : null;
  }

  function yanitIsle(adres, kimlik, tur, v) {
    const t = tablolar[kimlik] ??= { sayfalar: {} };
    if (tur === 'headers/measure' || tur === 'headers/datacell') t.sutunlar = v.map(({ id, title }) => ({ id, ad: title }));
    else {
      const b = tur === 'init_composite' ? v.row_headings : v;
      const cozulen = b && satirlariCoz(tur, v, b);
      if (!cozulen) return;
      const suzgec = suzgecDegerleri(adres);
      if (!b.offset) Object.assign(t, { suzgec, sayfalar: {}, alanlar: cozulen.alanlar }); // yeni sorgu
      else if (JSON.stringify(suzgec) !== JSON.stringify(t.suzgec)) return; // önceki süzgecin geç gelen parçası
      t.sayfalar[b.offset || 0] = cozulen.satirlar;
      t.toplam = cozulen.toplam ?? b.total_count;
    }
    if (!t.sutunlar || t.toplam === undefined) return;

    const satirlar = Object.keys(t.sayfalar).sort((a, b) => a - b).flatMap((k) => t.sayfalar[k]).map((r) => r(t.sutunlar));
    (cerceve ? window.parent : window).document.dispatchEvent(new CustomEvent('__sina_api_veri__', {
      detail: JSON.stringify({ cerceve, suzgec: t.suzgec, basliklar: [...t.alanlar, ...t.sutunlar.map((s) => s.ad)], satirlar, toplam: t.toplam })
    }));
  }

  window.fetch = new Proxy(window.fetch, {
    apply(hedef, buNesne, args) {
      const sonuc = Reflect.apply(hedef, buNesne, args);
      try {
        const adres = String(args[0]?.url ?? args[0]);
        const [, kimlik, tur] = adres.match(YANIT) ?? [];
        if (kimlik && cerceve) window.frameElement.dataset.sorgu = '1'; // ekran açıldı, tablo istendi
        if (kimlik) sonuc.then((yanit) => yanit.ok && yanit.clone().json().then((v) => yanitIsle(adres, kimlik, tur, v))).catch(() => {});
      } catch {}
      return sonuc;
    }
  });

  // ── Vue Router URL Push Köprüsü (MAIN world) ────────────────
  // sina-content.js (isolated) __ASM_ROUTER_PUSH__ gönderir;
  // bu handler Vue Router'ı kullanarak sayfa yenilenmeden filtreli URL'ye navigasyon yapar.
  //
  // filtre : "WIDGET_ID1=DEGER1&WIDGET_ID2=DEGER2" — query object'e taşınır
  // path   : hedef path (filtre yoksa sadece navigasyon)
  //
  // router.push({ path, query: { filters: filtre } }) formatı:
  //   → Vue Router $route.query.filters = "ID1=DEGER1&ID2=DEGER2"
  //   → SINA bileşeni bu query'i izleyip filtreleri uygular
  //   → dropdown etkileşimi gerekmez, çok daha hızlı
  document.addEventListener('__ASM_ROUTER_PUSH__', function (e) {
    try {
      // Vue 3 app instance: data-v-app attr veya #app üzerinden
      const appEl = document.querySelector('[data-v-app]') || document.getElementById('app');
      const router = appEl?.__vue_app__?.config?.globalProperties?.$router;
      const istek  = JSON.parse(e.detail || '{}');
      const filtre = istek.filtre || '';
      const path   = istek.path   || window.location.pathname;

      if (router) {
        // SINA URL formatı: ?filters=ID=VAL%26ID=VAL
        // (= encode edilmez, & encode edilir %26 olarak)
        // router.push'a tam path string verilirse Vue Router re-encode yapmaz → SINA uyumlu
        const queryStr = filtre
          ? ('?filters=' + filtre.replace(/&/g, '%26'))
          : '';
        router.push(path + queryStr).catch(function () {});
        setTimeout(function () {
          document.dispatchEvent(new CustomEvent('__ASM_ROUTER_PUSH_DONE__', { detail: true }));
        }, 200);
      } else {
        document.dispatchEvent(new CustomEvent('__ASM_ROUTER_PUSH_DONE__', { detail: false }));
      }
    } catch (err) {
      document.dispatchEvent(new CustomEvent('__ASM_ROUTER_PUSH_DONE__', { detail: false }));
    }
  });

})();
