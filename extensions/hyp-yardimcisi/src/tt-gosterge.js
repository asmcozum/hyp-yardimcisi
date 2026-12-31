// ============================================================
// tt-gosterge.js — TT (tarama-takip katsayısı), HYP ve KHT göstergelerinin rengi ve yazısı
// HYP paneli, maaş sayfası ve ayarlar aynı kuralı kullanır. Hesap tt-hesap.js içindedir.
// Kırmızı: alt hedefin altında. Yeşil: üst hedefe ya da birimin alabileceği en yüksek TT'ye ulaştı. Mavi: arada.
// Ayar: hypAyarlar.ttEsik = { alt, ust }; ust boşsa (null) alınabilecek en yüksek TT kullanılır.
// HYP ve KHT yüzdeleri: hypAyarlar.ozetEsik (yeşil ve mavi alt sınırı; mavinin altı kırmızı).
// ============================================================
globalThis.asmTT = (() => {
  const VARSAYILAN = { alt: 1, ust: null }, PAY = 1e-6; // PAY: altı hane yuvarlamasının payı
  const VARSAYILAN_OZET = { hypYesil: 90, hypMavi: 45, khtYesil: 90, khtMavi: 70 };
  const hane = (n, h) => n.toLocaleString('tr-TR', { minimumFractionDigits: h, maximumFractionDigits: h });
  return {
    VARSAYILAN, VARSAYILAN_OZET,
    yuzdeRenk: (yuzde, yesil, mavi) => (yuzde >= yesil ? 'yesil' : yuzde >= mavi ? 'mavi' : 'kirmizi'),
    tam: (n) => hane(n, 6), // bordrodaki gibi altı hane
    renk(tt, tavan, esik) {
      const { alt, ust } = { ...VARSAYILAN, ...esik };
      if (tt >= Math.min(tavan, ust ?? tavan) - PAY) return 'yesil';
      return tt < alt - PAY ? 'kirmizi' : 'mavi';
    },
    // Ulaşılmamış TT aşağı yuvarlanır: 1,499 "1,50" görünmesin
    metin: (tt, tavan) => ({ tt: hane(tt >= tavan - PAY ? tavan : Math.floor((tt + PAY) * 100) / 100, 2), tavan: hane(tavan, 2) }),
  };
})();
