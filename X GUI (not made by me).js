(function() {
    'use strict';

    // ==================== CONFIG ====================
    const STORAGE_KEY = 'blooket_solver_v2';
    const MIN_DELAY = 400, MAX_DELAY = 900;
    const FEEDBACK_TIMEOUT = 3000;
    const CHEST_COOLDOWN = 2500;
    const NEXT_COOLDOWN = 1200;

    // ==================== STORAGE ====================
    let store = {};
    try { store = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch(e) {}
    function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); }

    // ==================== VISIBILITY ====================
    function isVisible(el) {
        if (!el || !el.isConnected) return false;
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden') return false;
        if (parseFloat(s.opacity) < 0.9) return false;      // fade animations
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        return true;
    }

    // ==================== DOM READERS ====================
    function readQuestion() {
        const textEl = document.querySelector('[class*="_questionText_"]');
        if (!textEl || !isVisible(textEl)) return null;
        const imgEl = document.querySelector('[class*="_questionImage_"]');
        const btns = Array.from(document.querySelectorAll('[class*="_answerButton_"]'))
            .filter(isVisible);
        if (!btns.length) return null;
        return {
            text: textEl.innerText.trim(),
            imageUrl: (imgEl && isVisible(imgEl)) ? imgEl.src : '',
            answers: btns.map(btn => {
                const t = btn.querySelector('[class*="_answerText_"]');
                return { text: (t ? t.innerText : btn.innerText).trim(), element: btn };
            })
        };
    }

    function getVisibleChests() {
        return Array.from(document.querySelectorAll(
            '[class*="_choice1_"], [class*="_choice2_"], [class*="_choice3_"]'
        )).filter(isVisible);
    }

    function getNextState() {
        // State A: reward screen with "Click Anywhere to Go Next"
        const claimBtn = document.querySelector('[class*="_claimButton_"]');
        const header2 = document.querySelector('[class*="_header2_"]');
        const rewardVisible = document.querySelector(
            '[class*="_choiceContainer1_"], [class*="_choiceContainer2_"], [class*="_choiceContainer3_"]'
        );

        const clickAnywhereHeader = Array.from(document.querySelectorAll('[class*="_headerInside_"]'))
            .find(h => /click anywhere/i.test(h.innerText) && isVisible(h));

        if (clickAnywhereHeader || (rewardVisible && isVisible(rewardVisible))) {
            return { type: 'next', claimBtn, header2 };
        }
        return null;
    }

    // ==================== FEEDBACK / LEARNING ====================
    function makeKey(t, u) {
        let hash = '';
        if (u) { const m = u.match(/\/([a-z0-9]+)\.(?:png|jpg|jpeg|webp)/i); if (m) hash = m[1]; }
        return (t + '|' + hash).toLowerCase().trim();
    }

    function checkFeedback(btn) {
        const cls = (btn.className || '').toLowerCase();
        if (cls.includes('correct')) return 'correct';
        if (cls.includes('wrong') || cls.includes('incorrect')) return 'wrong';
        const front = btn.querySelector('[class*="_answerFront_"]');
        const bg = (front ? front.style.backgroundColor : '') || btn.style.backgroundColor || '';
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (m) {
            const r = +m[1], g = +m[2], b = +m[3];
            if (g > 140 && r < 120 && b < 120) return 'correct';
            if (r > 140 && g < 120 && b < 120) return 'wrong';
        }
        // Question disappeared + chests or reward appeared → correct
        const q = document.querySelector('[class*="_questionText_"]');
        if (!q || !isVisible(q)) {
            if (getVisibleChests().length > 0 || getNextState()) return 'correct';
            return 'unknown';
        }
        return null;
    }

    function monitor(btn, key, ansText, isAuto) {
        const start = Date.now();
        let settled = false;
        const iv = setInterval(() => {
            if (settled) return;
            const r = checkFeedback(btn);
            if (r === 'correct') {
                settled = true; clearInterval(iv);
                if (store[key] !== ansText) {
                    store[key] = ansText; persist(); updateUI();
                    console.log(`%c[SOLVER] ✅ SAVED "${ansText}"`, 'color:lime;font-weight:bold;');
                }
            } else if (r === 'wrong') {
                settled = true; clearInterval(iv);
                console.log(`%c[SOLVER] ❌ WRONG${isAuto ? ' (deleting)' : ''}`, 'color:#f85149;');
                if (isAuto && store[key]) { delete store[key]; persist(); updateUI(); }
            } else if (r === 'unknown' && Date.now() - start > 1500) {
                settled = true; clearInterval(iv);
            } else if (Date.now() - start > FEEDBACK_TIMEOUT) {
                settled = true; clearInterval(iv);
            }
        }, 150);
    }

    // ==================== MANUAL CLICK TRACKING ====================
    let autoClicking = false;
    let lastManualClick = null;
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[class*="_answerButton_"]');
        if (!btn || autoClicking) return;
        const q = readQuestion();
        if (!q) return;
        const key = makeKey(q.text, q.imageUrl);
        const ansText = (btn.querySelector('[class*="_answerText_"]') || btn).innerText.trim();
        lastManualClick = { key, ansText };
        monitor(btn, key, ansText, false);
    }, true);

    // ==================== QUESTION ====================
    let lastQuestionKey = null;
    function handleQuestion(q) {
        const key = makeKey(q.text, q.imageUrl);
        if (key === lastQuestionKey) return;
        lastQuestionKey = key;
        setStatus('question loaded', '#58a6ff');

        const saved = store[key];
        if (!saved) { setStatus('unknown — waiting for you', '#8b949e'); return; }
        const target = q.answers.find(a => a.text.toLowerCase() === saved.toLowerCase());
        if (!target) { setStatus('mismatch', '#d29922'); return; }

        const delay = MIN_DELAY + Math.random() * (MAX_DELAY - MIN_DELAY);
        setStatus(`auto-clicking "${saved}"...`, '#3fb950');
        setTimeout(() => {
            const q2 = readQuestion();
            if (!q2 || makeKey(q2.text, q2.imageUrl) !== key) return;
            autoClicking = true;
            try { target.element.click(); } catch(e) {}
            setTimeout(() => { autoClicking = false; }, 200);
            console.log(`%c[SOLVER] ⚡ Auto-clicked "${saved}"`, 'color:lime;font-weight:bold;');
            monitor(target.element, key, saved, true);
        }, delay);
    }

    // ==================== CHESTS ====================
    let lastChestClickTime = 0;
    function handleChests(chests) {
        const now = Date.now();
        if (now - lastChestClickTime < CHEST_COOLDOWN) return;
        const target = chests[Math.floor(Math.random() * chests.length)];
        console.log(`%c[SOLVER] 🎁 Chest pick (${chests.length} visible)`, 'color:#a371f7;font-weight:bold;');
        setStatus('picking chest...', '#a371f7');

        autoClicking = true;
        try {
            target.click();
            const o = { bubbles: true, cancelable: true, view: window };
            target.dispatchEvent(new MouseEvent('mousedown', o));
            target.dispatchEvent(new MouseEvent('mouseup', o));
        } catch(e) {}
        setTimeout(() => { autoClicking = false; }, 300);
        lastChestClickTime = now;
        lastQuestionKey = null;
    }

    // ==================== CLICK ANYWHERE / NEXT ====================
    // FIXED: target _claimButton_ directly; falls back through multiple strategies
    let lastNextClickTime = 0;
    let nextRetryCount = 0;
    let nextScreenStartTime = 0;

    function clickAdvanceStrategy(strategy) {
        const o = { bubbles: true, cancelable: true, view: window };
        const fire = (el) => {
            if (!el) return false;
            try {
                el.dispatchEvent(new PointerEvent('pointerdown', o));
                el.dispatchEvent(new MouseEvent('mousedown', o));
                el.dispatchEvent(new PointerEvent('pointerup', o));
                el.dispatchEvent(new MouseEvent('mouseup', o));
                el.click();
                return true;
            } catch(e) { return false; }
        };
        switch (strategy) {
            case 0: return fire(document.querySelector('[class*="_claimButton_"]'));
            case 1: return fire(document.querySelector('[class*="headerlessBody"]'));
            case 2: return fire(document.querySelector('[class*="_header2_"]'));
            case 3: return fire(document.body);
            case 4: return fire(document.documentElement);
            default: return false;
        }
    }

    function handleNext(state) {
        const now = Date.now();

        // Reset retry tracking if we just arrived on this screen
        if (nextScreenStartTime === 0) {
            nextScreenStartTime = now;
            nextRetryCount = 0;
        }

        // Wait for the fade-in animation to settle
        const elapsedOnScreen = now - nextScreenStartTime;
        if (elapsedOnScreen < 600) return;  // give animation time

        // Cooldown between attempts
        if (now - lastNextClickTime < NEXT_COOLDOWN) return;

        const strategy = nextRetryCount;
        const label = ['claimButton', 'headerlessBody', '_header2_', 'body', 'html'][strategy] || 'body';
        console.log(`%c[SOLVER] 👆 Advancing via "${label}" (attempt ${strategy + 1})`, 'color:#a371f7;font-weight:bold;');
        setStatus(`advancing (${label})...`, '#a371f7');

        autoClicking = true;
        clickAdvanceStrategy(strategy);
        setTimeout(() => { autoClicking = false; }, 300);

        lastNextClickTime = now;
        nextRetryCount = (nextRetryCount + 1) % 5;

        // If we've been on this screen for a while, reset
        if (elapsedOnScreen > 8000) {
            nextScreenStartTime = 0;
            nextRetryCount = 0;
        }
    }

    // ==================== MAIN LOOP ====================
    function tick() {
        if (document.getElementById('solverPaused')?.checked) return;

        // Reset next-screen tracking if we left that screen
        const ns = getNextState();
        if (!ns) nextScreenStartTime = 0;

        // Priority 1: chest selection
        const chests = getVisibleChests();
        if (chests.length > 0 && window._chestEnabled !== false) {
            handleChests(chests);
            return;
        }

        // Priority 2: "Click Anywhere to Go Next"
        if (ns) {
            handleNext(ns);
            return;
        }

        // Priority 3: question
        const q = readQuestion();
        if (q) {
            handleQuestion(q);
            return;
        }
        lastQuestionKey = null;
    }

    // ==================== UI ====================
    function buildUI() {
        if (document.getElementById('solverPanel')) return;
        const p = document.createElement('div');
        p.id = 'solverPanel';
        p.style.cssText = `position:fixed;bottom:16px;right:16px;width:300px;background:#0d1117;color:#c9d1d9;border:2px solid #238636;border-radius:12px;padding:12px;z-index:999999;font-family:monospace;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,0.6);`;
        p.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #30363d;padding-bottom:6px;margin-bottom:8px;">
                <span style="color:#3fb950;font-weight:bold;">🧠 Blooket Solver v4</span>
                <button id="svClose" style="background:none;border:none;color:#f85149;cursor:pointer;font-size:14px;">✕</button>
            </div>
            <div style="line-height:1.7;margin-bottom:8px;">
                <div>📚 Learned: <span id="svCount" style="color:#3fb950;font-weight:bold;">0</span></div>
                <div>🎯 Status: <span id="svStatus" style="color:#58a6ff;">idle</span></div>
                <div style="display:flex;gap:10px;margin-top:4px;font-size:11px;">
                    <label style="color:#8b949e;cursor:pointer;"><input type="checkbox" id="solverPaused" style="vertical-align:middle;"> Pause</label>
                    <label style="color:#8b949e;cursor:pointer;"><input type="checkbox" id="solverChest" checked style="vertical-align:middle;"> Auto-chest</label>
                    <label style="color:#8b949e;cursor:pointer;"><input type="checkbox" id="solverNext" checked style="vertical-align:middle;"> Auto-next</label>
                </div>
            </div>
            <div style="display:flex;gap:6px;">
                <button id="svForce" style="flex:1;background:#238636;border:none;color:#fff;padding:6px;border-radius:6px;cursor:pointer;font-size:11px;">Force Save (S)</button>
                <button id="svClear" style="flex:1;background:#da3633;border:none;color:#fff;padding:6px;border-radius:6px;cursor:pointer;font-size:11px;">Clear</button>
            </div>
        `;
        document.body.appendChild(p);
        document.getElementById('svClose').onclick = () => p.remove();
        document.getElementById('svClear').onclick = () => {
            if (confirm('Clear all saved answers?')) { store = {}; persist(); updateUI(); }
        };
        document.getElementById('svForce').onclick = forceSave;
        document.getElementById('solverChest').onchange = (e) => { window._chestEnabled = e.target.checked; };
        document.getElementById('solverNext').onchange = (e) => { window._nextEnabled = e.target.checked; };
        window._chestEnabled = true;
        window._nextEnabled = true;
    }

    function updateUI() {
        const c = document.getElementById('svCount');
        if (c) c.textContent = Object.keys(store).length;
    }
    function setStatus(t, c) {
        const s = document.getElementById('svStatus');
        if (s) { s.textContent = t; s.style.color = c; }
    }
    function forceSave() {
        if (!lastManualClick) return alert('No recent manual click.');
        store[lastManualClick.key] = lastManualClick.ansText;
        persist(); updateUI();
        console.log(`%c[SOLVER] 💾 Force-saved "${lastManualClick.ansText}"`, 'color:lime;');
        lastManualClick = null;
    }
    document.addEventListener('keydown', (e) => {
        if ((e.key === 's' || e.key === 'S') && !['INPUT','TEXTAREA'].includes(e.target.tagName)) forceSave();
    });

    // respect the auto-next toggle
    const _origHandleNext = handleNext;
    handleNext = function(st) {
        if (window._nextEnabled === false) return;
        _origHandleNext(st);
    };

    // ==================== BOOT ====================
    buildUI();
    updateUI();
    setInterval(tick, 400);
    tick();

    console.log('%c[Blooket Solver v4] Auto-answer + auto-chest + auto-advance', 'color:#3fb950;font-size:14px;font-weight:bold;');
    window.dumpSolverStore = () => console.table(store);
    window.clearSolverStore = () => { store = {}; persist(); updateUI(); };
})();
