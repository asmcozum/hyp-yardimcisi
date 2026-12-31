// ============================================================
// ortak.js — Ay anahtarı ve birim numarasının ortak yazımı
// Saklanan kayıtların adı ve SINA süzgeçleri bu yazıma bağlıdır; her yerde aynı işlev kullanılır.
// İçerik betiklerinde manifest.json, öbürlerinde import ile yüklenir.
// ============================================================
globalThis.asmOrtak = (() => {
const NOLU = /\b(\d+)\s*\.?\s*no\s*[.'’]?\s*lu/i;
const sadeKelimeler = (s) => s.toLocaleUpperCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z]+/).filter(Boolean);
return {
  // ay 0-bazlı: (0, 2026) → "2026-01"
  ayAnahtari: (ay, yil, ayrac = '-') => `${yil}${ayrac}${String(ay + 1).padStart(2, '0')}`,
  // Baştaki sıfırlar atılır: "031" → "31"
  noSade: (no) => String(no ?? '').replace(/^0+/, ''),
  // "12 NOLU", "12 Nolu", "12 No'lu", "12 NO LU" → "12"; yoksa null
  birimNo: (ad) => String(ad ?? '').match(NOLU)?.[1] ?? null,
  // Numaradan önceki il ve ilçe, olduğu gibi (bordronun "T.C. SAĞLIK BAKANLIĞI" başlığı atılır)
  birimYeri: (ad) => { const s = String(ad ?? ''), i = s.search(NOLU); return i < 0 ? '' : s.slice(0, i).replace(/^\s*T\.?\s*C\.?\s+SA[ĞG]LIK\s+BAKANLI[ĞG]I/i, '').trim(); },
  /**
   * İki kaynağın birim adı aynı birimi mi gösteriyor? Adlar birebir eşleşmez:
   *   bordro "T.C. SAĞLIK BAKANLIĞI İL İLÇE 12 NOLU AİLE HEKİMLİĞİ BİRİMİ", HYP "İL İLÇE 12 NOLU AİLE HEKİMLİĞİ BİRİMİ", SİNA "İl İlçe 012 Nolu AHB - İl"
   * Numara ve numaradan önceki il/ilçe karşılaştırılır. Dönen: 'ayni' | 'no' (numara farklı) | 'yer' (il/ilçe farklı) | 'eksik' (birinde numara ya da yer yok)
   */
  birimUyumu(a, b) {
    const [n1, n2] = [a, b].map((x) => this.noSade(this.birimNo(x)));
    if (!n1 || !n2) return 'eksik';
    if (n1 !== n2) return 'no';
    const [y1, y2] = [a, b].map((x) => sadeKelimeler(this.birimYeri(x)));
    if (!y1.length || !y2.length) return 'eksik';
    const icinde = (x, y) => x.every((k) => y.includes(k)); // biri yalnız ilçeyi ya da ayrıca "Merkez" yazabilir
    return icinde(y1, y2) || icinde(y2, y1) ? 'ayni' : 'yer';
  },
};
})();
