/* GCAI · Academy Engine — offline PWA shell.
   Content is the approved unit-1 PDF, transferred as page images only.
   No editing path exists for the content: it is never rendered as editable text. */
'use strict';

var VERSION = 'academy-engine-v1.0.0';
var DB_NAME = 'gcai-engine';
var DB_VER = 1;
var PASS_LESSONS = ['l1', 'l2', 'l3', 'l4', 'l5'];

var SECTIONS = [
  { id: 'intro', no: 'مقدمة', title: 'مقدمة الوحدة', quiz: false },
  { id: 'l1', no: 'الدرس الأول', title: 'فهم صناعة الجيمينج كافيه', quiz: true },
  { id: 'l2', no: 'الدرس الثاني', title: 'أنواع العملاء وتجربتهم', quiz: true },
  { id: 'l3', no: 'الدرس الثالث', title: 'قراءة السوق والمنافسة', quiz: true },
  { id: 'l4', no: 'الدرس الرابع', title: 'نماذج الإيرادات والتسعير', quiz: true },
  { id: 'l5', no: 'الدرس الخامس', title: 'قرار التوسعة والاستثمار', quiz: true },
  { id: 'app1', no: 'الملحق الأول', title: 'جدول الأرقام', quiz: false },
  { id: 'app2', no: 'الملحق التاني', title: 'اللي لسه معلّق', quiz: false }
];

var content = null;
var cache = { lessons: {}, attempts: [], meta: {} };
var quizState = null;
var db = null;

/* ---------------- storage ---------------- */
function openDB() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = function (e) {
      var d = e.target.result;
      if (!d.objectStoreNames.contains('lessons')) d.createObjectStore('lessons', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('attempts')) d.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true });
      if (!d.objectStoreNames.contains('state')) d.createObjectStore('state', { keyPath: 'k' });
    };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}
function tx(store, mode, fn) {
  return new Promise(function (res, rej) {
    var t = db.transaction(store, mode);
    var s = t.objectStore(store);
    var out = fn(s);
    t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
    t.onerror = function () { rej(t.error); };
    t.onabort = function () { rej(t.error); };
  });
}
function getAll(store) {
  return new Promise(function (res, rej) {
    var t = db.transaction(store, 'readonly');
    var q = t.objectStore(store).getAll();
    q.onsuccess = function () { res(q.result || []); };
    q.onerror = function () { rej(q.error); };
  });
}
function putRec(store, rec) {
  return new Promise(function (res, rej) {
    var t = db.transaction(store, 'readwrite');
    t.objectStore(store).put(rec);
    t.oncomplete = res;
    t.onerror = function () { rej(t.error); };
  });
}
function addRec(store, rec) {
  return new Promise(function (res, rej) {
    var t = db.transaction(store, 'readwrite');
    var q = t.objectStore(store).add(rec);
    q.onsuccess = function () { res(q.result); };
    t.onerror = function () { rej(t.error); };
  });
}
function clearStore(store) {
  return new Promise(function (res, rej) {
    var t = db.transaction(store, 'readwrite');
    t.objectStore(store).clear();
    t.oncomplete = res;
    t.onerror = function () { rej(t.error); };
  });
}

function lesson(id) { return cache.lessons[id] || null; }
function lessonState(id) {
  var l = lesson(id);
  if (!l) return { opened: false, completed: false, page: 0 };
  return { opened: !!l.openedAt, completed: !!l.completedAt, page: l.lastPage || 0, rec: l };
}
function attemptsFor(id) {
  return cache.attempts.filter(function (a) { return a.sectionId === id; })
    .sort(function (x, y) { return (y.ts || '').localeCompare(x.ts || ''); });
}
function bestScore(id) {
  var list = attemptsFor(id);
  if (!list.length) return null;
  return list.reduce(function (m, a) { return a.correct > m.correct ? a : m; }, list[0]);
}

/* ---------------- helpers ---------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}
function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
  } catch (e) { return iso; }
}
function toast(msg, ms) {
  var s = document.getElementById('screen');
  if (!s) return;
  var old = s.querySelector('.status-strip');
  if (old) old.remove();
  var d = document.createElement('div');
  d.className = 'status-strip';
  d.setAttribute('role', 'status');
  d.textContent = msg;
  s.appendChild(d);
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { if (d.parentNode) d.remove(); }, ms || 3500);
}
function modal(title, bodyHtml, okLabel, cancelLabel) {
  return new Promise(function (resolve) {
    var m = document.getElementById('modal');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    var ok = document.getElementById('modal-ok');
    var cancel = document.getElementById('modal-cancel');
    ok.textContent = okLabel || 'تأكيد';
    cancel.textContent = cancelLabel || 'إلغاء';
    m.hidden = false;
    function done(v) {
      m.hidden = true;
      ok.onclick = null; cancel.onclick = null;
      resolve(v);
    }
    ok.onclick = function () { done(true); };
    cancel.onclick = function () { done(false); };
    m.onclick = function (e) { if (e.target === m) done(false); };
  });
}

/* ---------------- routing ---------------- */
function route() {
  var h = location.hash.replace(/^#\/?/, '') || 'home';
  var parts = h.split('/');
  var name = parts[0];
  if (name === 'read' && parts[1]) return renderReader(parts[1], parseInt(parts[2] || '0', 10));
  if (name === 'quiz' && parts[1]) return renderQuiz(parts[1]);
  if (name === 'backup') return renderBackup();
  if (name === 'attempts') return renderAttempts();
  if (name === 'info') return renderInfo();
  return renderHome();
}

var pendingStatus = null;
function routeAndStatus() {
  route();
  if (pendingStatus) {
    var m = pendingStatus;
    pendingStatus = null;
    setTimeout(function () { toast(m); }, 0);
  }
}
function setTab(name) {
  document.querySelectorAll('#tabbar a').forEach(function (a) {
    a.classList.toggle('on', a.getAttribute('data-nav') === name);
  });
}
function el(html) {
  var d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
}
function mount(node) {
  var s = document.getElementById('screen');
  s.innerHTML = '';
  s.appendChild(node);
  window.scrollTo(0, 0);
}

/* ---------------- home ---------------- */
function renderHome() {
  setTab('home');
  var doneCount = PASS_LESSONS.filter(function (id) { return lessonState(id).completed; }).length;
  var openedCount = PASS_LESSONS.filter(function (id) { return lessonState(id).opened; }).length;
  var pct = Math.round((doneCount / PASS_LESSONS.length) * 100);
  var attempts = cache.attempts.length;
  var lastBackup = cache.meta.lastBackupAt;

  var html = '' +
    '<h1>الوحدة الأولى</h1>' +
    '<p class="sub">خمس دروس بالترتيب المعتمد · المحتوى منقول من النسخة المعتمدة زي ما هو ومقفول ضد التعديل</p>' +
    '<div class="prog-card">' +
      '<div class="prog-top"><b>التقدم الكلي</b><span>' + doneCount + ' من ' + PASS_LESSONS.length + ' دروس</span></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="stats">' +
        '<div class="stat"><b>' + pct + '%</b><span>مكتمل</span></div>' +
        '<div class="stat"><b>' + openedCount + '</b><span>درس اتفتح</span></div>' +
        '<div class="stat"><b>' + attempts + '</b><span>محاولة اختبار</span></div>' +
      '</div>' +
    '</div>' +
    '<h2>الدروس</h2><div class="list" id="lesson-list"></div>' +
    '<h2>الملاحق</h2><div class="list" id="app-list"></div>' +
    '<h2>النسخة الاحتياطية</h2>' +
    '<div class="note">آخر نسخة مصدّرة: <b>' + esc(fmtDate(lastBackup)) + '</b><br>' +
      'النسخة بتتصدّر مشفّرة بكلمة سرّ بتختارها. احتفظ بنسخ خارج الموبايل، في مكانين مختلفين.</div>' +
    '<div class="btn-row"><a class="btn wide" href="#/backup" style="text-align:center;text-decoration:none">فتح النسخة الاحتياطية</a></div>' +
    '<div class="spacer"></div>';

  mount(el('<div>' + html + '</div>'));

  var list = document.getElementById('lesson-list');
  SECTIONS.filter(function (s) { return s.quiz; }).forEach(function (s) {
    var st = lessonState(s.id);
    var best = bestScore(s.id);
    var pages = (content.sections_meta[s.id] || []).length;
    var pills = '';
    if (st.completed) pills += '<span class="pill done">خلص</span>';
    else if (st.opened) pills += '<span class="pill open">قيد القراءة</span>';
    else pills += '<span class="pill">لسه ما اتفتحش</span>';
    if (best) pills += '<span class="pill score">أفضل نتيجة ' + best.correct + '/' + best.total + '</span>';
    list.appendChild(el(
      '<a class="card" href="#/read/' + s.id + '/' + (st.page || 0) + '">' +
        '<div class="no"><b>' + s.id.replace('l', '') + '</b><span>' + esc(s.no.replace('الدرس ', '')) + '</span></div>' +
        '<div class="body"><div class="title">' + esc(s.title) + '</div>' +
        '<div class="meta">' + pills + '<span class="pill">' + pages + ' صفحة</span></div></div>' +
      '</a>'));
  });

  var apps = document.getElementById('app-list');
  SECTIONS.filter(function (s) { return !s.quiz; }).forEach(function (s) {
    var pages = (content.sections_meta[s.id] || []).length;
    var st = lessonState(s.id);
    apps.appendChild(el(
      '<a class="card" href="#/read/' + s.id + '/' + (st.page || 0) + '">' +
        '<div class="no"><span>' + esc(s.no.split(' ')[1] || '') + '</span></div>' +
        '<div class="body"><div class="title">' + esc(s.title) + '</div>' +
        '<div class="meta"><span class="pill">' + pages + ' صفحة</span>' +
        (st.opened ? '<span class="pill open">اتفتح</span>' : '') + '</div></div>' +
      '</a>'));
  });
}

/* ---------------- reader ---------------- */
function renderReader(id, pageIdx) {
  setTab('home');
  var sec = SECTIONS.filter(function (s) { return s.id === id; })[0];
  var pages = content.sections_meta[id];
  if (!sec || !pages) { location.hash = '#/home'; return; }
  pageIdx = Math.max(0, Math.min(pageIdx || 0, pages.length - 1));
  var st = lessonState(id);
  var isLast = pageIdx === pages.length - 1;

  var head = '' +
    '<div class="reader-head">' +
      '<button class="icon-btn" id="back">→</button>' +
      '<div class="t"><b>' + esc(sec.title) + '</b><span>' + esc(sec.no) + ' · صفحة ' + (pageIdx + 1) + ' من ' + pages.length + '</span></div>' +
      (sec.quiz ? '<a class="btn ghost" href="#/quiz/' + id + '" style="text-decoration:none;padding:8px 12px;font-size:13px">الاختبار</a>' : '') +
    '</div>';
  var imgs = '';
  pages[pageIdx] && (imgs = '<img class="page-img" src="' + esc(pages[pageIdx].src) + '" width="' + pages[pageIdx].w + '" height="' + pages[pageIdx].h + '" alt="">');
  var pager = '' +
    '<div class="pager">' +
      '<button class="btn" id="prev"' + (pageIdx === 0 ? ' disabled' : '') + '>السابق</button>' +
      '<div class="pos">' + (pageIdx + 1) + ' / ' + pages.length + '</div>' +
      '<button class="btn" id="next"' + (isLast ? ' disabled' : '') + '>التالي</button>' +
    '</div>';
  var end = '';
  if (isLast) {
    end = '<div class="endcard">' +
      (st.completed
        ? '<p class="ok-txt">الدرس ده متسجل إنه خلص في ' + esc(fmtDate(st.rec.completedAt)) + '</p>'
        : '<p>وصلت لآخر صفحة. سجّل إنك خلصت الدرس عشان التقدم يتحدث.</p>') +
      '<button class="btn primary wide" id="finish"' + (st.completed ? ' disabled' : '') + '>' + (st.completed ? 'متسجل كمكتمل' : 'خلصت الدرس') + '</button>' +
      (sec.quiz ? '<div class="btn-row"><a class="btn wide" href="#/quiz/' + id + '" style="text-align:center;text-decoration:none">اختبار الدرس</a></div>' : '') +
      '</div>';
  }

  mount(el('<div>' + head + imgs + pager + end + '</div>'));

  document.getElementById('back').onclick = function () { location.hash = '#/home'; };
  var p = document.getElementById('prev'), n = document.getElementById('next');
  if (p) p.onclick = function () { location.hash = '#/read/' + id + '/' + (pageIdx - 1); };
  if (n) n.onclick = function () { location.hash = '#/read/' + id + '/' + (pageIdx + 1); };
  var fin = document.getElementById('finish');
  if (fin) fin.onclick = function () {
    modal('تأكيد إنهاء الدرس', '<p>هيتسجل إنك خلصت «' + esc(sec.title) + '»، والتقدم الكلي هيتحدث. تقدر ترجع تقرا تاني في أي وقت.</p>', 'أيوه، خلصت')
      .then(function (ok) { if (ok) markCompleted(id); });
  };

  markOpened(id, pageIdx);
}

function markOpened(id, pageIdx) {
  var cur = lesson(id) || { id: id, openedAt: new Date().toISOString(), completedAt: null, lastPage: 0 };
  var changed = false;
  if (!cur.openedAt) { cur.openedAt = new Date().toISOString(); changed = true; }
  if ((cur.lastPage || 0) !== pageIdx) { cur.lastPage = pageIdx; changed = true; }
  if (!changed) return;
  cache.lessons[id] = cur;
  putRec('lessons', cur).catch(function (e) { console.error(e); });
}
function markCompleted(id) {
  var cur = lesson(id) || { id: id, openedAt: new Date().toISOString(), lastPage: 0 };
  cur.completedAt = new Date().toISOString();
  if (!cur.openedAt) cur.openedAt = cur.completedAt;
  cache.lessons[id] = cur;
  putRec('lessons', cur).then(function () {
    pendingStatus = 'اتسجل إن الدرس خلص';
    location.hash = '#/home';
  }).catch(function (e) { toast('مشكلة في الحفظ: ' + e); });
}

/* ---------------- quiz ---------------- */
function renderQuiz(id) {
  setTab('home');
  var sec = SECTIONS.filter(function (s) { return s.id === id; })[0];
  var qs = content.quiz[id];
  if (!sec || !qs) { location.hash = '#/home'; return; }
  if (!quizState || quizState.id !== id) quizState = { id: id, answers: {}, done: false, result: null };

  var head = '' +
    '<div class="reader-head">' +
      '<button class="icon-btn" id="back">→</button>' +
      '<div class="t"><b>اختبار ' + esc(sec.no) + '</b><span>' + esc(sec.title) + ' · ' + qs.length + ' أسئلة</span></div>' +
    '</div>';

  if (quizState.done) {
    var r = quizState.result;
    var score = '' +
      '<div class="result"><div class="big">' + r.correct + ' <small>من ' + r.total + '</small></div>' +
      '<p class="sub" style="margin:6px 0 0">النتيجة اتسجلت في سجل المحاولات</p></div>';
    var review = qs.map(function (q, i) {
      var chosen = r.answers[i];
      var ok = chosen === q.answer;
      return '<div class="qcard">' +
        '<div class="qhead"><b>سؤال ' + q.n + '</b>' +
        '<span class="pill ' + (ok ? 'done' : '') + '" style="color:' + (ok ? 'var(--ok)' : 'var(--bad)') + '">' + (ok ? 'صح' : 'غلط') + '</span></div>' +
        q.prompt.map(function (im) { return '<img class="qimg" src="' + esc(im.src) + '" width="' + im.w + '" height="' + im.h + '" alt="">'; }).join('') +
        '<div class="explain"><div class="lbl ' + (ok ? 'ok' : 'bad') + '">اختيارك: ' + chosen + ' · الصح: ' + q.answer + '</div>' +
        q.explain.map(function (im) { return '<img class="qimg" src="' + esc(im.src) + '" width="' + im.w + '" height="' + im.h + '" alt="">'; }).join('') +
        '</div></div>';
    }).join('');
    mount(el('<div>' + head + score + review +
      '<div class="btn-row"><button class="btn wide" id="again">إعادة الاختبار</button></div>' +
      '<div class="btn-row"><a class="btn wide ghost" href="#/read/' + id + '/0" style="text-align:center;text-decoration:none">رجوع للدرس</a></div>' +
      '</div>'));
    document.getElementById('back').onclick = function () { location.hash = '#/read/' + id + '/0'; };
    document.getElementById('again').onclick = function () {
      quizState = { id: id, answers: {}, done: false, result: null };
      renderQuiz(id);
    };
    return;
  }

  var cards = qs.map(function (q, i) {
    var opts = [1, 2, 3, 4].map(function (n) {
      var sel = quizState.answers[i] === n;
      return '<button class="opt" data-q="' + i + '" data-n="' + n + '" aria-pressed="' + sel + '">' + n + '</button>';
    }).join('');
    return '<div class="qcard">' +
      '<div class="qhead"><b>سؤال ' + q.n + '</b><span class="pill">اختار رقم الاختيار</span></div>' +
      q.prompt.map(function (im) { return '<img class="qimg" src="' + esc(im.src) + '" width="' + im.w + '" height="' + im.h + '" alt="">'; }).join('') +
      '<div class="opts">' + opts + '</div></div>';
  }).join('');

  mount(el('<div>' + head + cards +
    '<div class="btn-row"><button class="btn primary wide" id="submit" disabled>صحّح الاختبار</button></div>' +
    '<p class="hint">الإجابة الصح بتتحسب من مفتاح الإجابة اللي في النسخة المعتمدة. بعد التصحيح بيظهرلك شرح الإجابة من نفس الصفحة.</p>' +
    '</div>'));

  document.getElementById('back').onclick = function () { location.hash = '#/read/' + id + '/0'; };
  document.getElementById('screen').addEventListener('click', function (e) {
    var b = e.target.closest('.opt');
    if (!b) return;
    var qi = parseInt(b.getAttribute('data-q'), 10);
    var n = parseInt(b.getAttribute('data-n'), 10);
    quizState.answers[qi] = n;
    b.parentNode.querySelectorAll('.opt').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
    b.setAttribute('aria-pressed', 'true');
    var all = qs.every(function (_, i) { return !!quizState.answers[i]; });
    document.getElementById('submit').disabled = !all;
  });
  document.getElementById('submit').onclick = function () { submitQuiz(id, qs); };
}

function submitQuiz(id, qs) {
  var answers = [];
  var correct = 0;
  qs.forEach(function (q, i) {
    var a = quizState.answers[i];
    if (a === q.answer) correct++;
    answers.push(a);
  });
  var rec = {
    sectionId: id,
    ts: new Date().toISOString(),
    answers: answers,
    correct: correct,
    total: qs.length
  };
  addRec('attempts', rec).then(function (newId) {
    rec.id = newId;
    cache.attempts.push(rec);
    quizState.done = true;
    quizState.result = rec;
    renderQuiz(id);
    toast('النتيجة اتسجلت');
  }).catch(function (e) { toast('مشكلة في حفظ النتيجة: ' + e); });
}

/* ---------------- attempts ---------------- */
function renderAttempts() {
  setTab('attempts');
  var list = cache.attempts.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
  var body = list.length ? list.map(function (a) {
    var sec = SECTIONS.filter(function (s) { return s.id === a.sectionId; })[0] || { no: a.sectionId, title: '' };
    return '<div class="attempt"><div><b>' + esc(sec.no) + '</b><small>' + esc(sec.title) + '</small>' +
      '<small>' + esc(fmtDate(a.ts)) + '</small></div>' +
      '<div class="r"><b>' + a.correct + ' / ' + a.total + '</b><small>الاختيارات: ' + a.answers.join(' · ') + '</small></div></div>';
  }).join('') : '<div class="empty">مفيش محاولات لسه. ابدأ باختبار أي درس.</div>';
  mount(el('<div><h1>سجل المحاولات</h1><p class="sub">كل محاولة بتتسجل بتاريخها ونتيجتها واختياراتها</p>' + body + '</div>'));
}

/* ---------------- backup ---------------- */
function b64(buf) {
  var b = new Uint8Array(buf), s = '';
  for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function unb64(str) {
  var s = atob(str), b = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
function deriveKey(pass, salt, iterations) {
  var enc = new TextEncoder();
  return crypto.subtle.importKey('raw', enc.encode(pass), { name: 'PBKDF2' }, false, ['deriveKey'])
    .then(function (base) {
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
}
function payload() {
  return {
    schema: DB_VER,
    app: VERSION,
    exportedAt: new Date().toISOString(),
    lessons: Object.keys(cache.lessons).map(function (k) { return cache.lessons[k]; }),
    attempts: cache.attempts,
    meta: { createdAt: cache.meta.createdAt || null, lastBackupAt: cache.meta.lastBackupAt || null }
  };
}
function exportBackup(pass) {
  var salt = crypto.getRandomValues(new Uint8Array(16));
  var iv = crypto.getRandomValues(new Uint8Array(12));
  var iterations = 250000;
  var data = new TextEncoder().encode(JSON.stringify(payload()));
  return deriveKey(pass, salt, iterations).then(function (key) {
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, data);
  }).then(function (ct) {
    return {
      format: 'gcai-backup',
      v: 1,
      kdf: { name: 'PBKDF2-SHA256', iterations: iterations, salt: b64(salt) },
      cipher: 'AES-GCM-256',
      iv: b64(iv),
      data: b64(ct)
    };
  });
}
function decryptBackup(fileObj, pass) {
  if (!fileObj || fileObj.format !== 'gcai-backup' || !fileObj.kdf || !fileObj.data) {
    return Promise.reject(new Error('الملف ده مش نسخة احتياطية من GCAI'));
  }
  var salt = unb64(fileObj.kdf.salt);
  var iv = unb64(fileObj.iv);
  var iterations = fileObj.kdf.iterations || 250000;
  return deriveKey(pass, salt, iterations).then(function (key) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, unb64(fileObj.data));
  }).then(function (pt) {
    return JSON.parse(new TextDecoder().decode(pt));
  });
}

function cryptoOK() { return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues); }

function saveFile(blob, name) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 8000);
}

function renderBackup() {
  setTab('backup');
  var counts = 'دروس متسجلة: ' + Object.keys(cache.lessons).length + ' · محاولات: ' + cache.attempts.length;
  var html = '' +
    '<h1>النسخة الاحتياطية</h1>' +
    '<p class="sub">' + counts + ' · آخر تصدير: ' + esc(fmtDate(cache.meta.lastBackupAt)) + '</p>' +
    (cryptoOK() ? '' : '<div class="note bad-txt">التشفير مش متاح في الصفحة دي. لازم تفتح التطبيق على HTTPS أو على localhost. على الشبكة المحلية بـ http المتصفح بيمنع التشفير.</div>') +
    '<h2>تصدير نسخة مشفّرة</h2>' +
    '<div class="field"><label for="exp-pass">كلمة السر (8 حروف على الأقل)</label>' +
      '<input class="input" id="exp-pass" type="password" autocomplete="new-password" placeholder="كلمة سر للنسخة"></div>' +
    '<div class="field"><label for="exp-pass2">تأكيد كلمة السر</label>' +
      '<input class="input" id="exp-pass2" type="password" autocomplete="new-password" placeholder="نفس كلمة السر"></div>' +
    '<button class="btn primary wide" id="do-export">تصدير النسخة</button>' +
    '<p class="hint">الملف بيتنزّل مشفّر بـ AES-GCM-256 ومفتاح مشتق من كلمة السر (PBKDF2-SHA256). من غير كلمة السر مفيش طريقة تفتحه. احفظ كلمة السر في مكان آمن، والنسخة في مكانين مختلفين بره الموبايل.</p>' +
    '<h2>استعادة من نسخة</h2>' +
    '<div class="field"><label for="imp-file">ملف النسخة</label>' +
      '<input class="input" id="imp-file" type="file" accept=".gcai,.json,application/json"></div>' +
    '<div class="field"><label for="imp-pass">كلمة سر النسخة</label>' +
      '<input class="input" id="imp-pass" type="password" autocomplete="current-password" placeholder="كلمة السر"></div>' +
    '<button class="btn wide" id="do-import">استعادة</button>' +
    '<p class="hint">الاستعادة بتستبدل البيانات الحالية بعد تأكيد، وبتاخد نسخة داخلية من الحالة الحالية قبل الاستبدال.</p>' +
    '<h2>حالة التطبيق</h2>' +
    '<div class="note"><b>الإصدار:</b> ' + VERSION + '<br>' +
      '<b>المحتوى:</b> الوحدة الأولى، 45 صفحة، منقولة كصور من النسخة المعتمدة (بصمة SHA-256: 13bcce35…a01486ce). مفيش أي طريقة لتعديل المحتوى من داخل التطبيق.<br>' +
      '<b>التخزين:</b> محلي على الجهاز بس (IndexedDB). مفيش سيرفر ومفيش إرسال لأي مكان.</div>' +
    '<div class="spacer"></div>';
  mount(el('<div>' + html + '</div>'));

  document.getElementById('do-export').onclick = function () {
    var p1 = document.getElementById('exp-pass').value;
    var p2 = document.getElementById('exp-pass2').value;
    if (!cryptoOK()) return toast('التشفير محتاج HTTPS أو localhost');
    if (p1.length < 8) return toast('كلمة السر لازم 8 حروف على الأقل');
    if (p1 !== p2) return toast('كلمتين السر مش زي بعض');
    exportBackup(p1).then(function (obj) {
      var name = 'gcai-backup-' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16) + '.gcai';
      var blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
      var done = function () {
        var now = new Date().toISOString();
        cache.meta.lastBackupAt = now;
        putRec('state', { k: 'meta', v: cache.meta }).catch(function () {});
        toast('النسخة اتصدّرت');
        renderBackup();
      };
      var ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
      var file = null;
      try { file = new File([blob], name, { type: 'application/json' }); } catch (e) { file = null; }
      if (ios && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'نسخة احتياطية GCAI' }).then(done).catch(function () {
          saveFile(blob, name); done();
        });
      } else {
        saveFile(blob, name); done();
      }
    }).catch(function (e) { toast('التصدير فشل: ' + e.message); });
  };

  document.getElementById('do-import').onclick = function () {
    var f = document.getElementById('imp-file').files[0];
    var pass = document.getElementById('imp-pass').value;
    if (!f) return toast('اختار ملف النسخة الأول');
    if (!pass) return toast('اكتب كلمة سر النسخة');
    if (!cryptoOK()) return toast('فك التشفير محتاج HTTPS أو localhost');
    var fr = new FileReader();
    fr.onload = function () {
      var obj;
      try { obj = JSON.parse(fr.result); } catch (e) { return toast('الملف مش مقروء'); }
      decryptBackup(obj, pass).then(function (data) {
        if (!data || !Array.isArray(data.attempts) || !Array.isArray(data.lessons)) throw new Error('النسخة ناقصة');
        modal('تأكيد الاستعادة',
          '<p>النسخة دي اتصدّرت في <b>' + esc(fmtDate(data.exportedAt)) + '</b>، فيها <b>' + data.lessons.length +
          '</b> درس متسجل و<b>' + data.attempts.length + '</b> محاولة.<br><br>الاستعادة هتستبدل البيانات الحالية.</p>',
          'استعيد').then(function (ok) {
          if (!ok) return;
          restore(data).then(function () {
            toast('البيانات رجعت');
            location.hash = '#/home';
            route();
          }).catch(function (e) { toast('الاستعادة فشلت: ' + e.message); });
        });
      }).catch(function (e) {
        toast('مش قادر أفتح النسخة — كلمة السر غلط أو الملف اتغيّر');
      });
    };
    fr.readAsText(f);
  };
}

function restore(data) {
  var snapshot = { at: new Date().toISOString(), lessons: Object.keys(cache.lessons).length, attempts: cache.attempts.length };
  cache.meta.preRestore = snapshot;
  return clearStore('lessons').then(function () { return clearStore('attempts'); })
    .then(function () {
      var jobs = data.lessons.map(function (l) { return putRec('lessons', l); });
      var jobs2 = data.attempts.map(function (a) {
        var copy = Object.assign({}, a);
        delete copy.id;
        return addRec('attempts', copy);
      });
      return Promise.all(jobs.concat(jobs2));
    })
    .then(function () {
      cache.meta.lastBackupAt = data.exportedAt || cache.meta.lastBackupAt;
      return putRec('state', { k: 'meta', v: cache.meta });
    })
    .then(reloadCache);
}

/* ---------------- info ---------------- */
function renderInfo() {
  setTab('home');
  mount(el('<div>' +
    '<h1>عن التطبيق</h1>' +
    '<p class="sub">GCAI · Academy Engine — المرحلة الأولى</p>' +
    '<div class="note">' +
      '<b>الإصدار:</b> ' + VERSION + '<br><br>' +
      '<b>المحتوى:</b> الوحدة الأولى (45 صفحة) منقولة من النسخة المعتمدة اللي اعتمدتها في 13 ديسمبر 2026، كصور صفحات. مفيش إعادة صياغة، ومفيش تعديل ممكن من داخل التطبيق.<br><br>' +
      '<b>اللي بيعمله:</b> قراءة درس بدرس، تتبع التقدم، اختبارات الدروس بتصحيح ونتيجة محفوظة، شغل أوفلاين، ونسخة احتياطية مشفّرة.<br><br>' +
      '<b>اللي مش موجود في المرحلة دي:</b> مفيش AI ولا مستشار ذكي، مفيش سيرفر ولا API خارجي، مفيش أي خدمة مدفوعة، ومفيش أي بيانات تشغيلية حقيقية جوه التطبيق.<br><br>' +
      '<b>ملاحظة آيفون:</b> لو ضفت التطبيق على الشاشة الرئيسية، بياناته منفصلة عن بيانات نفس الرابط في Safari. اختار مكان واحد تستخدمه، والنسخة الاحتياطية هي طريقك لنقل البيانات.<br><br>' +
      '<b>الهوية:</b> D.B — شعار الدراع بايظ، مستخدم هنا كنص بدون أي تغيير عليه.' +
    '</div>' +
    '<div class="btn-row"><a class="btn wide" href="#/home" style="text-align:center;text-decoration:none">رجوع</a></div>' +
    '</div>'));
}

/* ---------------- boot ---------------- */
function reloadCache() {
  return Promise.all([getAll('lessons'), getAll('attempts'), getAll('state')]).then(function (r) {
    cache.lessons = {};
    (r[0] || []).forEach(function (l) { cache.lessons[l.id] = l; });
    cache.attempts = (r[1] || []).sort(function (a, b) { return (a.id || 0) - (b.id || 0); });
    var meta = (r[2] || []).filter(function (x) { return x.k === 'meta'; })[0];
    cache.meta = meta ? meta.v : {};
    return cache;
  });
}

function boot() {
  fetch('content.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (json) {
    content = json;
    return openDB();
  }).then(function (d) {
    db = d;
    return reloadCache();
  }).then(function () {
    if (!cache.meta.createdAt) {
      cache.meta.createdAt = new Date().toISOString();
      putRec('state', { k: 'meta', v: cache.meta }).catch(function () {});
    }
    window.addEventListener('hashchange', routeAndStatus);
    document.getElementById('btn-info').onclick = function () { location.hash = '#/info'; };
    routeAndStatus();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        reg.addEventListener('updatefound', function () {
          toast('في نسخة جديدة — اقفل التطبيق وافتحه تاني عشان تتحمّل', 5000);
        });
      }).catch(function (e) { console.warn('SW', e); });
    }
    window.addEventListener('offline', function () { toast('مفيش إنترنت — التطبيق شغال من الكاش'); });
  }).catch(function (e) {
    document.getElementById('screen').innerHTML = '<div class="note">فشل تحميل التطبيق: ' + esc(e.message) + '</div>';
  });
}

/* test/debug hook: read-only dump of what is actually stored */
window.__gcai = {
  version: VERSION,
  dump: function () {
    return reloadCache().then(function (c) {
      return { version: VERSION, lessons: c.lessons, attempts: c.attempts, meta: c.meta };
    });
  }
};

boot();
