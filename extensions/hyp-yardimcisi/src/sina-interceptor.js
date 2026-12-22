// ============================================================
// sina-interceptor.js — MAIN world (sayfa JS context'i)
//
// XHR ve fetch'i patch ederek SINA API yanıtlarını yakalar,
// CustomEvent ile ISOLATED world'deki sina-content.js'e iletir.
// ============================================================

(function () {
  'use strict';

  // SINA SSO/OAuth login akışına KESİNLİKLE karışma. /auth/* sayfalarında
  // (login, sso-login, callback) fetch/XHR patch'lenmemeli — aksi halde
  // OAuth code-exchange bozulur ("GET metoduna izin verilmiyor", giriş
  // engellenir). Manifest exclude_matches ana koruma; bu, edge/SPA için.
  if (/^\/auth(\/|$)/i.test(location.pathname)) return;

  // NOT: Bu fonksiyon sina-content.js'de de tanımlı. MAIN world izolasyonu nedeniyle
  // paylaşım mümkün değil; mantık değişirse her iki dosyada da güncellenmeli.
  function birimNumarasi(ad) {
    const m = (ad + '').match(/\b(\d+)\s*nolu/i);
    return m ? m[1] : (ad + '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function apiYanitIsle(url, responseText) {
    let data;
    try { data = JSON.parse(responseText); } catch { return; }

    let satirlar = null;
    if (Array.isArray(data))                   satirlar = data;
    else if (Array.isArray(data?.data))        satirlar = data.data;
    else if (Array.isArray(data?.result?.data)) satirlar = data.result.data;
    else if (Array.isArray(data?.rows))        satirlar = data.rows;

    if (!satirlar || satirlar.length === 0) return;

    const ilk     = satirlar[0];
    const anahtarlar = Object.keys(ilk);

    const birimAdi_key = anahtarlar.find(k =>
      /birim.?ad[iı]/i.test(k) || /organization/i.test(k) || /unit.?name/i.test(k)
    );
    const hastalik_key = anahtarlar.find(k =>
      /kronik|hastalik|disease|chronic/i.test(k)
    );
    const gereken_key = anahtarlar.find(k =>
      /gereken|target|hedef|required|monthly/i.test(k)
    );
    const yapilan_key = anahtarlar.find(k =>
      /yapilan|done|actual|completed|performed/i.test(k) && !/gereken|target/i.test(k)
    );
    // "Devreden" — önceki dönemden devreden sayı (HYP panelde %10 eşik kuralı).
    // Bulunamazsa devir 0 → graceful (eski API şeması da çalışır).
    const devir_key = anahtarlar.find(k =>
      /devreden|devir|carry|transfer/i.test(k) && !/y[uü]zde|percent|oran/i.test(k)
    );

    if (!hastalik_key || !gereken_key) return;

    const birimMap = {};
    let toplamSatir = 0;

    for (const satir of satirlar) {
      const birimAd    = birimAdi_key ? (satir[birimAdi_key] + '').trim() : 'varsayilan';
      const hastalik   = (satir[hastalik_key] + '').trim().toUpperCase();
      const gereken    = parseInt(satir[gereken_key], 10);
      const yapilan    = yapilan_key ? parseInt(satir[yapilan_key], 10) : 0;
      const devir      = devir_key ? parseInt(satir[devir_key], 10) : 0;

      if (!hastalik || isNaN(gereken)) continue;

      const birimNo = birimNumarasi(birimAd);
      if (!birimMap[birimNo]) birimMap[birimNo] = { _tam: birimAd };
      birimMap[birimNo][hastalik] = {
        aylikGereken: gereken,
        yapilan:      isNaN(yapilan) ? 0 : yapilan,
        devir:        isNaN(devir)   ? 0 : devir
      };
      toplamSatir++;
    }

    if (toplamSatir === 0) return;

    // CustomEvent ile content script'e gönder
    // document üzerinden gönderilir → isolated world content script dinleyebilir
    document.dispatchEvent(new CustomEvent('__sina_api_veri__', {
      detail: { birimMap, toplamSatir, url }
    }));
  }

  // ---- XHR patch (Proxy — .name ve .toString() native görünür) ----
  const OrigXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = new Proxy(OrigXHR, {
    construct(target, args) {
      const xhr = new target(...args);
      let _url = '';
      const origOpen = xhr.open.bind(xhr);
      xhr.open = function (method, url, ...rest) {
        _url = url;
        return origOpen(method, url, ...rest);
      };
      xhr.addEventListener('load', function () {
        try {
          if (_url && (xhr.responseType === '' || xhr.responseType === 'text')) {
            const t = xhr.responseText;
            if (t && (t.trimStart()[0] === '{' || t.trimStart()[0] === '[')) {
              apiYanitIsle(_url, t);
            }
          }
        } catch {}
      });
      return xhr;
    }
  });

  // ---- Fetch patch (Proxy — .toString() native görünür) ----
  const origFetch = window.fetch;
  window.fetch = new Proxy(origFetch, {
    apply(target, thisArg, args) {
      return Reflect.apply(target, thisArg, args).then(resp => {
        try {
          // Content-Type kontrolü: sadece JSON yanıtları klonla.
          const ct = resp.headers.get('content-type') || '';
          if (ct.includes('json') || ct.includes('javascript')) {
            const url = typeof args[0] === 'string' ? args[0]
              : args[0] instanceof Request ? args[0].url : '';
            resp.clone().text().then(t => {
              if (t && (t.trimStart()[0] === '{' || t.trimStart()[0] === '[')) {
                apiYanitIsle(url, t);
              }
            }).catch(() => {});
          }
        } catch {}
        return resp;
      });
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
      const filtre = e.detail?.filtre || '';
      const path   = e.detail?.path   || window.location.pathname;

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
