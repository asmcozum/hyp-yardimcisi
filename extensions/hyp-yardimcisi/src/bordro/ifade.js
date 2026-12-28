/** Güvenli formül yorumlayıcı. eval/new Function kullanmaz (eklenti CSP'si bunları yasaklar). */
const SIMGE = /\s*(?:(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}\p{N}_]+)*)|(>=|<=|==|!=|&&|\|\||[-+*/()?:,<>!]))/uy;
const IKILI = [
  { '||': (a, b) => a() || b() }, { '&&': (a, b) => a() && b() },
  { '==': (a, b) => a() === b(), '!=': (a, b) => a() !== b() },
  { '>=': (a, b) => a() >= b(), '<=': (a, b) => a() <= b(), '>': (a, b) => a() > b(), '<': (a, b) => a() < b() },
  { '+': (a, b) => a() + b(), '-': (a, b) => a() - b() }, { '*': (a, b) => a() * b(), '/': (a, b) => a() / b() },
];
const bellek = new Map();

/** Metni `(oku, islevler) => değer` işlevine çevirir. `oku(ad)` değişkeni verir. */
export function derle(metin) {
  if (bellek.has(metin)) return bellek.get(metin);
  const hata = (m) => { throw new SyntaxError(`Formül hatası: ${m} → "${metin}"`); };
  const simgeler = [];
  SIMGE.lastIndex = 0;
  for (let i = 0; i < metin.trimEnd().length;) {
    SIMGE.lastIndex = i;
    const m = SIMGE.exec(metin);
    if (!m) hata(`beklenmeyen karakter "${metin.slice(i, i + 5)}"`);
    simgeler.push(m[1] ? { sayi: Number(m[1]) } : m[2] ? { ad: m[2] } : { is: m[3] });
    i = SIMGE.lastIndex;
  }
  let k = 0;
  const bak = (s) => simgeler[k]?.is === s;
  const bekle = (s) => { if (!bak(s)) hata(`"${s}" bekleniyordu`); k++; };
  const kosul = () => {
    const s = ikili(0);
    if (!bak('?')) return s;
    k++; const e = kosul(); bekle(':'); const h = kosul();
    return (o, f) => (s(o, f) ? e(o, f) : h(o, f));
  };
  const ikili = (d) => {
    if (d === IKILI.length) return tekli();
    let sol = ikili(d + 1);
    while (simgeler[k]?.is && Object.hasOwn(IKILI[d], simgeler[k].is)) {
      const is = IKILI[d][simgeler[k++].is], a = sol, b = ikili(d + 1);
      sol = (o, f) => is(() => a(o, f), () => b(o, f));
    }
    return sol;
  };
  const tekli = () => {
    if (bak('-')) { k++; const a = tekli(); return (o, f) => -a(o, f); }
    if (bak('!')) { k++; const a = tekli(); return (o, f) => !a(o, f); }
    if (bak('(')) { k++; const a = kosul(); bekle(')'); return a; }
    const s = simgeler[k++];
    if (!s || s.is) hata('eksik ifade');
    if ('sayi' in s) return () => s.sayi;
    if (!bak('(')) return (o) => o(s.ad);
    k++; const arg = [];
    if (!bak(')')) { arg.push(kosul()); while (bak(',')) { k++; arg.push(kosul()); } }
    bekle(')');
    return (o, f) => {
      if (!Object.hasOwn(f, s.ad)) hata(`bilinmeyen işlev "${s.ad}"`);
      return f[s.ad](...arg.map((a) => a(o, f)));
    };
  };
  const sonuc = kosul();
  if (k < simgeler.length) hata('fazla ifade');
  bellek.set(metin, sonuc);
  return sonuc;
}
