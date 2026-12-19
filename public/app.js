'use strict';

(() => {
  // =========================================================================
  // Constants & Default Settings (3 clean modes: bilingual / cn / jp)
  // =========================================================================
  const LANG_MODES = ['bilingual', 'cn', 'jp'];
  const LANG_LABELS = {
    bilingual: '中日双语',
    cn: '简体中文',
    jp: '日本語',
  };
  const LANG_SHORT = {
    bilingual: '双语',
    cn: '中文',
    jp: '日文',
  };
  const SPEAKER_NAMES = {
    setsumi: { jp: 'セツミ', cn: '濑津美' },
    himeko:  { jp: '姫子',   cn: '姬子' },
    yuka:    { jp: '優花',   cn: '优花' },
    chihiro: { jp: '千尋',   cn: '千寻' },
    other:   { jp: '',       cn: '' },
  };

  const DEFAULT_SETTINGS = {
    langMode: 'bilingual',      // 'bilingual' | 'cn' | 'jp'
    bilingualOrder: 'jp-top',   // 'jp-top' | 'cn-top'
    revealMode: 'typewriter',   // 'typewriter' | 'fade'
    fontFamily: 'serif',        // 'serif' | 'sans'
    fontSize: 21,               // 16..28
    textSpeed: 28,              // ms per char (10..60)
    autoDelay: 1600,            // ms after text+voice complete
    voiced: true,
    bgmVolume: 62,
    voiceVolume: 92,
    sfxVolume: 68,
    grain: true,
    showSpeaker: true,
  };

  // =========================================================================
  // Application State
  // =========================================================================
  let availableLangModes = ['bilingual', 'cn', 'jp'];
  let story = null;
  let chapterById = new Map();
  let profile = {
    settings: { ...DEFAULT_SETTINGS },
    autoSave: null,
    slots: {},
    completedChapters: [],
  };

  let inReader = false;
  let currentChapter = null;
  let eventIndex = 0;
  let currentSayIndex = -1;
  let currentSayEvent = null;
  let currentSayNum = 0;
  let runToken = 0;
  let isBusyWait = false;
  let activeWaitResolve = null;

  let isRevealing = false;
  let revealRaf = null;
  let currentFullJp = '';
  let currentFullCn = '';

  let autoPlay = false;
  let autoTimer = null;
  let isSkipping = false;
  let skipTimer = null;
  let ctrlHoldTimer = null;
  let chapterToastTimer = null;
  let endWorkTimer = null;
  let uiHidden = false;
  let hudIdleTimer = null;

  let activeBgLayer = 'a';
  let currentBgSrc = 'black';
  let currentMonocro = null;
  let currentBgmSrc = null;
  let currentBgmLoop = true;
  let activeChapterTab = 'narc1';

  let backlog = [];
  const preloadCache = new Map();

  // =========================================================================
  // Audio Controller (BGM smooth fade + Voice + Multi-channel SFX/Loops)
  // =========================================================================
  class AudioEngine {
    constructor() {
      this.bgmEl = new Audio();
      this.bgmEl.preload = 'auto';
      this.bgmFadeRaf = null;
      this.bgmCurrentSrc = null;

      this.voiceEl = new Audio();
      this.voiceEl.preload = 'auto';
      this.voicePlaying = false;
      this.voiceOnEnd = null;
      this.voiceEl.addEventListener('ended', () => {
        this.voicePlaying = false;
        if (this.voiceOnEnd) {
          const cb = this.voiceOnEnd;
          this.voiceOnEnd = null;
          cb();
        }
      });
      this.voiceEl.addEventListener('error', () => {
        this.voicePlaying = false;
      });

      this.sfxChannels = new Map();
      this.titleBgmPlaying = false;
    }

    get bgmVol()   { return Math.max(0, Math.min(1, profile.settings.bgmVolume / 100)); }
    get voiceVol() { return Math.max(0, Math.min(1, profile.settings.voiceVolume / 100)); }
    get sfxVol()   { return Math.max(0, Math.min(1, profile.settings.sfxVolume / 100)); }

    applyVolumes() {
      if (!this.bgmFadeRaf && this.bgmCurrentSrc) {
        this.bgmEl.volume = this.bgmVol;
      }
      this.voiceEl.volume = this.voiceVol;
      for (const item of this.sfxChannels.values()) {
        if (!item.fadeRaf) item.audio.volume = this.sfxVol;
      }
    }

    playBgm(src, loop = true) {
      if (!src) return;
      if (this.bgmFadeRaf) {
        cancelAnimationFrame(this.bgmFadeRaf);
        this.bgmFadeRaf = null;
      }
      if (this.bgmCurrentSrc === src && !this.bgmEl.paused) {
        this.bgmEl.loop = loop;
        this.bgmEl.volume = this.bgmVol;
        return;
      }
      this.bgmCurrentSrc = src;
      this.bgmEl.src = '/asset/' + encodeAssetPath(src);
      this.bgmEl.loop = loop;
      this.bgmEl.volume = this.bgmVol;
      this.bgmEl.currentTime = 0;
      this.bgmEl.play().catch(() => {});
    }

    fadeOutBgm(dur = 2000) {
      if (!this.bgmCurrentSrc || this.bgmEl.paused) {
        this.stopBgm();
        return;
      }
      if (this.bgmFadeRaf) cancelAnimationFrame(this.bgmFadeRaf);
      const startVol = this.bgmEl.volume;
      const startTime = performance.now();
      const targetDur = Math.max(120, isSkipping ? Math.min(dur, 150) : dur);

      const step = (now) => {
        const p = Math.min(1, (now - startTime) / targetDur);
        this.bgmEl.volume = Math.max(0, startVol * (1 - p));
        if (p < 1) {
          this.bgmFadeRaf = requestAnimationFrame(step);
        } else {
          this.bgmFadeRaf = null;
          this.stopBgm();
        }
      };
      this.bgmFadeRaf = requestAnimationFrame(step);
    }

    stopBgm() {
      if (this.bgmFadeRaf) {
        cancelAnimationFrame(this.bgmFadeRaf);
        this.bgmFadeRaf = null;
      }
      this.bgmEl.pause();
      this.bgmEl.removeAttribute('src');
      this.bgmEl.load();
      this.bgmCurrentSrc = null;
      this.titleBgmPlaying = false;
    }

    playVoice(src, onEnd = null) {
      this.stopVoice();
      if (!src || !profile.settings.voiced) {
        if (onEnd) onEnd();
        return;
      }
      this.voiceOnEnd = onEnd;
      this.voicePlaying = true;
      this.voiceEl.src = '/asset/' + encodeAssetPath(src);
      this.voiceEl.volume = this.voiceVol;
      this.voiceEl.currentTime = 0;
      this.voiceEl.play().catch(() => {
        this.voicePlaying = false;
        if (this.voiceOnEnd) {
          const cb = this.voiceOnEnd;
          this.voiceOnEnd = null;
          cb();
        }
      });
    }

    stopVoice() {
      this.voiceOnEnd = null;
      this.voicePlaying = false;
      this.voiceEl.pause();
      this.voiceEl.currentTime = 0;
    }

    playSfx(ch, src, loop = false) {
      this.stopSfx(ch, 0);
      if (!src) return;
      const a = new Audio('/asset/' + encodeAssetPath(src));
      a.loop = loop;
      a.volume = this.sfxVol;
      const rec = { audio: a, loop, src, fadeRaf: null };
      this.sfxChannels.set(ch, rec);
      a.addEventListener('ended', () => {
        if (!loop && this.sfxChannels.get(ch) === rec) {
          this.sfxChannels.delete(ch);
        }
      });
      a.play().catch(() => {});
    }

    stopSfx(ch, fadeMs = 350) {
      const rec = this.sfxChannels.get(ch);
      if (!rec) return;
      if (rec.fadeRaf) cancelAnimationFrame(rec.fadeRaf);
      if (fadeMs <= 0 || rec.audio.paused) {
        rec.audio.pause();
        this.sfxChannels.delete(ch);
        return;
      }
      const startVol = rec.audio.volume;
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / fadeMs);
        rec.audio.volume = Math.max(0, startVol * (1 - p));
        if (p < 1) {
          rec.fadeRaf = requestAnimationFrame(step);
        } else {
          rec.audio.pause();
          if (this.sfxChannels.get(ch) === rec) this.sfxChannels.delete(ch);
        }
      };
      rec.fadeRaf = requestAnimationFrame(step);
    }

    stopAllSfx() {
      for (const ch of [...this.sfxChannels.keys()]) {
        this.stopSfx(ch, 0);
      }
    }

    stopAll() {
      this.stopBgm();
      this.stopVoice();
      this.stopAllSfx();
    }
  }

  const audio = new AudioEngine();

  // =========================================================================
  // DOM References
  // =========================================================================
  const $ = (id) => document.getElementById(id);

  const elSetupScreen = $('setup-screen');
  const elTitleScreen = $('title-screen');
  const elTitleCharImg = $('title-char-img');
  const elReaderScreen = $('reader-screen');
  const elBtnContinue = $('btn-continue');
  const elContinueMeta = $('continue-meta');
  const elPillLang = $('pill-title-lang');
  const elPillVoice = $('pill-title-voice');
  const elPillBgm = $('pill-title-bgm');

  const elStageZone = $('stage-click-zone');
  const elStageMedia = $('stage-media');
  const elBgA = $('bg-a');
  const elBgB = $('bg-b');
  const elBgVeil = $('bg-veil');
  const elHudChapter = $('hud-chapter-label');
  const elHudCounter = $('hud-page-counter');
  const elProgressFill = $('progress-fill');

  const elTextStage = $('text-stage');
  const elSpeakerTag = $('speaker-tag');
  const elTextBlocks = $('text-blocks');
  const elTextJp = $('text-jp');
  const elTextCn = $('text-cn');
  const elPageCursor = $('page-cursor');

  const elBtnAuto = $('btn-auto');
  const elBtnSkip = $('btn-skip');
  const elBtnLang = $('btn-lang');
  const elBtnReplay = $('btn-replay');

  const elVideoOverlay = $('video-overlay');
  const elOpVideo = $('op-video');
  const elChapterToast = $('chapter-toast');
  const elToast = $('toast');

  // =========================================================================
  // Helpers
  // =========================================================================
  function encodeAssetPath(p) {
    return p.split('/').map(encodeURIComponent).join('/');
  }

  function stripBeat(s) {
    return (s || '').replace(/\u2060/g, '');
  }

  let toastTimer = null;
  function showToast(msg, duration = 1800) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.add('hidden'), duration);
  }

  let saveTimer = null;
  function persistProfile(immediate = false, notifyOnError = false) {
    try {
      localStorage.setItem('narcissu_modern_profile', JSON.stringify(profile));
    } catch (_) {}
    const doPost = () => {
      fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      })
        .then(res => {
          if (!res.ok && notifyOnError) {
            showToast('存档写入失败，请确认游戏目录可写', 3000);
          }
        })
        .catch(() => {
          if (notifyOnError) {
            showToast('本地服务已断开，请重新运行启动脚本', 3000);
          }
        });
    };
    if (saveTimer) clearTimeout(saveTimer);
    if (immediate) doPost();
    else saveTimer = setTimeout(doPost, 450);
  }

  function formatTimestamp(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getWorkMeta(workId) {
    return story.works.find(w => w.id === workId);
  }

  function formatSpeaker(speakerKey) {
    if (!speakerKey || !SPEAKER_NAMES[speakerKey]) return '';
    const sp = SPEAKER_NAMES[speakerKey];
    if (!sp.jp && !sp.cn) return '';
    const m = profile.settings.langMode;
    if (m === 'jp') return sp.jp;
    if (m === 'cn') return sp.cn;
    return `${sp.jp} · ${sp.cn}`;
  }

  function pickSnippet(rec) {
    if (!rec) return '';
    const m = profile.settings.langMode;
    if (m === 'jp') return rec.snippetJp || rec.snippetCn || '';
    if (m === 'cn') return rec.snippetCn || rec.snippetJp || '';
    return rec.snippetCn || rec.snippetJp || '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // Preloading & GPU Image Crossfade Engine
  // =========================================================================
  function preloadImage(src) {
    if (!src || src === 'black' || src === 'white') return Promise.resolve();
    if (preloadCache.has(src)) return preloadCache.get(src);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (img.decode) img.decode().then(resolve).catch(resolve);
        else resolve();
      };
      img.onerror = resolve;
      img.src = '/asset/' + encodeAssetPath(src);
    });
    if (preloadCache.size > 40) {
      const first = preloadCache.keys().next().value;
      preloadCache.delete(first);
    }
    preloadCache.set(src, p);
    return p;
  }

  function preloadUpcoming(chap, fromIdx) {
    let imgs = 0;
    for (let i = fromIdx; i < Math.min(chap.events.length, fromIdx + 30) && imgs < 3; i++) {
      const ev = chap.events[i];
      if (ev.t === 'bg' && ev.src !== 'black' && ev.src !== 'white') {
        preloadImage(ev.src);
        imgs++;
      }
    }
  }

  async function applyBackground(src, dur = 600, token = runToken) {
    currentBgSrc = src;
    const effectiveDur = isSkipping ? Math.min(dur, 70) : dur;

    if (src === 'black' || src === 'white') {
      elBgVeil.style.background = src === 'white' ? '#f4f6f9' : '#000000';
      elBgVeil.style.transition = `opacity ${effectiveDur}ms cubic-bezier(0.25, 0.1, 0.25, 1)`;
      void elBgVeil.offsetWidth;
      elBgVeil.style.opacity = '1';
      if (effectiveDur > 0) await cancellableWait(effectiveDur, token);
      return;
    }

    await preloadImage(src);
    if (token !== runToken) return;

    const url = '/asset/' + encodeAssetPath(src);
    const nextLayer = activeBgLayer === 'a' ? elBgB : elBgA;
    const prevLayer = activeBgLayer === 'a' ? elBgA : elBgB;

    nextLayer.style.transition = 'none';
    nextLayer.style.opacity = '0';
    nextLayer.src = url;
    try { await nextLayer.decode(); } catch (_) {}
    if (token !== runToken) return;

    nextLayer.style.zIndex = '2';
    prevLayer.style.zIndex = '1';

    await new Promise(r => requestAnimationFrame(r));
    if (token !== runToken) return;

    const fadeMs = effectiveDur;
    nextLayer.style.transition = `opacity ${fadeMs}ms cubic-bezier(0.25, 0.1, 0.25, 1)`;
    elBgVeil.style.transition = `opacity ${fadeMs}ms cubic-bezier(0.25, 0.1, 0.25, 1)`;
    nextLayer.style.opacity = '1';
    elBgVeil.style.opacity = '0';

    if (fadeMs > 0) {
      await cancellableWait(fadeMs, token);
    }
    if (token !== runToken) return;

    // Snap new layer solid before clearing previous layer so fast-clicking mid-fade never flashes black
    nextLayer.style.transition = 'none';
    nextLayer.style.opacity = '1';
    elBgVeil.style.transition = 'none';
    elBgVeil.style.opacity = '0';
    prevLayer.style.transition = 'none';
    prevLayer.style.opacity = '0';
    activeBgLayer = activeBgLayer === 'a' ? 'b' : 'a';
  }

  function applyMonocro(color) {
    currentMonocro = color;
    elStageMedia.classList.toggle('sepia', !!color);
  }

  function cancellableWait(ms, token) {
    if (ms <= 0 || token !== runToken) return Promise.resolve();
    isBusyWait = true;
    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        isBusyWait = false;
        activeWaitResolve = null;
        clearTimeout(timer);
        resolve();
      };
      activeWaitResolve = done;
      const timer = setTimeout(done, ms);
    });
  }

  function interruptBusyWait() {
    if (activeWaitResolve) {
      const fn = activeWaitResolve;
      activeWaitResolve = null;
      fn();
      return true;
    }
    return false;
  }

  // =========================================================================
  // Settings & Theme Application
  // =========================================================================
  function applySettings() {
    const s = profile.settings;
    if (!availableLangModes.includes(s.langMode)) {
      s.langMode = availableLangModes[0] || 'bilingual';
    }

    document.body.classList.toggle('font-serif', s.fontFamily === 'serif');
    document.body.classList.toggle('font-sans', s.fontFamily === 'sans');
    document.body.classList.toggle('grain-on', !!s.grain);
    document.documentElement.style.setProperty('--reader-font-size', `${s.fontSize}px`);

    elTextStage.classList.remove('lang-bilingual', 'lang-cn', 'lang-jp');
    elTextStage.classList.add('lang-' + s.langMode);
    elTextBlocks.classList.toggle('order-cn-top', s.bilingualOrder === 'cn-top' && s.langMode === 'bilingual');

    elTextJp.classList.toggle('hidden', s.langMode === 'cn');
    elTextCn.classList.toggle('hidden', s.langMode === 'jp');

    elBtnLang.innerHTML = `<em>Lang</em> ${LANG_SHORT[s.langMode]}`;
    elPillLang.textContent = `语言 · ${LANG_LABELS[s.langMode]}`;
    elPillVoice.textContent = s.voiced ? '配音 · 有声版' : '配音 · 无声版';

    // Hide unavailable language buttons in Config when user's Steam 0.utf is single-language
    document.querySelectorAll('#set-lang-mode button').forEach(b => {
      b.classList.toggle('hidden', !availableLangModes.includes(b.dataset.val));
    });

    if (!s.voiced) audio.stopVoice();
    if (currentSayEvent) {
      elBtnReplay.style.opacity = currentSayEvent.voice && s.voiced ? '1' : '0.35';
    }
    audio.applyVolumes();
    updateSpeakerDisplay();
    syncSettingsModalUI();
    if (!inReader) refreshTitleScreen();
  }

  function updateSpeakerDisplay() {
    if (!currentSayEvent || !profile.settings.showSpeaker || currentSayEvent.centre) {
      elSpeakerTag.classList.add('hidden');
      return;
    }
    const label = formatSpeaker(currentSayEvent.speaker);
    if (label) {
      elSpeakerTag.textContent = label;
      elSpeakerTag.classList.remove('hidden');
    } else {
      elSpeakerTag.classList.add('hidden');
    }
  }

  function cycleLangMode() {
    if (availableLangModes.length <= 1) {
      showToast(`当前剧本仅包含：${LANG_LABELS[availableLangModes[0]]}`);
      return;
    }
    const idx = availableLangModes.indexOf(profile.settings.langMode);
    profile.settings.langMode = availableLangModes[(idx + 1) % availableLangModes.length];
    applySettings();
    persistProfile();
    if (!$('modal-backlog').classList.contains('hidden')) {
      renderBacklogList();
    }
    showToast(`显示模式：${LANG_LABELS[profile.settings.langMode]}`);
  }

  // =========================================================================
  // Text Reveal Engine (Yomitan-safe clean single textNode)
  // =========================================================================
  function cancelReveal() {
    if (revealRaf) {
      cancelAnimationFrame(revealRaf);
      revealRaf = null;
    }
    isRevealing = false;
  }

  function finishRevealImmediately() {
    cancelReveal();
    elTextJp.textContent = stripBeat(currentFullJp);
    elTextCn.textContent = stripBeat(currentFullCn);
    elPageCursor.classList.remove('hidden');
    scheduleAutoIfReady();
  }

  function renderSayEvent(ev) {
    cancelReveal();
    clearAutoTimer();

    currentSayEvent = ev;
    currentFullJp = ev.jp || '';
    currentFullCn = ev.cn || '';

    elTextStage.classList.toggle('is-centre', !!ev.centre);
    elPageCursor.classList.add('hidden');
    updateSpeakerDisplay();

    elBtnReplay.style.opacity = ev.voice && profile.settings.voiced ? '1' : '0.35';

    if (ev.voice) {
      audio.playVoice(ev.voice, () => {
        if (!isRevealing && autoPlay) scheduleAutoIfReady();
      });
    } else {
      audio.stopVoice();
    }

    const cleanJp = stripBeat(currentFullJp);
    const cleanCn = stripBeat(currentFullCn);

    if (profile.settings.revealMode === 'fade' || isSkipping) {
      elTextJp.textContent = cleanJp;
      elTextCn.textContent = cleanCn;
      if (!isSkipping) {
        elTextBlocks.classList.remove('page-fade-in');
        void elTextBlocks.offsetWidth;
        elTextBlocks.classList.add('page-fade-in');
      }
      elPageCursor.classList.remove('hidden');
      scheduleAutoIfReady();
      return;
    }

    isRevealing = true;
    elTextJp.textContent = '';
    elTextCn.textContent = '';

    const speedMs = Math.max(8, profile.settings.textSpeed);
    const useCnPrimary = profile.settings.langMode === 'cn' ||
      (profile.settings.langMode === 'bilingual' && profile.settings.bilingualOrder === 'cn-top');
    const primaryRaw = useCnPrimary ? currentFullCn : currentFullJp;
    const jpChars = Array.from(cleanJp);
    const cnChars = Array.from(cleanCn);

    const primaryClean = Array.from(stripBeat(primaryRaw));
    const beatPositions = new Set();
    let cleanPos = 0;
    for (const ch of Array.from(primaryRaw)) {
      if (ch === '\u2060') beatPositions.add(cleanPos);
      else cleanPos++;
    }

    const totalPrimary = Math.max(1, primaryClean.length);
    const times = new Array(totalPrimary);
    let acc = 0;
    for (let i = 0; i < totalPrimary; i++) {
      if (beatPositions.has(i)) acc += 260;
      const ch = primaryClean[i] || '';
      acc += speedMs;
      if (ch === '、' || ch === '，') acc += speedMs * 1.4;
      else if (ch === '。' || ch === '…') acc += speedMs * 2.0;
      times[i] = acc;
    }
    const totalDur = Math.max(80, acc);
    const startTime = performance.now();
    let lastJpCount = -1;
    let lastCnCount = -1;

    const tick = (now) => {
      if (!isRevealing) return;
      const elapsed = now - startTime;
      if (elapsed >= totalDur) {
        finishRevealImmediately();
        return;
      }

      let idx = 0;
      while (idx < totalPrimary && times[idx] <= elapsed) idx++;
      const ratio = idx / totalPrimary;

      const jpCount = useCnPrimary
        ? Math.min(jpChars.length, Math.round(ratio * jpChars.length))
        : Math.min(jpChars.length, Math.max(1, Math.round(ratio * jpChars.length)));
      const cnCount = useCnPrimary
        ? Math.min(cnChars.length, Math.max(1, idx))
        : Math.min(cnChars.length, Math.round(ratio * cnChars.length));

      if (jpCount !== lastJpCount) {
        elTextJp.textContent = jpChars.slice(0, jpCount).join('');
        lastJpCount = jpCount;
      }
      if (cnCount !== lastCnCount) {
        elTextCn.textContent = cnChars.slice(0, cnCount).join('');
        lastCnCount = cnCount;
      }
      revealRaf = requestAnimationFrame(tick);
    };
    revealRaf = requestAnimationFrame(tick);
  }

  // =========================================================================
  // Auto-Play & Skip Controller
  // =========================================================================
  function clearAutoTimer() {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function scheduleAutoIfReady() {
    clearAutoTimer();
    if (!autoPlay || !inReader || isRevealing || isModalOpen()) return;
    if (audio.voicePlaying && profile.settings.voiced) return;
    autoTimer = setTimeout(() => {
      if (autoPlay && inReader && !isRevealing && !isModalOpen()) {
        advance();
      }
    }, profile.settings.autoDelay);
  }

  function setAutoPlay(on, silent = false) {
    const wasOn = autoPlay;
    autoPlay = !!on;
    elBtnAuto.classList.toggle('active', autoPlay);
    if (autoPlay) {
      stopSkip();
      if (!silent) showToast('自动阅读 · 开启');
      scheduleAutoIfReady();
    } else {
      clearAutoTimer();
      if (wasOn && !silent) showToast('自动阅读 · 关闭');
    }
  }

  function cancelCtrlHold() {
    if (ctrlHoldTimer) {
      clearTimeout(ctrlHoldTimer);
      ctrlHoldTimer = null;
    }
  }

  function startSkip() {
    if (isSkipping || !inReader || isModalOpen()) return;
    isSkipping = true;
    elBtnSkip.classList.add('active');
    setAutoPlay(false, true);
    const pulse = () => {
      if (!isSkipping || !inReader || isModalOpen()) return;
      advance(true);
      skipTimer = setTimeout(pulse, 55);
    };
    pulse();
  }

  function stopSkip() {
    cancelCtrlHold();
    isSkipping = false;
    elBtnSkip.classList.remove('active');
    if (skipTimer) {
      clearTimeout(skipTimer);
      skipTimer = null;
    }
  }

  // =========================================================================
  // Video Playback (Side 2nd OP: nar01.mp4)
  // =========================================================================
  function playVideo(src, token) {
    return new Promise((resolve) => {
      audio.stopAll();
      elOpVideo.src = '/video/' + encodeURIComponent(src);
      elOpVideo.volume = audio.bgmVol;
      elVideoOverlay.classList.remove('hidden');

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        elOpVideo.pause();
        elOpVideo.removeAttribute('src');
        elOpVideo.load();
        elVideoOverlay.classList.add('hidden');
        elOpVideo.onended = null;
        elOpVideo.onerror = null;
        $('btn-skip-video').onclick = null;
        resolve();
      };

      elOpVideo.onended = finish;
      elOpVideo.onerror = finish;
      $('btn-skip-video').onclick = finish;
      elVideoOverlay._skipFn = finish;

      if (token !== runToken) { finish(); return; }
      elOpVideo.play().catch(finish);
    });
  }

  // =========================================================================
  // Core Story Execution Engine
  // =========================================================================
  function hideChapterIntertitle() {
    if (chapterToastTimer) {
      clearTimeout(chapterToastTimer);
      chapterToastTimer = null;
    }
    elChapterToast.classList.add('hidden');
  }

  function showChapterIntertitle(chap) {
    hideChapterIntertitle();
    const work = getWorkMeta(chap.work);
    $('chapter-toast-work').textContent = `${work ? work.titleEn : ''} · Chapter ${chap.num}`;
    $('chapter-toast-title').textContent = chap.cnTitle;
    $('chapter-toast-sub').textContent = chap.jpTitle;
    elChapterToast.classList.remove('hidden');
    elChapterToast.style.animation = 'none';
    void elChapterToast.offsetWidth;
    elChapterToast.style.animation = '';
    chapterToastTimer = setTimeout(hideChapterIntertitle, 2250);
  }

  function updateChapterHud() {
    if (!currentChapter) return;
    const work = getWorkMeta(currentChapter.work);
    elHudChapter.textContent = `${work ? work.titleCn : ''} · ${currentChapter.num} ${currentChapter.cnTitle}`;
    elHudCounter.textContent = `${Math.max(1, currentSayNum)} / ${currentChapter.sayCount}`;
    const pct = currentChapter.sayCount > 0 ? Math.min(100, (currentSayNum / currentChapter.sayCount) * 100) : 0;
    elProgressFill.style.width = `${pct}%`;
  }

  function updateAutoSave() {
    if (!currentChapter || currentSayIndex < 0 || !currentSayEvent) return;
    const work = getWorkMeta(currentChapter.work);
    profile.autoSave = {
      chapterId: currentChapter.id,
      eventIndex: currentSayIndex,
      sayNum: currentSayNum,
      workCn: work ? work.titleCn : '',
      chapterCn: `${currentChapter.num} ${currentChapter.cnTitle}`,
      snippetJp: stripBeat(currentSayEvent.jp).replace(/\n/g, ' ').slice(0, 48),
      snippetCn: stripBeat(currentSayEvent.cn).replace(/\n/g, ' ').slice(0, 48),
      ts: Date.now(),
    };
    persistProfile();
  }

  async function startChapter(chapterId, targetEventIndex = 0, opts = {}) {
    const chap = chapterById.get(chapterId);
    if (!chap) return;

    runToken++;
    const token = runToken;
    if (endWorkTimer) { clearTimeout(endWorkTimer); endWorkTimer = null; }
    hideChapterIntertitle();
    cancelReveal();
    clearAutoTimer();
    stopSkip();
    interruptBusyWait();
    audio.stopVoice();

    // Always restore dialogue visibility when entering a chapter
    uiHidden = false;
    elTextStage.classList.remove('ui-hidden');

    if (!opts.keepBgm) {
      audio.stopBgm();
      audio.stopAllSfx();
      currentBgmSrc = null;
    }

    currentChapter = chap;
    eventIndex = 0;
    currentSayIndex = -1;
    currentSayEvent = null;
    currentSayNum = 0;
    if (!opts.keepBacklog) backlog = [];

    enterReaderView();

    if (targetEventIndex === 0) {
      applyMonocro(null);
      elBgVeil.style.transition = 'none';
      elBgVeil.style.background = '#000000';
      elBgVeil.style.opacity = '1';
      elBgA.style.opacity = '0';
      elBgB.style.opacity = '0';
      elTextJp.textContent = '';
      elTextCn.textContent = '';
      elSpeakerTag.classList.add('hidden');
      elPageCursor.classList.add('hidden');
      currentBgSrc = 'black';

      if (opts.showIntertitle !== false) {
        showChapterIntertitle(chap);
        await cancellableWait(1400, token);
        hideChapterIntertitle();
        if (token !== runToken) return;
      }
      await runUntilNextSay(token);
      return;
    }

    // Reconstruct visual, audio, and recent Backlog state up to targetEventIndex (for Load / Backlog Jump)
    let bg = 'black';
    let mono = null;
    let bgm = null;
    let bgmLoop = true;
    const loops = new Map();
    let saysSoFar = 0;
    const rebuiltBacklog = [];

    for (let i = 0; i < targetEventIndex && i < chap.events.length; i++) {
      const ev = chap.events[i];
      if (ev.t === 'bg') bg = ev.src;
      else if (ev.t === 'monocro') mono = ev.color;
      else if (ev.t === 'bgm') { bgm = ev.src; bgmLoop = ev.loop !== false; }
      else if (ev.t === 'bgm_fade' || ev.t === 'bgm_stop') { bgm = null; }
      else if (ev.t === 'sfx' && ev.loop) loops.set(ev.ch, ev.src);
      else if (ev.t === 'sfx_stop') loops.delete(ev.ch);
      else if (ev.t === 'say') {
        saysSoFar++;
        rebuiltBacklog.push({
          chapterId: chap.id,
          eventIndex: i,
          jp: stripBeat(ev.jp),
          cn: stripBeat(ev.cn),
          voice: ev.voice,
          speaker: ev.speaker,
        });
        if (rebuiltBacklog.length > 80) rebuiltBacklog.shift();
      }
    }

    // Replace backlog cleanly with reconstructed history (no empty backlog on load, no duplicates on jump-back!)
    backlog = rebuiltBacklog;

    applyMonocro(mono);
    await applyBackground(bg, 350, token);
    if (token !== runToken) return;

    if (bgm) audio.playBgm(bgm, bgmLoop);
    else audio.stopBgm();
    currentBgmSrc = bgm;
    currentBgmLoop = bgmLoop;

    audio.stopAllSfx();
    for (const [ch, src] of loops.entries()) {
      audio.playSfx(ch, src, true);
    }

    eventIndex = targetEventIndex;
    currentSayNum = saysSoFar;
    await runUntilNextSay(token);
  }

  async function runUntilNextSay(token) {
    if (!currentChapter) return;
    preloadUpcoming(currentChapter, eventIndex);

    while (eventIndex < currentChapter.events.length) {
      if (token !== runToken) return;
      const idx = eventIndex;
      const ev = currentChapter.events[idx];
      eventIndex++;

      switch (ev.t) {
        case 'bg': {
          const isBlank = ev.src === 'black' || ev.src === 'white' ||
            ev.src === 'e/b.jpg' || ev.src === 'en/b.jpg' ||
            ev.src === 'e/w.jpg' || ev.src === 'en/w.jpg';
          if (isBlank) {
            elTextJp.textContent = '';
            elTextCn.textContent = '';
            elSpeakerTag.classList.add('hidden');
            elPageCursor.classList.add('hidden');
          }
          await applyBackground(ev.src, ev.dur, token);
          break;
        }
        case 'monocro':
          applyMonocro(ev.color);
          break;
        case 'bgm':
          currentBgmSrc = ev.src;
          currentBgmLoop = ev.loop !== false;
          audio.playBgm(ev.src, currentBgmLoop);
          break;
        case 'bgm_fade':
          currentBgmSrc = null;
          audio.fadeOutBgm(ev.dur || 2000);
          break;
        case 'bgm_stop':
          currentBgmSrc = null;
          audio.stopBgm();
          break;
        case 'sfx':
          if (!isSkipping || ev.loop) {
            audio.playSfx(ev.ch, ev.src, !!ev.loop);
          }
          break;
        case 'sfx_stop':
          audio.stopSfx(ev.ch, isSkipping ? 0 : 350);
          break;
        case 'voice':
          break;
        case 'voice_stop':
          audio.stopVoice();
          break;
        case 'wait':
          if (!isSkipping) {
            await cancellableWait(Math.min(ev.dur, 3500), token);
          }
          break;
        case 'video':
          if (!isSkipping) {
            await playVideo(ev.src, token);
          }
          break;
        case 'window':
        case 'speed':
          break;
        case 'say':
          currentSayIndex = idx;
          currentSayNum++;
          updateChapterHud();
          renderSayEvent(ev);

          backlog.push({
            chapterId: currentChapter.id,
            eventIndex: idx,
            jp: stripBeat(ev.jp),
            cn: stripBeat(ev.cn),
            voice: ev.voice,
            speaker: ev.speaker,
          });
          if (backlog.length > 250) backlog.shift();

          updateAutoSave();
          preloadUpcoming(currentChapter, eventIndex);
          return;
      }
    }

    if (token !== runToken) return;
    handleChapterComplete();
  }

  function handleChapterComplete() {
    setAutoPlay(false, true);
    stopSkip();

    if (!profile.completedChapters.includes(currentChapter.id)) {
      profile.completedChapters.push(currentChapter.id);
      persistProfile(true);
    }

    const curIdx = story.chapters.findIndex(c => c.id === currentChapter.id);
    const nextChap = story.chapters[curIdx + 1];

    if (nextChap && nextChap.work === currentChapter.work) {
      startChapter(nextChap.id, 0, { keepBgm: false, keepBacklog: true, showIntertitle: true });
      return;
    }

    audio.fadeOutBgm(2500);
    audio.stopAllSfx();
    const work = getWorkMeta(currentChapter.work);
    showToast(`${work ? work.titleCn : ''} · 阅读完结`, 3500);
    if (endWorkTimer) clearTimeout(endWorkTimer);
    endWorkTimer = setTimeout(() => {
      endWorkTimer = null;
      returnToTitle();
    }, 1800);
  }

  function advance(fromSkip = false) {
    if (!inReader || !currentChapter) return;
    if (isModalOpen()) return;
    if (!elVideoOverlay.classList.contains('hidden')) return;

    if (isRevealing) {
      finishRevealImmediately();
      return;
    }
    if (isBusyWait) {
      interruptBusyWait();
      return;
    }

    if (!fromSkip) clearAutoTimer();
    runUntilNextSay(runToken);
  }

  // =========================================================================
  // Screen Navigation & HUD Auto-Hide
  // =========================================================================
  function enterReaderView() {
    inReader = true;
    elTitleScreen.classList.remove('active');
    elReaderScreen.classList.add('active');
    wakeHud();
  }

  function returnToTitle() {
    runToken++;
    inReader = false;
    if (endWorkTimer) { clearTimeout(endWorkTimer); endWorkTimer = null; }
    hideChapterIntertitle();
    uiHidden = false;
    elTextStage.classList.remove('ui-hidden');
    cancelReveal();
    clearAutoTimer();
    stopSkip();
    interruptBusyWait();
    audio.stopAll();
    closeAllModals();

    elReaderScreen.classList.remove('active');
    elTitleScreen.classList.add('active');
    refreshTitleScreen();
  }

  function wakeHud() {
    if (!inReader) return;
    elStageZone.classList.remove('hud-idle');
    if (hudIdleTimer) clearTimeout(hudIdleTimer);
    hudIdleTimer = setTimeout(() => {
      if (inReader && !isModalOpen()) {
        elStageZone.classList.add('hud-idle');
      }
    }, 2400);
  }

  function refreshTitleScreen() {
    if (profile.autoSave && chapterById.has(profile.autoSave.chapterId)) {
      const a = profile.autoSave;
      elBtnContinue.classList.remove('hidden');
      const snippet = pickSnippet(a);
      elContinueMeta.textContent = `${a.workCn} · ${a.chapterCn} — 「${snippet}」`;
    } else {
      elBtnContinue.classList.add('hidden');
    }
    elPillBgm.textContent = audio.titleBgmPlaying ? '标题音乐 · 开' : '标题音乐 · 关';
  }

  // =========================================================================
  // Full-Screen System Overlays: Backlog, Chapters, Save/Load, Config
  // =========================================================================
  function isModalOpen() {
    return Boolean(document.querySelector('.vn-screen-modal:not(.hidden)'));
  }

  function closeAllModals() {
    document.querySelectorAll('.vn-screen-modal').forEach(m => m.classList.add('hidden'));
  }

  function openModal(id) {
    closeAllModals();
    setAutoPlay(false, true);
    stopSkip();
    $(id).classList.remove('hidden');
    elStageZone.classList.remove('hud-idle');
  }

  function renderBacklogList() {
    const list = $('backlog-list');
    list.innerHTML = '';

    if (backlog.length === 0) {
      list.innerHTML = '<div class="backlog-empty">当前尚无阅读记录</div>';
      return;
    }

    const mode = profile.settings.langMode;
    const cnTop = mode === 'bilingual' && profile.settings.bilingualOrder === 'cn-top';

    const frag = document.createDocumentFragment();
    for (const item of backlog) {
      const row = document.createElement('div');
      row.className = 'backlog-entry';

      const sp = document.createElement('div');
      sp.className = 'backlog-speaker';
      sp.textContent = formatSpeaker(item.speaker) || '—';

      const texts = document.createElement('div');
      texts.className = `backlog-texts lang-${mode}${cnTop ? ' order-cn-top' : ''}`;

      if (mode !== 'cn' && item.jp) {
        const jp = document.createElement('div');
        jp.className = 'backlog-jp';
        jp.lang = 'ja';
        jp.textContent = item.jp;
        texts.appendChild(jp);
      }

      if (mode !== 'jp' && item.cn) {
        const cn = document.createElement('div');
        cn.className = 'backlog-cn';
        cn.lang = 'zh-CN';
        cn.textContent = item.cn;
        texts.appendChild(cn);
      }

      const acts = document.createElement('div');
      acts.className = 'backlog-actions';

      if (item.voice) {
        const btnV = document.createElement('button');
        btnV.className = 'vn-mini-btn';
        btnV.textContent = '♪ 重播';
        btnV.onclick = () => audio.playVoice(item.voice);
        acts.appendChild(btnV);
      }

      const btnJump = document.createElement('button');
      btnJump.className = 'vn-mini-btn';
      btnJump.textContent = '↺ 回溯';
      btnJump.onclick = () => {
        closeAllModals();
        startChapter(item.chapterId, item.eventIndex, { showIntertitle: false });
      };
      acts.appendChild(btnJump);

      row.appendChild(sp);
      row.appendChild(texts);
      row.appendChild(acts);
      frag.appendChild(row);
    }
    list.appendChild(frag);
    requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  }

  function openBacklog() {
    openModal('modal-backlog');
    renderBacklogList();
  }

  function renderChaptersGrid(workId) {
    activeChapterTab = workId;
    document.querySelectorAll('#chapter-tabs .chap-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.workTab === workId);
    });

    const grid = $('chapter-grid');
    grid.innerHTML = '';
    const chaps = story.chapters.filter(c => c.work === workId);

    for (const c of chaps) {
      const btn = document.createElement('button');
      btn.className = 'chapter-card';
      if (currentChapter && currentChapter.id === c.id) btn.classList.add('current');

      const done = profile.completedChapters.includes(c.id);
      btn.innerHTML = `
        <span class="chap-num">${c.num}</span>
        <span class="chap-titles">
          <span class="chap-cn">${escapeHtml(c.cnTitle)}</span>
          <span class="chap-jp" lang="ja">${escapeHtml(c.jpTitle)}</span>
        </span>
        <span class="chap-mark">${done ? '✦' : ''}</span>
      `;
      btn.onclick = () => {
        closeAllModals();
        startChapter(c.id, 0, { showIntertitle: true });
      };
      grid.appendChild(btn);
    }
  }

  function openChapters() {
    openModal('modal-chapters');
    renderChaptersGrid(currentChapter ? currentChapter.work : activeChapterTab);
  }

  let savesModalMode = 'save';
  let pendingOverwriteKey = null;
  let pendingOverwriteTimer = null;

  function clearPendingOverwrite() {
    pendingOverwriteKey = null;
    if (pendingOverwriteTimer) {
      clearTimeout(pendingOverwriteTimer);
      pendingOverwriteTimer = null;
    }
  }

  function saveCurrentToSlot(key, numLabel) {
    if (!inReader || !currentChapter) return false;
    const work = getWorkMeta(currentChapter.work);
    const hasSay = currentSayIndex >= 0 && currentSayEvent;
    profile.slots[key] = {
      chapterId: currentChapter.id,
      eventIndex: hasSay ? currentSayIndex : 0,
      sayNum: hasSay ? currentSayNum : 0,
      workCn: work ? work.titleCn : '',
      chapterCn: `${work ? work.titleCn : ''} · ${currentChapter.num} ${currentChapter.cnTitle}`,
      snippetJp: hasSay ? stripBeat(currentSayEvent.jp).replace(/\n/g, ' ').slice(0, 64) : currentChapter.jpTitle,
      snippetCn: hasSay ? stripBeat(currentSayEvent.cn).replace(/\n/g, ' ').slice(0, 64) : `${currentChapter.cnTitle}（章节开头）`,
      ts: Date.now(),
    };
    clearPendingOverwrite();
    persistProfile(true, true);
    renderSavesModal();
    showToast(`已保存到槽位 ${numLabel}`);
    return true;
  }

  function renderSavesModal() {
    const canSave = Boolean(inReader && currentChapter);
    if (!canSave) savesModalMode = 'load';

    const modeTabs = $('saves-mode-tabs');
    const noteEl = $('saves-header-note');
    if (modeTabs) {
      modeTabs.classList.toggle('hidden', !canSave);
      modeTabs.querySelectorAll('.saves-mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.saveMode === savesModalMode);
      });
    }
    if (noteEl) {
      if (!canSave) noteEl.textContent = '点击已有存档读取进度 · 进入剧情后可保存';
      else if (savesModalMode === 'save') noteEl.textContent = '点击任意空槽位直接保存 · 点击已有存档覆盖';
      else noteEl.textContent = '点击任意已有存档立即读取进度';
    }

    const list = $('saves-list');
    list.innerHTML = '';

    // Auto-save banner bar
    const autoCard = document.createElement('div');
    autoCard.className = 'save-card is-auto';
    if (profile.autoSave) {
      const a = profile.autoSave;
      autoCard.classList.add('is-clickable');
      autoCard.innerHTML = `
        <div class="save-head">
          <div><span class="save-num">AUTO</span><span class="save-chap">${escapeHtml(a.workCn)} · ${escapeHtml(a.chapterCn)}</span></div>
          <span class="save-time">${formatTimestamp(a.ts)}</span>
        </div>
        <div class="save-snippet">${escapeHtml(pickSnippet(a))}</div>
        <div class="save-actions">
          <button class="vn-mini-btn" data-load-auto="1">读取自动存档</button>
        </div>
      `;
      const loadAuto = () => {
        closeAllModals();
        startChapter(a.chapterId, a.eventIndex, { showIntertitle: false });
      };
      autoCard.onclick = loadAuto;
      autoCard.querySelector('[data-load-auto]').onclick = (e) => {
        e.stopPropagation();
        loadAuto();
      };
    } else {
      autoCard.innerHTML = `
        <div class="save-head">
          <div><span class="save-num">AUTO</span><span class="save-chap">自动存档</span></div>
          <span class="save-time">—</span>
        </div>
        <div class="save-snippet">开始阅读后将自动记录进度</div>
      `;
    }
    list.appendChild(autoCard);

    // 12 manual slots in classic 2-column Narcissu bar grid
    for (let slot = 1; slot <= 12; slot++) {
      const key = String(slot);
      const numLabel = String(slot).padStart(2, '0');
      const data = profile.slots[key];
      const isConfirming = pendingOverwriteKey === key;
      const card = document.createElement('div');
      card.className = 'save-card';
      if (isConfirming) card.classList.add('is-confirm-overwrite');

      if (data) {
        card.innerHTML = `
          <div class="save-head">
            <div><span class="save-num">${numLabel}</span><span class="save-chap">${escapeHtml(data.chapterCn)}</span></div>
            <span class="save-time">${formatTimestamp(data.ts)}</span>
          </div>
          <div class="save-snippet">${escapeHtml(pickSnippet(data))}</div>
          <div class="save-actions"></div>
        `;
      } else {
        const emptyHint = (canSave && savesModalMode === 'save') ? '点击此槽位保存当前进度' : '空存档槽';
        card.innerHTML = `
          <div class="save-head">
            <div><span class="save-num">${numLabel}</span><span class="save-chap" style="opacity:0.45">NO DATA</span></div>
            <span class="save-time">—</span>
          </div>
          <div class="save-snippet" style="opacity:${canSave && savesModalMode === 'save' ? '0.62' : '0.35'}">${emptyHint}</div>
          <div class="save-actions"></div>
        `;
      }

      // Full-card click behavior (matches standard Galgame muscle memory!)
      if (canSave && savesModalMode === 'save') {
        card.classList.add('is-clickable');
        card.onclick = () => {
          if (!data || pendingOverwriteKey === key) {
            saveCurrentToSlot(key, numLabel);
          } else {
            clearPendingOverwrite();
            pendingOverwriteKey = key;
            pendingOverwriteTimer = setTimeout(() => {
              pendingOverwriteKey = null;
              pendingOverwriteTimer = null;
              if (!$('modal-saves').classList.contains('hidden')) renderSavesModal();
            }, 3500);
            renderSavesModal();
          }
        };
      } else if (data) {
        card.classList.add('is-clickable');
        card.onclick = () => {
          closeAllModals();
          startChapter(data.chapterId, data.eventIndex, { showIntertitle: false });
        };
      }

      const acts = card.querySelector('.save-actions');
      if (isConfirming) {
        const hint = document.createElement('span');
        hint.className = 'save-confirm-hint';
        hint.textContent = '再次点击确认覆盖';
        acts.appendChild(hint);
      }

      if (canSave) {
        const btnSave = document.createElement('button');
        btnSave.className = 'vn-mini-btn';
        btnSave.textContent = data ? '覆盖保存' : '保存';
        btnSave.onclick = (e) => {
          e.stopPropagation();
          saveCurrentToSlot(key, numLabel);
        };
        acts.appendChild(btnSave);
      }

      if (data) {
        const btnLoad = document.createElement('button');
        btnLoad.className = 'vn-mini-btn';
        btnLoad.textContent = '读取';
        btnLoad.onclick = (e) => {
          e.stopPropagation();
          closeAllModals();
          startChapter(data.chapterId, data.eventIndex, { showIntertitle: false });
        };
        acts.appendChild(btnLoad);

        const btnDel = document.createElement('button');
        btnDel.className = 'vn-mini-btn';
        btnDel.textContent = '删除';
        btnDel.onclick = (e) => {
          e.stopPropagation();
          clearPendingOverwrite();
          delete profile.slots[key];
          persistProfile(true, true);
          renderSavesModal();
          showToast(`已删除槽位 ${numLabel}`);
        };
        acts.appendChild(btnDel);
      }

      list.appendChild(card);
    }
  }

  function openSaves(initialMode = null) {
    clearPendingOverwrite();
    savesModalMode = initialMode || (inReader && currentChapter ? 'save' : 'load');
    openModal('modal-saves');
    renderSavesModal();
  }

  function syncSettingsModalUI() {
    const s = profile.settings;
    const setChoice = (id, val) => {
      document.querySelectorAll(`#${id} button`).forEach(b => {
        b.classList.toggle('active', b.dataset.val === String(val));
      });
    };
    setChoice('set-lang-mode', s.langMode);
    setChoice('set-bilingual-order', s.bilingualOrder);
    setChoice('set-reveal-mode', s.revealMode);
    setChoice('set-font-family', s.fontFamily);
    setChoice('set-voiced', String(s.voiced));

    $('set-font-size').value = s.fontSize;
    $('val-font-size').textContent = `${s.fontSize}px`;

    $('set-text-speed').value = 70 - s.textSpeed;
    $('val-text-speed').textContent = `${s.textSpeed} ms/字`;

    $('set-auto-delay').value = s.autoDelay;
    $('val-auto-delay').textContent = `${(s.autoDelay / 1000).toFixed(1)} 秒`;

    $('set-bgm-vol').value = s.bgmVolume;
    $('val-bgm-vol').textContent = `${s.bgmVolume}%`;

    $('set-voice-vol').value = s.voiceVolume;
    $('val-voice-vol').textContent = `${s.voiceVolume}%`;

    $('set-sfx-vol').value = s.sfxVolume;
    $('val-sfx-vol').textContent = `${s.sfxVolume}%`;

    $('set-grain').checked = !!s.grain;
    $('set-speaker').checked = !!s.showSpeaker;
  }

  // =========================================================================
  // Event Listeners & Keyboard Controls
  // =========================================================================
  function bindEvents() {
    document.querySelectorAll('[data-start-work]').forEach(btn => {
      btn.onclick = () => {
        const workId = btn.dataset.startWork;
        const firstChap = story.chapters.find(c => c.work === workId);
        if (firstChap) startChapter(firstChap.id, 0, { showIntertitle: true });
      };
    });

    elBtnContinue.onclick = () => {
      if (profile.autoSave) {
        startChapter(profile.autoSave.chapterId, profile.autoSave.eventIndex, { showIntertitle: false });
      }
    };

    $('btn-title-chapters').onclick = openChapters;
    $('btn-title-load').onclick = () => openSaves('load');
    $('btn-title-settings').onclick = () => openModal('modal-settings');
    $('btn-title-exit').onclick = async () => {
      audio.stopAll();
      try { await fetch('/api/shutdown', { method: 'POST' }); } catch (_) {}
      window.close();
      document.body.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#fff;color:#4a5769;font-family:serif;letter-spacing:0.12em">已安全退出，现在可以关闭此窗口。</div>';
    };

    elPillLang.onclick = cycleLangMode;
    elPillVoice.onclick = () => {
      profile.settings.voiced = !profile.settings.voiced;
      applySettings();
      persistProfile();
    };
    elPillBgm.onclick = () => {
      if (audio.titleBgmPlaying) {
        audio.fadeOutBgm(800);
        audio.titleBgmPlaying = false;
      } else {
        audio.playBgm('bgm/l02.mp3', true);
        audio.titleBgmPlaying = true;
      }
      refreshTitleScreen();
    };

    // Track pointer down to distinguish text drag-selection & HUD clicks from genuine stage advance clicks
    let downX = 0, downY = 0, downOnHud = false;
    elStageZone.addEventListener('mousedown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
      downOnHud = Boolean(e.target.closest('.hud-bar, button'));
    });

    elStageZone.addEventListener('click', (e) => {
      if (downOnHud || e.target.closest('.hud-bar, button, a, input')) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      if (isSkipping) {
        stopSkip();
        return;
      }
      if (uiHidden) {
        uiHidden = false;
        elTextStage.classList.remove('ui-hidden');
        wakeHud();
        return;
      }
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;
      advance();
    });

    // Prevent clicks on the bottom HUD bar (even tiny gaps between buttons) from bubbling to stage advance,
    // and blur buttons after click so Space/Enter never re-triggers a focused toolbar button!
    const elHudBottom = $('hud-bottom');
    elHudBottom.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button');
      if (btn) btn.blur();
    });
    elHudBottom.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });

    elStageZone.addEventListener('contextmenu', (e) => {
      if (!inReader || isModalOpen()) return;
      e.preventDefault();
      uiHidden = !uiHidden;
      elTextStage.classList.toggle('ui-hidden', uiHidden);
    });

    elStageZone.addEventListener('mousemove', wakeHud);

    let wheelCooldown = 0;
    window.addEventListener('wheel', (e) => {
      if (!inReader || isModalOpen()) return;
      const now = performance.now();
      if (now - wheelCooldown < 130) return;
      wheelCooldown = now;
      if (e.deltaY > 12) advance();
      else if (e.deltaY < -12) openBacklog();
    }, { passive: true });

    // Reader quick-menu buttons
    $('btn-backlog').onclick = openBacklog;
    $('btn-replay').onclick = () => {
      if (currentSayEvent && currentSayEvent.voice) {
        if (!profile.settings.voiced) showToast('当前为无声版，请在设置中开启配音');
        else audio.playVoice(currentSayEvent.voice);
      }
    };
    $('btn-auto').onclick = () => setAutoPlay(!autoPlay);
    elBtnSkip.onclick = () => {
      if (isSkipping) stopSkip();
      else startSkip();
    };
    $('btn-lang').onclick = cycleLangMode;
    $('btn-saveload').onclick = () => openSaves('save');
    $('btn-chapters').onclick = openChapters;
    $('btn-settings').onclick = () => openModal('modal-settings');
    $('btn-home').onclick = returnToTitle;

    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.onclick = () => $(btn.dataset.closeModal).classList.add('hidden');
    });

    document.querySelectorAll('#chapter-tabs .chap-tab').forEach(btn => {
      btn.onclick = () => renderChaptersGrid(btn.dataset.workTab);
    });

    document.querySelectorAll('#saves-mode-tabs .saves-mode-btn').forEach(btn => {
      btn.onclick = () => {
        clearPendingOverwrite();
        savesModalMode = btn.dataset.saveMode;
        renderSavesModal();
      };
    });

    // Settings bindings
    const bindChoice = (id, key, parseFn = v => v) => {
      document.querySelectorAll(`#${id} button`).forEach(b => {
        b.onclick = () => {
          profile.settings[key] = parseFn(b.dataset.val);
          applySettings();
          persistProfile();
        };
      });
    };
    bindChoice('set-lang-mode', 'langMode');
    bindChoice('set-bilingual-order', 'bilingualOrder');
    bindChoice('set-reveal-mode', 'revealMode');
    bindChoice('set-font-family', 'fontFamily');
    bindChoice('set-voiced', 'voiced', v => v === 'true');

    $('set-font-size').oninput = (e) => {
      profile.settings.fontSize = parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-text-speed').oninput = (e) => {
      profile.settings.textSpeed = 70 - parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-auto-delay').oninput = (e) => {
      profile.settings.autoDelay = parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-bgm-vol').oninput = (e) => {
      profile.settings.bgmVolume = parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-voice-vol').oninput = (e) => {
      profile.settings.voiceVolume = parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-sfx-vol').oninput = (e) => {
      profile.settings.sfxVolume = parseInt(e.target.value, 10);
      applySettings();
      persistProfile();
    };
    $('set-grain').onchange = (e) => {
      profile.settings.grain = e.target.checked;
      applySettings();
      persistProfile();
    };
    $('set-speaker').onchange = (e) => {
      profile.settings.showSpeaker = e.target.checked;
      applySettings();
      persistProfile();
    };

    // Right-click inside any modal closes it (classic Galgame cancel/back muscle memory),
    // unless the user has text selected (so copy context menu still works!)
    document.querySelectorAll('.vn-screen-modal').forEach(modal => {
      modal.addEventListener('contextmenu', (e) => {
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length > 0) return;
        e.preventDefault();
        closeAllModals();
      });
    });

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      // Only engage Ctrl fast-forward after a 260ms clean hold (so Ctrl+C copy never skips pages!)
      if (e.key === 'Control' && inReader && !isModalOpen()) {
        if (!e.repeat && !isSkipping && !ctrlHoldTimer) {
          ctrlHoldTimer = setTimeout(() => {
            ctrlHoldTimer = null;
            startSkip();
          }, 260);
        }
        return;
      }
      // Pressing any other key while holding Ctrl (e.g. Ctrl+C, Ctrl+R) cancels skip hold
      if (e.ctrlKey && e.key !== 'Control') {
        cancelCtrlHold();
        return;
      }

      if (e.key === 'Escape') {
        if (!elVideoOverlay.classList.contains('hidden') && elVideoOverlay._skipFn) {
          elVideoOverlay._skipFn();
          return;
        }
        if (isModalOpen()) {
          closeAllModals();
          return;
        }
        if (uiHidden) {
          uiHidden = false;
          elTextStage.classList.remove('ui-hidden');
          return;
        }
        if (inReader) openModal('modal-settings');
        return;
      }

      if (!inReader) return;
      // Support toggle-close keys (B closes Backlog, S closes Saves) & live L toggle inside Backlog
      if (isModalOpen()) {
        const k = e.key.toLowerCase();
        if (!$('modal-backlog').classList.contains('hidden')) {
          if (k === 'l') cycleLangMode();
          else if (k === 'b') closeAllModals();
        } else if (!$('modal-saves').classList.contains('hidden') && k === 's') {
          e.preventDefault();
          closeAllModals();
        }
        return;
      }
      if (e.repeat && (e.code === 'Space' || e.key === 'Enter')) return;

      if (e.code === 'Space' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (isSkipping) { stopSkip(); return; }
        if (uiHidden) {
          uiHidden = false;
          elTextStage.classList.remove('ui-hidden');
        } else {
          advance();
        }
      } else if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'b') {
        e.preventDefault();
        openBacklog();
      } else if (e.key.toLowerCase() === 'l') {
        cycleLangMode();
      } else if (e.key.toLowerCase() === 'a') {
        setAutoPlay(!autoPlay);
      } else if (e.key.toLowerCase() === 'r') {
        if (currentSayEvent && currentSayEvent.voice && profile.settings.voiced) {
          audio.playVoice(currentSayEvent.voice);
        }
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        openSaves();
      } else if (e.key.toLowerCase() === 'h') {
        uiHidden = !uiHidden;
        elTextStage.classList.toggle('ui-hidden', uiHidden);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Control') {
        stopSkip();
      }
    });

    window.addEventListener('blur', () => {
      stopSkip();
    });
  }

  // =========================================================================
  // Bootstrap & First-Run Setup Flow
  // =========================================================================
  function bindSetupEvents() {
    const input = $('setup-dir-input');
    const errEl = $('setup-error');
    const btnBrowse = $('btn-setup-browse');
    const btnConfirm = $('btn-setup-confirm');

    btnBrowse.onclick = async () => {
      btnBrowse.disabled = true;
      btnBrowse.textContent = '等待选择…';
      try {
        const res = await fetch('/api/browse-folder', { method: 'POST' });
        const data = await res.json();
        if (data.folder) {
          input.value = data.folder;
          errEl.classList.add('hidden');
        }
      } catch (_) {}
      btnBrowse.disabled = false;
      btnBrowse.textContent = '浏览文件夹…';
    };

    btnConfirm.onclick = async () => {
      const dir = input.value.trim();
      if (!dir) {
        errEl.textContent = '请先选择或输入 Steam 的 narcissu2 游戏目录路径。';
        errEl.classList.remove('hidden');
        return;
      }
      btnConfirm.disabled = true;
      btnConfirm.textContent = '正在解析剧本…';
      errEl.classList.add('hidden');
      try {
        const res = await fetch('/api/set-game-dir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gameDir: dir }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          errEl.textContent = data.error || '无法识别该游戏目录。';
          errEl.classList.remove('hidden');
          btnConfirm.disabled = false;
          btnConfirm.textContent = '载入并启动游戏';
          return;
        }
        elSetupScreen.classList.remove('active');
        elTitleScreen.classList.add('active');
        await loadStoryAndStart();
      } catch (e) {
        errEl.textContent = '连接本地服务失败：' + e.message;
        errEl.classList.remove('hidden');
        btnConfirm.disabled = false;
        btnConfirm.textContent = '载入并启动游戏';
      }
    };
  }

  let eventsBound = false;

  async function loadStoryAndStart() {
    elTitleCharImg.src = '/asset/english/sys/title_off2_2.png';

    const [storyRes, profRes] = await Promise.all([
      fetch('/api/story'),
      fetch('/api/profile'),
    ]);
    story = await storyRes.json();
    chapterById.clear();
    for (const ch of story.chapters) chapterById.set(ch.id, ch);

    if (Array.isArray(story.modesAvailable) && story.modesAvailable.length > 0) {
      availableLangModes = story.modesAvailable.filter(m => LANG_MODES.includes(m));
    }

    const serverProf = await profRes.json();
    let localProf = null;
    try {
      localProf = JSON.parse(localStorage.getItem('narcissu_modern_profile') || 'null');
    } catch (_) {}

    const merged = serverProf && (serverProf.settings || serverProf.autoSave) ? serverProf : (localProf || {});
    const settings = { ...DEFAULT_SETTINGS, ...(merged.settings || {}) };
    if (!availableLangModes.includes(settings.langMode)) {
      settings.langMode = availableLangModes[0] || 'bilingual';
    }

    profile = {
      settings,
      autoSave: merged.autoSave || null,
      slots: merged.slots || {},
      completedChapters: Array.isArray(merged.completedChapters) ? merged.completedChapters : [],
    };

    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    applySettings();
    refreshTitleScreen();
  }

  async function init() {
    try {
      const statusRes = await fetch('/api/status');
      const status = await statusRes.json();
      if (!status.ready) {
        elTitleScreen.classList.remove('active');
        elSetupScreen.classList.add('active');
        bindSetupEvents();
        return;
      }
      await loadStoryAndStart();
    } catch (err) {
      console.error('Init failed:', err);
      document.body.innerHTML = `<div style="padding:40px;color:#eee;font-family:sans-serif">加载失败：${err.message}</div>`;
    }
  }

  init();
})();
