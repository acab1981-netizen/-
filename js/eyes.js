const API_BASE = 'https://spinaok-bot.onrender.com';
// Telegram SDK may load after this module (async), so always read it lazily.
const tg = () => window.Telegram?.WebApp;
const TG_READY_EVENT = 'spinaok-telegram-ready';
const EXERCISES = [
  {
    id: 'blink', icon: '😉', title: 'Частое моргание', duration: 40, pro: false, tag: 'Увлажнение',
    desc: 'Мягко моргайте, чтобы увлажнить глаза и снять сухость.',
    steps: [{ name: 'Моргайте мягко', hint: 'Закрывайте и открывайте глаза в спокойном темпе. Не зажмуривайтесь сильно.', mode: 'blink', duration: 40, blinkGoal: 20 }],
  },
  {
    id: 'pendulum', icon: '↔️', title: 'Маятник', duration: 45, pro: false, tag: 'Фокус',
    desc: 'Следите глазами за точкой, которая плавно движется влево-вправо.',
    steps: [{ name: 'Следите за точкой', hint: 'Двигайте только глазами, голова остаётся неподвижной.', mode: 'follow', pattern: 'pendulum', duration: 45 }],
  },
  {
    id: 'eight', icon: '∞', title: 'Восьмёрка', duration: 50, pro: false, tag: 'Координация',
    desc: 'Плавное слежение за точкой по траектории восьмёрки.',
    steps: [{ name: 'Рисуйте глазами восьмёрку', hint: 'Следите за точкой плавно, без рывков.', mode: 'follow', pattern: 'eight', duration: 50 }],
  },
  {
    id: 'nearfar', icon: '👆', title: 'Близко — Далеко', duration: 50, pro: false, tag: 'Аккомодация',
    desc: 'Переводите фокус с ближней точки на дальнюю, тренируя аккомодацию.',
    steps: [
      { name: 'Близко', hint: 'Посмотрите на палец/точку близко к экрану (или на точку на экране).', mode: 'near', duration: 25 },
      { name: 'Далеко', hint: 'Переведите взгляд вдаль за экран на 2-3 метра, затем вернитесь к точке.', mode: 'far', duration: 25 },
    ],
  },
  {
    id: 'palming', icon: '👐', title: 'Пальминг', duration: 45, pro: false, tag: 'Расслабление',
    desc: 'Закройте глаза ладонями без давления и дайте глазам отдохнуть.',
    steps: [{ name: 'Пальминг', hint: 'Согрейте ладони и мягко прикройте ими закрытые глаза. Дышите спокойно.', mode: 'palming', duration: 45 }],
  },
  {
    id: 'pro_complex', icon: '⭐', title: 'PRO-комплекс', duration: 150, pro: true, tag: 'PRO',
    desc: 'Полный комплекс: моргание, диагонали, циферблат и пальминг с AI-контролем.',
    steps: [
      { name: 'Частое моргание', hint: 'Мягко моргайте в спокойном темпе.', mode: 'blink', duration: 30, blinkGoal: 15 },
      { name: 'Диагонали', hint: 'Следите за точкой по диагоналям.', mode: 'follow', pattern: 'diagonal', duration: 35 },
      { name: 'Циферблат', hint: 'Следите за точкой по кругу, как по циферблату.', mode: 'follow', pattern: 'clock', duration: 40 },
      { name: 'Пальминг', hint: 'Закройте глаза ладонями и расслабьтесь.', mode: 'palming', duration: 45 },
    ],
  },
];

const state = {
  pro: false,
  paidUntil: 0,
  streak: 0,
  aiEnabled: false,
  aiReady: false,
  aiLoading: false,
  faceLandmarker: null,
  stream: null,
  rafId: null,
  lastVideoTime: -1,
  lastDetectTs: 0,
  camOk: false,
  blinkCount: 0,
  blinkArmed: true,
  focusSamples: 0,
  focusHits: 0,
  sessionBlinks: 0,
  sessionFocusSamples: 0,
  sessionFocusHits: 0,
  playing: false,
  paused: false,
  exercise: null,
  stepIndex: 0,
  stepRemaining: 0,
  timerId: null,
  tickStart: 0,
  targetX: 0.5,
  targetY: 0.5,
};

const $ = (id) => document.getElementById(id);
const grid = $('exerciseGrid');
const player = $('player');
const aiToggle = $('aiToggle');

function applyTheme() {
  const tp = tg()?.themeParams || {};
  const root = document.documentElement.style;
  const map = {
    '--bg': tp.bg_color, '--bg2': tp.secondary_bg_color, '--text': tp.text_color,
    '--muted': tp.hint_color, '--accent': tp.button_color, '--card': tp.secondary_bg_color,
  };
  for (const [k, v] of Object.entries(map)) if (v) root.setProperty(k, v);
  if (tp.button_text_color) root.setProperty('--btn-text', tp.button_text_color);
}

function haptic(type = 'light') {
  try {
    if (type === 'selection') tg()?.HapticFeedback?.selectionChanged();
    else tg()?.HapticFeedback?.impactOccurred(type);
  } catch {}
}

function showModal(title, text, actions = []) {
  $('modalTitle').textContent = title;
  $('modalText').textContent = text;
  const box = $('modalActions');
  box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = `btn ${a.ghost ? 'btn--ghost' : ''} ${a.warn ? 'btn--warn' : ''}`;
    b.textContent = a.label;
    b.onclick = () => { hideModal(); a.onClick?.(); };
    box.appendChild(b);
  }
  $('modal').classList.remove('hidden');
}
function hideModal() { $('modal').classList.add('hidden'); }

function fmtTime(s) { const m = Math.floor(s/60); const ss = s%60; return `${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}`; }

function openBuyPro() {
  const url = 'https://t.me/spinaok01_bot?start=buy_pro';
  if (window.Telegram && window.Telegram.WebApp) {
    window.Telegram.WebApp.openTelegramLink(url);
    window.Telegram.WebApp.close();
  } else {
    window.open(url, '_blank');
  }
}

function proCacheKey(userId) { return `spinaok_pro_${userId}`; }
function readProCache(userId) {
  try {
    const raw = localStorage.getItem(proCacheKey(userId));
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (Date.now() - Number(v.ts || 0) > 3 * 86400000) return null;
    return !!v.pro;
  } catch { return null; }
}
function writeProCache(userId, pro) {
  try { localStorage.setItem(proCacheKey(userId), JSON.stringify({ pro: !!pro, ts: Date.now() })); } catch {}
}

function setProUI(isPro) {
  const line = $('proStatusLine');
  const buyBtn = $('buyProBtn');
  state.pro = !!isPro;
  line.onclick = null;
  line.style.cursor = '';
  if (state.pro) {
    line.textContent = '✅ PRO активен';
    line.className = 'status-line ok';
    buyBtn.classList.add('hidden');
  } else {
    line.textContent = 'PRO не активен — AI-трекинг доступен после активации.';
    line.className = 'status-line warn';
    buyBtn.classList.remove('hidden');
  }
}

async function fetchPro() {
  const initData = tg()?.initData || '';
  const userId = tg()?.initDataUnsafe?.user?.id;
  const line = $('proStatusLine');
  const buyBtn = $('buyProBtn');
  if (!userId) {
    line.textContent = 'Откройте Mini App из Telegram для проверки PRO.';
    line.className = 'status-line warn';
    buyBtn.classList.remove('hidden');
    return;
  }
  // Admin safety fallback (client-side hint; backend is authoritative)
  const adminFallback = Number(userId) === 378562051;
  if (!initData) {
    // /api/user_status accepts plain user_id, so we can still check PRO.
    try {
      const ctrl0 = new AbortController();
      const t0 = setTimeout(() => ctrl0.abort(), 60000);
      const res0 = await fetch(`${API_BASE}/api/user_status?user_id=${encodeURIComponent(userId)}`, { signal: ctrl0.signal, cache: 'no-store' });
      clearTimeout(t0);
      if (res0.ok) {
        const data0 = await res0.json();
        const isPro0 = !!(data0.is_pro ?? data0.pro) || adminFallback;
        setProUI(isPro0);
        writeProCache(userId, isPro0);
        if (isPro0) line.textContent = `✅ PRO активен${state.streak ? `. Серия: ${state.streak} дн.` : ''}`;
        return;
      }
    } catch (e) {
      console.warn('user_status fallback error', e);
    }
    const cached = readProCache(userId);
    if (cached || adminFallback) {
      setProUI(true);
      line.textContent = cached ? '✅ PRO активен (из сохранённого статуса)' : '✅ PRO активен';
      return;
    }
    line.textContent = 'Откройте Mini App из Telegram для проверки PRO.';
    line.className = 'status-line warn';
    buyBtn.classList.remove('hidden');
    return;
  }
  line.textContent = 'Проверяем статус PRO… (первый запуск сервера может занять до 50 сек)';
  line.className = 'status-line';
  try {
    const ctrl = new AbortController();
    // Render free tier can take up to ~50s to wake up after inactivity.
    const t = setTimeout(() => ctrl.abort(), 60000);
    let res = await fetch(`${API_BASE}/api/user/${userId}?init_data=${encodeURIComponent(initData)}`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) {
      // fallback to /api/user_status
      const ctrl2 = new AbortController();
      const t2 = setTimeout(() => ctrl2.abort(), 60000);
      res = await fetch(`${API_BASE}/api/user_status?user_id=${encodeURIComponent(userId)}&init_data=${encodeURIComponent(initData)}`, { signal: ctrl2.signal, cache: 'no-store' });
      clearTimeout(t2);
    }
    if (!res.ok) throw new Error('bad status ' + res.status);
    const data = await res.json();
    const isPro = !!(data.is_pro ?? data.pro) || adminFallback;
    state.paidUntil = Number(data.paid_until || 0);
    state.streak = Number(data.streak_days || 0);
    setProUI(isPro);
    writeProCache(userId, isPro);
    if (state.pro) line.textContent = `✅ PRO активен${state.streak ? `. Серия: ${state.streak} дн.` : ''}`;
  } catch (e) {
    console.warn('fetchPro error', e);
    const cached = readProCache(userId);
    if (adminFallback || cached) {
      setProUI(true);
      line.textContent = adminFallback ? '✅ PRO активен' : '✅ PRO активен (из сохранённого статуса)';
      return;
    }
    line.textContent = 'Не удалось проверить PRO (' + (e && e.message ? e.message : 'нет связи') + '). Нажмите, чтобы повторить.';
    line.className = 'status-line warn';
    line.style.cursor = 'pointer';
    line.onclick = () => { line.onclick = null; line.style.cursor = ''; fetchPro(); };
    buyBtn.classList.remove('hidden');
  }
}

function renderGrid() {
  grid.innerHTML = '';
  for (const ex of EXERCISES) {
    const card = document.createElement('div');
    card.className = 'ex-card';
    card.innerHTML = `
      <div class="ex-card__top">
        <div class="ex-card__icon">${ex.icon}</div>
        <div class="ex-card__meta">${ex.duration} сек</div>
      </div>
      <h3 class="ex-card__title">${ex.title}</h3>
      <p class="ex-card__desc">${ex.desc}</p>
      <div class="ex-card__footer">
        <span class="tag">${ex.tag}</span>
        ${ex.pro ? '<span class="tag tag--pro">PRO</span>' : ''}
      </div>`;
    card.onclick = () => onExerciseClick(ex);
    grid.appendChild(card);
  }
}

function onExerciseClick(ex) {
  if (ex.pro && !state.pro) {
    showModal('Нужен PRO', 'Этот комплекс доступен в PRO. Активируйте PRO, чтобы открыть расширенные упражнения и AI-трекинг.', [
      { label: '💳 Оформить PRO в боте', onClick: openBuyPro },
      { label: 'Позже', ghost: true, onClick: () => {} },
    ]);
    return;
  }
  startExercise(ex);
}
async function ensureAiReady() {
  if (state.faceLandmarker) return true;
  if (state.aiLoading) return false;
  state.aiLoading = true;
  $('camBadge').textContent = '⏳ Загрузка AI…';
  $('camBadge').className = 'cam-badge warn';
  try {
    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    state.faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
    });
    state.aiReady = true;
    return true;
  } catch (e) {
    console.warn('AI load failed, fallback to CPU/GPU issue', e);
    try {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      state.faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
      });
      state.aiReady = true;
      return true;
    } catch (e2) {
      console.warn('AI unavailable', e2);
      return false;
    }
  } finally {
    state.aiLoading = false;
  }
}

function cameraErrorMessage(e) {
  const name = (e && e.name) || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Нет доступа к камере — разрешите камеру в настройках Telegram/браузера.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Камера не найдена на устройстве.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Камера занята другим приложением. Закройте другие приложения и попробуйте снова.';
  }
  if (name === 'OverconstrainedError') {
    return 'Фронтальная камера недоступна на этом устройстве.';
  }
  if (name === 'SecurityError') {
    return 'Доступ к камере заблокирован настройками безопасности (нужен HTTPS/разрешение).';
  }
  return 'Не удалось включить камеру. Проверьте разрешения в настройках Telegram.';
}

async function startCamera() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Object.assign(new Error('no mediaDevices'), { name: 'NotFoundError' });
    }
    state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    const v = $('camVideo');
    v.srcObject = state.stream;
    await v.play();
    state.camOk = true;
    $('camBadge').textContent = '👁 Камера видит глаза';
    $('camBadge').className = 'cam-badge ok';
    $('stage').classList.add('cam-on');
    startDetectLoop();
    return { ok: true };
  } catch (e) {
    console.warn('camera denied/unavailable', e);
    const msg = cameraErrorMessage(e);
    stopCamera();
    $('camBadge').textContent = '📷 Камера выкл';
    $('camBadge').className = 'cam-badge warn';
    $('camBadge').title = msg;
    return { ok: false, error: e, message: msg };
  }
}

function stopCamera() {
  if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
  if (state.stream) {
    state.stream.getTracks().forEach(t => { try { t.stop(); } catch {} });
    state.stream = null;
  }
  const v = $('camVideo');
  v.srcObject = null;
  state.camOk = false;
  state.lastVideoTime = -1;
  $('stage').classList.remove('cam-on');
}

function startDetectLoop() {
  const v = $('camVideo');
  const loop = (ts) => {
    state.rafId = requestAnimationFrame(loop);
    if (!state.playing || state.paused || !state.faceLandmarker || !state.stream) return;
    if (ts - state.lastDetectTs < 66) return;
    state.lastDetectTs = ts;
    if (v.readyState < 2 || v.currentTime === state.lastVideoTime) return;
    state.lastVideoTime = v.currentTime;
    try {
      const res = state.faceLandmarker.detectForVideo(v, performance.now());
      handleDetection(res);
    } catch {}
  };
  state.rafId = requestAnimationFrame(loop);
}

function blendshapeScore(res, name) {
  const cats = res?.faceBlendshapes?.[0]?.categories || [];
  for (const c of cats) if (c.categoryName === name) return c.score || 0;
  return 0;
}

function handleDetection(res) {
  const step = state.exercise?.steps[state.stepIndex];
  if (!step) return;
  const hasFace = (res?.faceLandmarks?.length || 0) > 0;

  if (step.mode === 'palming') {
    $('camBadge').textContent = hasFace ? '👁 Камера видит глаза' : '😌 Отдыхайте, таймер идёт';
    $('camBadge').className = `cam-badge ${hasFace ? 'ok' : 'warn'}`;
    return;
  }

  if (!hasFace) {
    $('camBadge').textContent = '⚠️ Держите лицо в кадре';
    $('camBadge').className = 'cam-badge warn';
    return;
  }
  $('camBadge').textContent = '👁 Камера видит глаза';
  $('camBadge').className = 'cam-badge ok';

  const blinkL = blendshapeScore(res, 'eyeBlinkLeft');
  const blinkR = blendshapeScore(res, 'eyeBlinkRight');
  const blink = (blinkL + blinkR) / 2;

  if (step.mode === 'blink') {
    if (blink > 0.5 && state.blinkArmed) {
      state.blinkArmed = false;
      state.blinkCount++;
      state.sessionBlinks++;
      $('blinkCount').textContent = String(state.blinkCount);
      haptic('selection');
    } else if (blink < 0.35) {
      state.blinkArmed = true;
    }
  }

  if (step.mode === 'follow') {
    const lookOutL = blendshapeScore(res, 'eyeLookOutLeft');
    const lookInL = blendshapeScore(res, 'eyeLookInLeft');
    const lookOutR = blendshapeScore(res, 'eyeLookOutRight');
    const lookInR = blendshapeScore(res, 'eyeLookInRight');
    const lookUp = (blendshapeScore(res, 'eyeLookUpLeft') + blendshapeScore(res, 'eyeLookUpRight')) / 2;
    const lookDown = (blendshapeScore(res, 'eyeLookDownLeft') + blendshapeScore(res, 'eyeLookDownRight')) / 2;
    const gazeX = (lookOutL + lookInR - lookInL - lookOutR);
    const gazeY = (lookDown - lookUp);
    const tx = (state.targetX - 0.5) * 2;
    const ty = (state.targetY - 0.5) * 2;
    const dx = gazeX - tx;
    const dy = gazeY - ty;
    const dist = Math.sqrt(dx*dx + dy*dy);
    const ok = dist < 0.9;
    state.focusSamples++;
    state.sessionFocusSamples++;
    if (ok) { state.focusHits++; state.sessionFocusHits++; }
    const pct = state.focusSamples ? Math.round((state.focusHits / state.focusSamples) * 100) : 100;
    $('focusPct').textContent = pct + '%';
    $('target').classList.toggle('good', ok);
    $('target').classList.toggle('warn', !ok);
    $('target').classList.toggle('pulse', !ok);
  }
}

function setTarget(x, y) {
  state.targetX = x; state.targetY = y;
  const t = $('target');
  t.style.left = `${x*100}%`;
  t.style.top = `${y*100}%`;
}

function animateTarget(step, elapsedMs) {
  const t = elapsedMs / 1000;
  let x = 0.5, y = 0.5;
  if (step.mode === 'follow') {
    const p = step.pattern;
    if (p === 'pendulum') { x = 0.5 + 0.38 * Math.sin(t * 1.2); y = 0.5; }
    else if (p === 'eight') { x = 0.5 + 0.32 * Math.sin(t * 1.1); y = 0.5 + 0.22 * Math.sin(t * 2.2); }
    else if (p === 'diagonal') { const s = Math.sin(t * 0.9); x = 0.5 + 0.34 * s; y = 0.5 + 0.28 * (Math.floor(t / (Math.PI/0.9)) % 2 === 0 ? s : -s); }
    else if (p === 'clock') { const a = t * 0.8 - Math.PI/2; x = 0.5 + 0.32 * Math.cos(a); y = 0.5 + 0.28 * Math.sin(a); }
  } else if (step.mode === 'near') { const s = 0.5 + 0.5*Math.sin(t*1.5); const size = 20 + 24*s; $('target').style.width = size+'px'; $('target').style.height = size+'px'; x=0.5; y=0.5; }
  else if (step.mode === 'far') { $('target').style.width = '16px'; $('target').style.height = '16px'; x=0.5; y=0.5; }
  else { $('target').style.width = '28px'; $('target').style.height = '28px'; x=0.5; y=0.5; }
  setTarget(x, y);
}

function resetStepUi(step) {
  state.blinkCount = 0; state.blinkArmed = true; state.focusSamples = 0; state.focusHits = 0;
  $('blinkCount').textContent = '0';
  $('blinkGoal').textContent = String(step.blinkGoal || 20);
  $('focusPct').textContent = '100%';
  $('blinkCounter').classList.toggle('hidden', step.mode !== 'blink' || !state.aiEnabled || !state.camOk);
  $('focusMeter').classList.toggle('hidden', step.mode !== 'follow' || !state.aiEnabled || !state.camOk);
  $('target').classList.remove('good','warn','pulse');
  $('target').style.width = '28px'; $('target').style.height = '28px';
  if (step.mode === 'palming') { $('target').style.opacity = '0.25'; }
  else { $('target').style.opacity = '1'; }
}

async function startExercise(ex) {
  state.exercise = ex;
  state.stepIndex = 0;
  state.sessionBlinks = 0; state.sessionFocusSamples = 0; state.sessionFocusHits = 0;
  state.playing = true; state.paused = false;
  $('playerName').textContent = ex.title;
  player.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  let camWanted = state.aiEnabled;
  if (camWanted) {
    const okAi = await ensureAiReady();
    if (okAi) {
      const camRes = await startCamera();
      if (!camRes.ok) {
        const reason = camRes.message || 'Нет доступа к камере.';
        $('camBadge').textContent = '📷 Камера выкл';
        $('camBadge').className = 'cam-badge warn';
        $('stageHint').textContent = reason;
        showModal('Камера недоступна', reason + '\n\nПродолжаем в обычном режиме.', [{ label: 'Продолжить', onClick: () => {} }]);
        camWanted = false;
        state.aiEnabled = false;
        aiToggle.checked = false;
      }
    } else {
      showModal('AI недоступен', 'Не удалось загрузить AI-модуль, продолжаем в обычном режиме.', [{ label: 'Продолжить', onClick: () => {} }]);
      camWanted = false;
      state.aiEnabled = false;
      aiToggle.checked = false;
    }
  }
  if (!camWanted && !state.stream) {
    $('camBadge').textContent = '📷 Камера выкл';
    $('camBadge').className = 'cam-badge';
    $('stage').classList.remove('cam-on');
  }
  startStep(0);
}

function startStep(idx) {
  const ex = state.exercise;
  if (!ex || idx >= ex.steps.length) { finishExercise(); return; }
  state.stepIndex = idx;
  const step = ex.steps[idx];
  state.stepRemaining = step.duration;
  $('playerStep').textContent = `Шаг ${idx+1}/${ex.steps.length}: ${step.name}`;
  $('stageHint').textContent = step.hint;
  $('timer').textContent = fmtTime(step.duration);
  $('progressBar').style.width = '0%';
  resetStepUi(step);
  animateTarget(step, 0);
  runTimer();
}

function runTimer() {
  clearInterval(state.timerId);
  state.tickStart = performance.now();
  let elapsed = 0;
  const step = state.exercise.steps[state.stepIndex];
  const total = step.duration;
  const tick = () => {
    if (!state.playing || state.paused) return;
    elapsed += 0.2;
    const left = Math.max(0, Math.ceil(total - elapsed));
    state.stepRemaining = left;
    $('timer').textContent = fmtTime(left);
    $('progressBar').style.width = `${Math.min(100, (elapsed/total)*100)}%`;
    animateTarget(step, elapsed * 1000);
    // refresh visibility in case cam state changed
    $('blinkCounter').classList.toggle('hidden', step.mode !== 'blink' || !state.aiEnabled || !state.camOk);
    $('focusMeter').classList.toggle('hidden', step.mode !== 'follow' || !state.aiEnabled || !state.camOk);
    if (elapsed >= total) { clearInterval(state.timerId); nextStep(); }
  };
  state.timerId = setInterval(tick, 200);
}

function nextStep() { clearInterval(state.timerId); startStep(state.stepIndex + 1); }

function pauseToggle() {
  if (!state.playing) return;
  state.paused = !state.paused;
  $('pauseBtn').textContent = state.paused ? 'Продолжить' : 'Пауза';
  if (!state.paused) { runTimer(); } else { clearInterval(state.timerId); }
}

async function finishExercise() {
  clearInterval(state.timerId);
  state.playing = false;
  stopCamera();
  const usedAi = state.aiEnabled && (state.sessionBlinks > 0 || state.sessionFocusSamples > 0);
  const focusPct = state.sessionFocusSamples ? Math.round((state.sessionFocusHits / state.sessionFocusSamples) * 100) : 0;
  await accrueStreak();
  player.classList.add('hidden');
  document.body.style.overflow = '';
  let text = 'Упражнение завершено! Глазам стало легче.';
  if (state.aiEnabled && (state.sessionFocusSamples > 0 || state.sessionBlinks > 0)) {
    text = `👁 Вы моргнули ${state.sessionBlinks} раз • 🎯 Точность слежения: ${focusPct}%`;
  } else if (state.aiEnabled) {
    text = 'Тренировка завершена. AI-статистика появится, когда камера увидит лицо во время упражнений.';
  }
  showModal('Готово!', text, [
    { label: 'К упражнениям', onClick: () => {} },
  ]);
}

async function accrueStreak() {
  const initData = tg()?.initData || '';
  const userId = tg()?.initDataUnsafe?.user?.id;
  if (!initData || !userId) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(`${API_BASE}/api/user/${userId}?init_data=${encodeURIComponent(initData)}`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
  } catch {}
}

function closePlayer() {
  clearInterval(state.timerId);
  state.playing = false; state.paused = false;
  stopCamera();
  player.classList.add('hidden');
  document.body.style.overflow = '';
}

$('closePlayer').onclick = closePlayer;
$('pauseBtn').onclick = pauseToggle;
$('skipBtn').onclick = () => { if (state.playing) nextStep(); };

aiToggle.addEventListener('change', async (e) => {
  if (e.target.checked) {
    if (!state.pro) {
      e.target.checked = false;
      showModal('AI-трекинг — PRO', 'AI-трекинг взгляда доступен в PRO. Активируйте PRO, чтобы включить контроль по камере.', [
        { label: '💳 Оформить PRO в боте', onClick: openBuyPro },
        { label: 'Позже', ghost: true, onClick: () => {} },
      ]);
      return;
    }
    state.aiEnabled = true;
  } else {
    state.aiEnabled = false;
    stopCamera();
    $('camBadge').textContent = '👁 Камера выкл';
    $('camBadge').className = 'cam-badge';
  }
});

window.addEventListener('beforeunload', stopCamera);
document.addEventListener('visibilitychange', () => { if (document.hidden && !state.playing) stopCamera(); });

(async function init() {
  try { tg()?.ready(); tg()?.expand(); } catch {}
  applyTheme();
  tg()?.onEvent?.('themeChanged', applyTheme);
  window.addEventListener(TG_READY_EVENT, () => {
    try { tg()?.ready(); tg()?.expand(); } catch {}
    applyTheme();
    fetchPro();
  });
  $('buyProBtn').onclick = openBuyPro;
  $('camBadge').style.cursor = 'pointer';
  $('camBadge').onclick = async () => {
    if (!state.playing) return;
    if (state.camOk && state.aiEnabled) return;
    if (!state.pro) {
      showModal('AI-трекинг — PRO', 'AI-трекинг взгляда доступен в PRO. Активируйте PRO, чтобы включить контроль по камере.', [
        { label: '💳 Оформить PRO в боте', onClick: openBuyPro },
        { label: 'Позже', ghost: true, onClick: () => {} },
      ]);
      return;
    }
    state.aiEnabled = true;
    aiToggle.checked = true;
    $('camBadge').textContent = '⏳ Включаем камеру…';
    $('camBadge').className = 'cam-badge warn';
    const okAi = await ensureAiReady();
    if (!okAi) {
      showModal('AI недоступен', 'Не удалось загрузить AI-модуль. Попробуйте позже.', [{ label: 'Ок', onClick: () => {} }]);
      return;
    }
    const camRes = await startCamera();
    if (!camRes.ok) {
      $('stageHint').textContent = camRes.message || 'Нет доступа к камере.';
      showModal('Камера недоступна', camRes.message || 'Нет доступа к камере.', [{ label: 'Ок', onClick: () => {} }]);
      return;
    }
    resetStepUi(state.exercise.steps[state.stepIndex]);
  };
  renderGrid();
  await fetchPro();
})();
