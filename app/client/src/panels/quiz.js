import { esc, flagSrc, fmtBig, num } from '../lib/util.js';

/*
 * Quiz: 10 mixed questions about the world, or about one region.
 *  - find:    "Find Peru on the globe" (click it; three tries, then it is shown)
 *  - flag:    which country has this flag (4 choices)
 *  - capital: what is the capital of X (4 choices)
 *  - bigger:  which of two has more people / more land / higher income per person
 * Names are hidden from the hover card while a quiz runs, so the globe can't give answers away.
 */
const ROUNDS = 10;
const popOf = (r) => r.stats?.pop?.[0] ?? r.population ?? null;
const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const store = { get(k) { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } }, set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* fine */ } } };

const BIGGER = [
  { q: 'Which has more people?', v: popOf, f: (v) => `${fmtBig(v)} people` },
  { q: 'Which is bigger by land area?', v: (r) => r.area, f: (v) => `${num(v)} km²` },
  { q: 'Where do people earn more on average?', v: (r) => r.stats?.gdppc?.[0], f: (v) => `$${num(v)} per person` },
  { q: 'Where do people live longer?', v: (r) => r.stats?.life?.[0], f: (v) => `${num(v, 1)} years` },
];

export function createQuiz(el, { countries, globe, onStart, onEnd }) {
  let q = null;          // current question
  let game = null;       // { scope, round, score, questions }
  let timer = null;

  const flagImg = (r, cls = 'qflag') => (flagSrc(r.iso2) ? `<img class="${cls}" src="${flagSrc(r.iso2)}" alt="" data-c2="${esc(r.iso2)}" data-emoji="${esc(r.flag || '')}">` : '');

  function pool(scope) {
    /* Prefer real, well-known countries; if the saved data lacks those details, fall back to every country on the globe. */
    const onGlobe = countries().filter((r) => !r.stub && r.feat && (!scope.filter || scope.filter(r)));
    const known = onGlobe.filter((r) => r.un !== false && (popOf(r) ?? Infinity) >= 300000);
    return known.length >= 6 ? known : onGlobe;
  }

  function makeQuestion(kind, p, used) {
    const fresh = p.filter((r) => !used.has(r.iso3));
    const sameArea = (t) => { const near = p.filter((r) => r !== t && r.region === t.region); return near.length >= 3 ? near : p.filter((r) => r !== t); };
    if (kind === 'find') {
      const big = fresh.filter((r) => (r.area ?? Infinity) >= 15000);
      const t = pickOne(big.length ? big : fresh);
      return t && { kind, target: t, tries: 0 };
    }
    if (kind === 'flag' || kind === 'capital') {
      const cand = kind === 'capital' ? fresh.filter((r) => r.capital) : fresh.filter((r) => flagSrc(r.iso2));
      const t = pickOne(cand);
      if (!t) return null;
      const others = shuffle(sameArea(t).filter((r) => (kind === 'capital' ? r.capital && r.capital !== t.capital : true))).slice(0, 3);
      return { kind, target: t, options: shuffle([t, ...others]) };
    }
    /* bigger: two countries whose values differ enough to be fair */
    const m = pickOne(BIGGER);
    const cand = shuffle(fresh.filter((r) => m.v(r) != null));
    for (const a of cand) {
      const b = cand.find((r) => r !== a && Math.abs(Math.log(m.v(r) / m.v(a))) > 0.2);
      if (b) return { kind, m, options: [a, b], target: m.v(a) > m.v(b) ? a : b };
    }
    return null;
  }

  function start(scope = { label: 'World' }) {
    const p = pool(scope);
    if (p.length < 6) scope = { label: 'World' };
    const P = pool(scope);
    const kinds = shuffle(['find', 'find', 'find', 'flag', 'flag', 'capital', 'capital', 'bigger', 'bigger', 'bigger']);
    const used = new Set();
    const questions = [];
    for (const k of kinds) {
      const x = makeQuestion(k, P, used) || makeQuestion('flag', P, used);
      if (x) { questions.push(x); used.add(x.target.iso3); }
    }
    game = { scope, round: 0, score: 0, streak: 0, questions };
    onStart();
    el.hidden = false;
    if (!questions.length) {
      el.innerHTML = `${head()}<div class="qend"><p>The quiz needs the country list, which hasn't loaded. Check that the server is running, reload the page, and try again.</p><div class="qo two"><button data-q="close">Close</button></div></div>`;
      return;
    }
    next();
  }

  function next() {
    clearTimeout(timer);
    globe.select(null);
    if (q?.zoomed) globe.zoomOut();
    if (game.round >= game.questions.length) return finish();
    q = game.questions[game.round];
    q.done = false;
    render();
  }

  function head() {
    return `<div class="qh"><span class="qt">Quiz · ${esc(game.scope.label)}</span><span class="qn">${Math.min(game.round + 1, game.questions.length)} / ${game.questions.length}</span><span class="qs">Score ${game.score}</span><button class="qx" data-q="close" aria-label="End quiz">×</button></div>`;
  }

  function render(feedback = '') {
    let body = '';
    if (q.kind === 'find') {
      body = `<div class="qq">${flagImg(q.target, 'qflag sm')}<span>Find <b>${esc(q.target.name)}</b> on the globe</span></div>
        <p class="qhint">${q.done ? '' : q.tries ? `That's ${esc(q.wrong)}. ${3 - q.tries} ${3 - q.tries === 1 ? 'try' : 'tries'} left.` : 'Turn the globe and click it. Hover names are hidden during the quiz.'}</p>`;
    } else if (q.kind === 'flag') {
      body = `<div class="qq col">${flagImg(q.target, 'qflag big')}<span>Which country has this flag?</span></div>${opts((r) => esc(r.name))}`;
    } else if (q.kind === 'capital') {
      body = `<div class="qq">${flagImg(q.target, 'qflag sm')}<span>What is the capital of <b>${esc(q.target.name)}</b>?</span></div>${opts((r) => esc(r.capital))}`;
    } else {
      body = `<div class="qq"><span>${esc(q.m.q)}</span></div>${opts((r) => `${flagImg(r, 'qflag xs')}${esc(r.name)}${q.done ? `<small>${esc(q.m.f(q.m.v(r)))}</small>` : ''}`)}`;
    }
    const foot = q.done ? `<div class="qf"><span class="qfb ${feedback.startsWith('Correct') ? 'ok' : 'no'}">${feedback}</span><button class="qnext" data-q="next">${game.round + 1 >= game.questions.length ? 'See score' : 'Next'}</button></div>` : '';
    el.innerHTML = head() + body + foot;
    if (q.done) el.querySelector('.qnext')?.focus();
  }
  function opts(label) {
    return `<div class="qo">${q.options.map((r, i) => {
      const cls = q.done ? (r === q.target ? 'right' : r === q.picked ? 'wrong' : '') : '';
      return `<button data-o="${i}" class="${cls}" ${q.done ? 'disabled' : ''}>${label(r)}</button>`;
    }).join('')}</div>`;
  }

  function answer(ok, text) {
    q.done = true;
    if (ok) { game.score++; game.streak++; } else game.streak = 0;
    const streak = ok && game.streak >= 3 ? ` ${game.streak} in a row!` : '';
    render(ok ? `Correct!${streak}` : esc(text));
  }

  function finish() {
    const key = `wm:quiz:best:${game.scope.label}`;
    const best = Math.max(store.get(key), game.score);
    const isBest = game.score >= best && game.score > 0;
    store.set(key, best);
    const n = game.questions.length;
    const verdict = game.score === n ? 'Perfect! You know your world.' : game.score >= n * 0.7 ? 'Great job, explorer!' : game.score >= n * 0.4 ? 'Not bad. Spin the globe and try again.' : 'Every explorer starts somewhere. Try again!';
    el.innerHTML = `${head()}<div class="qend"><div class="big">${game.score}<span>/ ${n}</span></div><p>${esc(verdict)}</p><p class="qhint">${isBest ? 'New best score' : `Best score: ${best} / ${n}`} for ${esc(game.scope.label)}.</p>
      <div class="qo two"><button data-q="again">Play again</button>${game.scope.filter ? '<button data-q="world">Play the whole world</button>' : ''}<button data-q="close">Close</button></div></div>`;
    q = null;
  }

  function stop() {
    clearTimeout(timer);
    game = null; q = null;
    el.hidden = true;
    globe.select(null);
    onEnd();
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !game) return;
    if (b.dataset.q === 'close') return stop();
    if (b.dataset.q === 'next') { game.round++; return next(); }
    if (b.dataset.q === 'again') return start(game.scope);
    if (b.dataset.q === 'world') return start({ label: 'World' });
    if (b.dataset.o !== undefined && q && !q.done) {
      const r = q.options[+b.dataset.o];
      q.picked = r;
      if (q.kind === 'flag') answer(r === q.target, `That's the flag of ${q.target.name}.`);
      else if (q.kind === 'capital') answer(r === q.target, `The capital of ${q.target.name} is ${q.target.capital}.`);
      else answer(r === q.target, `${q.target.name}: ${q.m.f(q.m.v(q.target))}.`);
      if (q.target.feat) globe.select(q.target.feat, r === q.target ? '#3fb950' : '#ffd25c');
    }
  });

  return {
    start, stop,
    get active() { return !!game; },
    /** The globe was clicked during a quiz (rec may be null for the sea). */
    click(rec) {
      if (!q || q.kind !== 'find' || q.done || !rec) return;
      if (rec === q.target) {
        globe.select(rec.feat, '#3fb950');
        answer(true);
        return;
      }
      q.tries++;
      q.wrong = rec.name;
      if (rec.feat) { globe.select(rec.feat, '#e5534b'); timer = setTimeout(() => { if (q && !q.done) globe.select(null); }, 900); }
      if (q.tries >= 3) {
        globe.select(q.target.feat, '#ffd25c');
        globe.focusFeature(q.target.feat);
        q.zoomed = true;
        answer(false, `That was ${rec.name}. Here is ${q.target.name}.`);
      } else render();
    },
  };
}
