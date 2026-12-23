// 2026년 귀속 연말정산(2027년 1~2월 정산) 환급 예상 계산 (브라우저와 node 공용). 근로소득만 있는 거주자 기준.
// 출처(확인일 2026-12-06, 국가법령정보센터 원문): 소득세법 47(근로소득공제)·50·51(인적공제)·51의3·52(보험료 소득공제)·55(세율)
// ·59(근로소득세액공제)·59의2(자녀, 2026.4.21 개정·부칙: 2026년 귀속 9세 이상, 2017년생 제외)·59의3(연금계좌)·59의4(특별·표준세액공제),
// 조세특례제한법 126의2(신용카드, 2025.12.23 개정 자녀 한도·추가 한도)·95의2(월세)·92(혼인 50만, 2026.12.31 신고분까지).
// 4대보험 추정: 2026년 국민연금 9.5%(근로자 4.75%, 기준소득월액 1~6월 40만~637만, 7~12월 41만~659만), 건강 3.595%, 장기요양 0.9448%(건보료 대비), 고용 0.9%.
if (typeof module !== 'undefined') { var T = require('./taxtable.js'); var TAX_ROWS = T.TAX_ROWS, TAX_10M = T.TAX_10M; }

var floor10 = function (n) { return Math.floor(n / 10 + 1e-9) * 10; };
var clamp = function (v, lo, hi) { return Math.min(Math.max(v, lo), hi); };
var M = 10000; // 만원

function wageDed(g) { // 소득세법 47조 근로소득공제, 한도 2천만
  var d = g <= 500 * M ? g * 0.7 : g <= 1500 * M ? 350 * M + (g - 500 * M) * 0.4 : g <= 4500 * M ? 750 * M + (g - 1500 * M) * 0.15
    : g <= 10000 * M ? 1200 * M + (g - 4500 * M) * 0.05 : 1475 * M + (g - 10000 * M) * 0.02;
  return Math.floor(Math.min(d, 2000 * M, g));
}

function taxRate(b) { // 소득세법 55조 기본세율
  var t = [[1400 * M, 0, 0.06], [5000 * M, 84 * M, 0.15], [8800 * M, 624 * M, 0.24], [15000 * M, 1536 * M, 0.35],
           [30000 * M, 3706 * M, 0.38], [50000 * M, 9406 * M, 0.40], [100000 * M, 17406 * M, 0.42], [Infinity, 38406 * M, 0.45]];
  if (b <= 0) return 0;
  for (var i = 0; b > t[i][0]; i++);
  var lo = i ? t[i - 1][0] : 0;
  return Math.floor(t[i][1] + (b - lo) * t[i][2]);
}

function wageCredit(tax, g) { // 소득세법 59조 근로소득세액공제와 총급여별 한도
  var raw = tax <= 130 * M ? tax * 0.55 : 71.5 * M + (tax - 130 * M) * 0.3;
  var lim = g <= 3300 * M ? 74 * M : g <= 7000 * M ? Math.max(74 * M - (g - 3300 * M) * 0.008, 66 * M)
    : g <= 12000 * M ? Math.max(66 * M - (g - 7000 * M) / 2, 50 * M) : Math.max(50 * M - (g - 12000 * M) / 2, 20 * M);
  return Math.floor(Math.min(raw, lim));
}

// 조특법 126조의2 ②·⑩·⑪. c: {credit, debit, market, transit, culture}, kids: 한도용 자녀 수
function cardDed(g, c, kids) {
  var over = g > 7000 * M, credit = c.credit || 0, debit = c.debit || 0, market = c.market || 0, transit = c.transit || 0;
  var culture = over ? 0 : (c.culture || 0);
  if (over) credit += c.culture || 0; // shortcut: 7천 초과자의 문화체육 사용분은 신용카드 15%로 보수 계산, 결제수단별 입력칸이 필요해지면 분리
  var sum = market * 0.4 + transit * 0.4 + culture * 0.3 + debit * 0.3 + credit * 0.15;
  var min = g * 0.25, sub;
  if (min <= credit) sub = min * 0.15;
  else if (min <= credit + debit + culture) sub = credit * 0.15 + (min - credit) * 0.3;
  else sub = credit * 0.15 + (debit + culture) * 0.3 + (min - credit - debit - culture) * 0.4;
  var ded = Math.max(0, sum - sub);
  var lim = over ? (kids >= 2 ? 300 : kids === 1 ? 275 : 250) * M : (kids >= 2 ? 400 : kids === 1 ? 350 : 300) * M;
  if (ded <= lim) return Math.floor(ded);
  var extraCap = Math.min(market * 0.4 + transit * 0.4 + culture * 0.3, (over ? 200 : 300) * M);
  return Math.floor(lim + Math.min(ded - lim, extraCap));
}

// 2026년 근로자 부담 4대보험 추정 (매달 같은 월급 가정)
function insEstimate(g) {
  var m = g / 12, pension = 0, health = 0, ltc = 0, employ = 0;
  for (var i = 0; i < 12; i++) {
    var base = Math.floor((i < 6 ? clamp(m, 400000, 6370000) : clamp(m, 410000, 6590000)) / 1000) * 1000;
    var h = floor10(m * 0.03595);
    pension += floor10(base * 0.0475); health += h; ltc += floor10(h * 0.9448 / 7.19); employ += floor10(m * 0.009);
  }
  return { pension: pension, health: health + ltc, employ: employ };
}

// 기납부 소득세 추정: 간이세액표(2026.2.27 개정) 100% 원천징수, 매달 같은 월급 가정
function tableCol(pay, col) {
  if (pay >= 10000000) return TAX_10M[col];
  var k = pay / 1000, v = 0;
  for (var i = 0; i < TAX_ROWS.length && TAX_ROWS[i][0] <= k; i++) v = TAX_ROWS[i][col + 1];
  return v;
}
function tableTax(pay, n) {
  var base = n <= 11 ? tableCol(pay, n - 1) : Math.max(0, tableCol(pay, 10) - (tableCol(pay, 9) - tableCol(pay, 10)) * (n - 11));
  if (pay <= 10000000) return base;
  var b = [[14e6, 0, 10e6, 0.98 * 0.35, 25000], [28e6, 1397000, 14e6, 0.98 * 0.38, 0], [30e6, 6610600, 28e6, 0.98 * 0.40, 0],
           [45e6, 7394600, 30e6, 0.40, 0], [87e6, 13394600, 45e6, 0.42, 0], [Infinity, 31034600, 87e6, 0.45, 0]];
  for (var i = 0; pay > b[i][0]; i++);
  return base + b[i][1] + (pay - b[i][2]) * b[i][3] + b[i][4];
}
function withheldEstimate(g, family, kids) {
  var cut = kids <= 0 ? 0 : kids === 1 ? 20830 : 45830 + 33330 * (kids - 2);
  return floor10(Math.max(0, tableTax(Math.floor(g / 12), Math.max(1, family)) - cut)) * 12;
}

var KID_CREDIT = function (n) { return n <= 0 ? 0 : n === 1 ? 25 * M : 55 * M + (n - 2) * 40 * M; };
var BIRTH_CREDIT = [0, 30 * M, 50 * M, 70 * M];

// p: 입력값(원). 빈 값은 0. pension/health/employ/withheld가 null이면 추정값 사용
function calc(p) {
  var g = p.gross, n = function (k) { return Math.max(0, +p[k] || 0); };
  var est = insEstimate(g);
  var pension = p.pension == null ? est.pension : n('pension'), health = p.health == null ? est.health : n('health'),
      employ = p.employ == null ? est.employ : n('employ');
  var wd = wageDed(g), wi = g - wd;
  var personal = 150 * M * Math.max(1, n('family')) + 100 * M * n('senior') + 200 * M * n('disabled') + (p.single ? 100 * M : 0);
  var card = cardDed(g, p, n('childAll'));
  var thr = g * 0.03, medOther = n('medOther'), medSelf = n('medSelf');
  var med = (Math.min(Math.max(0, medOther - thr), 700 * M) + Math.max(0, medSelf - Math.max(0, thr - medOther))) * 0.15;
  var don = n('donation'), donC = Math.min(don, 1000 * M) * 0.15 + Math.max(0, don - 1000 * M) * 0.3;
  var rent = g <= 8000 * M ? Math.min(n('rent'), 1000 * M) * (g <= 5500 * M ? 0.17 : 0.15) : 0;
  var special = Math.min(n('insurance'), 100 * M) * 0.12 + med + n('education') * 0.15 + donC + rent;
  var pens = Math.min(Math.min(n('pensionSave'), 600 * M) + n('irp'), 900 * M) * (g <= 5500 * M ? 0.15 : 0.12);
  var common = KID_CREDIT(n('kids')) + BIRTH_CREDIT[Math.min(3, n('birth'))] + pens + (p.marriage ? 50 * M : 0);

  function run(useSpecial) { // 특별공제(건보·고용 소득공제+특별세액공제+월세)와 표준세액공제 13만원 중 하나
    var base = Math.max(0, Math.floor(wi - personal - pension - card - (useSpecial ? health + employ : 0)));
    var tax = taxRate(base), wc = wageCredit(tax, g);
    var credits = Math.floor(wc + common + (useSpecial ? special : 13 * M));
    return { base: base, tax: tax, wageCredit: wc, credits: credits, decided: floor10(Math.max(0, tax - credits)), special: useSpecial };
  }
  var s = run(true), t = run(false), r = t.decided < s.decided ? t : s;
  var withheld = p.withheld == null ? withheldEstimate(g, n('family'), n('childAll')) : n('withheld');
  var local = floor10(r.decided * 0.1), wLocal = floor10(withheld * 0.1);
  return { wageDed: wd, wageIncome: wi, personal: personal, pension: pension, health: health, employ: employ, card: card,
    base: r.base, tax: r.tax, wageCredit: r.wageCredit, credits: r.credits, decided: r.decided, local: local, special: r.special,
    withheld: withheld, refund: (withheld - r.decided) + (wLocal - local) };
}

if (typeof module !== 'undefined') module.exports = { calc: calc, wageDed: wageDed, taxRate: taxRate, wageCredit: wageCredit,
  cardDed: cardDed, insEstimate: insEstimate, withheldEstimate: withheldEstimate, KID_CREDIT: KID_CREDIT };

// 자체검사: node yearend.js (손계산 값은 output/research/2026-12-06-연말정산계산기.md)
if (typeof require !== 'undefined' && require.main === module) {
  var a = require('assert'), e = module.exports;
  [[500 * M, 350 * M], [1500 * M, 750 * M], [4500 * M, 1200 * M], [5000 * M, 1225 * M], [10000 * M, 1475 * M], [15000 * M, 1575 * M], [45000 * M, 2000 * M]]
    .forEach(function (c) { a.strictEqual(e.wageDed(c[0]), c[1], 'wageDed ' + c[0]); });
  [[1400 * M, 84 * M], [5000 * M, 624 * M], [8800 * M, 1536 * M], [15000 * M, 3706 * M], [31395000, 3449250]]
    .forEach(function (c) { a.strictEqual(e.taxRate(c[0]), c[1], 'taxRate ' + c[0]); });
  a.strictEqual(e.wageCredit(3449250, 5000 * M), 660000);   // 한도 74만-13.6만=60.4만 → 최저 66만
  a.strictEqual(e.wageCredit(100 * M, 3000 * M), 550000);   // 100만×55%
  a.strictEqual(e.wageCredit(900 * M, 10000 * M), 500000);  // 한도 최저 50만
  a.strictEqual(e.wageCredit(900 * M, 15000 * M), 200000);  // 한도 최저 20만
  var g5 = 5000 * M;
  a.strictEqual(e.cardDed(g5, { credit: 1500 * M, debit: 500 * M, market: 100 * M, transit: 50 * M }, 0), 2475000);
  a.strictEqual(e.cardDed(g5, { credit: 1000 * M, debit: 1000 * M }, 0), 2250000);
  a.strictEqual(e.cardDed(g5, { credit: 3000 * M, debit: 1000 * M, market: 300 * M, transit: 100 * M }, 2), 5600000);
  a.strictEqual(e.cardDed(g5, { credit: 3000 * M, debit: 1000 * M, market: 300 * M, transit: 100 * M }, 0), 4600000);
  a.strictEqual(e.cardDed(8000 * M, { credit: 3000 * M }, 0), 1500000);
  a.strictEqual(e.cardDed(g5, { credit: 1000 * M }, 0), 0);
  a.deepStrictEqual([1, 2, 3].map(e.KID_CREDIT), [250000, 550000, 950000]);
  var base = { gross: g5, family: 1, pension: 2375000, health: 2030000, employ: 450000, withheld: 3000000 };
  var r = e.calc(base);
  a.strictEqual(r.base, 31395000); a.strictEqual(r.tax, 3449250); a.strictEqual(r.decided, 2789250); a.strictEqual(r.local, 278920);
  a.strictEqual(r.refund, (3000000 - 2789250) + (300000 - 278920)); a.strictEqual(r.special, true);
  var r2 = e.calc(Object.assign({}, base, { medOther: 100 * M, medSelf: 300 * M }));
  a.strictEqual(r2.decided, 2789250 - 375000);           // 의료비 (300만-50만)×15%
  var r3 = e.calc(Object.assign({}, base, { pensionSave: 700 * M, irp: 300 * M, rent: 1200 * M, kids: 2 }));
  a.strictEqual(r3.decided, 2789250 - 1350000 - 1700000 - 550000 < 0 ? 0 : floor10(2789250 - 1350000 - 1700000 - 550000));
  var r4 = e.calc(Object.assign({}, base, { gross: 6000 * M, pensionSave: 700 * M, irp: 300 * M }));
  a.strictEqual(r4.decided, floor10(r4.tax - r4.wageCredit - 1080000));  // 5,500만 초과 12%
  var r5 = e.calc(Object.assign({}, base, { rent: 1200 * M, gross: 9000 * M }));
  a.strictEqual(r5.decided, floor10(r5.tax - r5.wageCredit));            // 8천만 초과 월세 공제 없음
  var ins = e.insEstimate(g5);
  a.strictEqual(ins.pension, 197880 * 12); a.strictEqual(ins.employ, 37500 * 12);
  a.ok(e.withheldEstimate(g5, 1, 0) > 2000000 && e.withheldEstimate(g5, 1, 0) < 4000000);
  // 본문 예시 5(빠뜨린 영수증): 손계산은 output/research/2026-12-23-연말정산-1월보강.md 7장
  var c5 = { gross: 4200 * M, family: 1, credit: 1200 * M, debit: 600 * M, medSelf: 110 * M };
  var miss = e.calc(c5), all = e.calc(Object.assign({}, c5, { medSelf: 150 * M, rent: 660 * M }));
  a.deepStrictEqual([miss.wageDed, miss.card, miss.base, miss.tax, miss.wageCredit, miss.withheld], [11550000, 2025000, 22843800, 2166570, 668000, 1526640]);
  a.strictEqual(miss.pension + miss.health + miss.employ, 4081200);
  a.deepStrictEqual([miss.decided, miss.refund, all.decided, all.refund], [1498570, 30880, 340570, 1304680]);
  a.strictEqual(all.refund - miss.refund, Math.round((1122000 + 36000) * 1.1));  // 월세 660만×17% + 의료비 (150만-126만)×15%
  a.strictEqual(e.calc(Object.assign({}, c5, { medSelf: 180 * M, rent: 660 * M })).refund - all.refund, 49500); // 실손 미차감 과다공제
  var html = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
  ['1,498,570', '30,880', '340,570', '1,304,680', '1,273,800', '22,843,800', '2,166,570', '1,526,640', '4만 9,500']
    .forEach(function (s) { a.ok(html.indexOf(s) >= 0, '본문 예시 5 숫자 ' + s); });
  console.log('yearend.js 자체검사 통과');
}
