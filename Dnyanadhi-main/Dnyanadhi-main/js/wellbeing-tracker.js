/* ==========================================================
   Dnyanadhi Institute — Digital Wellbeing / Screen-Time Tracker
   ============================================================
   Storage / Sync schema:
     Local cache (per browser, for fast reads):
       usage_[studentID]_[YYYY-MM-DD]  →  { total: <seconds>, practice: <seconds> }
     Firestore (canonical, shared across devices):
       Collection: screentime
       Doc ID: studentID_date
       Fields: { studentID, date, totalTime, practiceTime, updatedAt }
   ========================================================== */

const WellbeingTracker = (() => {
    /* ── helpers ── */
    const today = () => new Date().toISOString().slice(0, 10);

    function loadDay(username, dateKey) {
        if (!username) return { total: 0, practice: 0 };
        try {
            return JSON.parse(localStorage.getItem(`usage_${username}_${dateKey}`)) || { total: 0, practice: 0 };
        } catch {
            return { total: 0, practice: 0 };
        }
    }

    function saveDay(username, dateKey, data) {
        if (!username) return;
        // 1) Local cache for fast UI
        try {
            localStorage.setItem(`usage_${username}_${dateKey}`, JSON.stringify(data));
        } catch {
            // ignore quota / access errors
        }

        // 2) Canonical Firestore document written every flush
        if (window.ScreenTimeDB && window.currentUser && window.currentUser.role === 'student') {
            const studentID = currentUser.uid || currentUser.username;
            ScreenTimeDB.saveDay(studentID, dateKey, data);
        }
    }

    function fmt(sec) {
        if (sec < 60) return `${sec}s`;
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        if (h > 0) return `${h}h ${m}m`;
        return `${m}m`;
    }

    function dayName(dateStr) {
        return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' });
    }

    function last7Keys() {
        const keys = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date(); d.setDate(d.getDate() - i);
            keys.push(d.toISOString().slice(0, 10));
        }
        return keys;
    }

    /* ── internal state ── */
    let _sessionStart = null;   // timestamp when tab became visible
    let _practiceStart = null;   // timestamp when practice/test mode started
    let _activeDate = today();
    let _uiInterval = null;   // live UI refresh

    /* midnight roll-over guard */
    function checkDayChange() {
        const t = today();
        if (t !== _activeDate) {
            _activeDate = t;
        }
    }

    /* ── flush pending seconds into storage ── */
    function flush() {
        if (!window.currentUser) return;
        const now = Date.now();

        let elapsedTotal = 0;
        if (_sessionStart) {
            elapsedTotal = Math.floor((now - _sessionStart) / 1000);
            _sessionStart = now;
        }

        let elapsedPrac = 0;
        if (_practiceStart) {
            elapsedPrac = Math.floor((now - _practiceStart) / 1000);
            _practiceStart = now;
        }

        if (elapsedTotal <= 0 && elapsedPrac <= 0) return;

        checkDayChange();
        const data = loadDay(currentUser.username, _activeDate);
        data.total += elapsedTotal;
        data.practice = (data.practice || 0) + elapsedPrac;
        saveDay(currentUser.username, _activeDate, data);
    }

    /* ── public API ── */
    const api = {
        /** Call once when dashboard loads */
        init() {
            if (!window.currentUser || currentUser.role !== 'student') return;

            _activeDate = today();
            _sessionStart = document.hidden ? null : Date.now();

            // Visibility API – stop on tab switch / close
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    flush();
                    _sessionStart = null;
                } else {
                    _sessionStart = Date.now();
                    checkDayChange();
                }
            });

            // Flush before page unload
            window.addEventListener('beforeunload', () => flush());

            // Periodic flush every 30 s (also pushes to Firestore via ScreenTimeDB)
            setInterval(() => { if (!document.hidden) flush(); }, 30_000);

            // Live UI ticker for student's own ring (if visible)
            _uiInterval = setInterval(() => {
                if (document.getElementById('wb-ring-circle')) {
                    api.renderStudentRing(currentUser.username, 'wb-ring-container');
                }
            }, 1_000);
        },

        startPractice() {
            _practiceStart = Date.now();
        },

        stopPractice() {
            if (!_practiceStart) return;
            flush();
            _practiceStart = null;
        },

        /** Exposed Data Helper */
        getStudentData(username) {
            const keys = last7Keys();
            const week = keys.map(k => ({
                date: k,
                label: dayName(k),
                ...loadDay(username, k)
            }));

            // If it's the current user, add live session data to today
            if (window.currentUser && username === currentUser.username) {
                const todayK = today();
                const todayIdx = week.findIndex(d => d.date === todayK);
                if (todayIdx !== -1) {
                    let live = 0;
                    if (_sessionStart && !document.hidden) {
                        live = Math.floor((Date.now() - _sessionStart) / 1000);
                    }
                    let livePrac = 0;
                    if (_practiceStart) {
                        livePrac = Math.floor((Date.now() - _practiceStart) / 1000);
                    }
                    week[todayIdx].total += live;
                    week[todayIdx].practice += livePrac;
                }
            }

            const todayData = week[week.length - 1];

            // Calc streak
            let streak = 0;
            const rev = [...week].reverse();
            for (const d of rev) {
                if (d.practice > 0) streak++;
                else if (d.date !== today()) break; // Only break if it's not today (allow today to be 0 for now)
            }

            // Avg
            const active = week.filter(d => d.total > 0);
            const avg = active.length ? Math.round(active.reduce((a, b) => a + b.total, 0) / active.length) : 0;

            // Practice Days
            const practiceDays = week.filter(d => d.practice > 0).length;

            return { today: todayData, week, streak, avg, practiceDays };
        },

        /* ── Rendering ── */
        renderStudentRing(username, containerId) {
            const container = document.getElementById(containerId);
            if (!container) return;

            const data = api.getStudentData(username);
            const total = data.today.total;
            const practice = data.today.practice;

            // Template
            container.innerHTML = `
                <div class="wb-ring-wrap">
                    <svg viewBox="0 0 120 120">
                        <circle class="wb-ring-bg" cx="60" cy="60" r="54"></circle>
                        <circle id="wb-ring-circle-${username}" class="wb-ring-fill" cx="60" cy="60" r="54" style="stroke: #ea580c;"></circle>
                    </svg>
                    <div class="wb-ring-center">
                        <div class="wb-ring-label" id="wb-label-${username}">${fmt(total)}</div>
                        <div style="font-size: 0.75rem; color: var(--text-faint);">Total Usage</div>
                    </div>
                </div>
                <div class="wb-ring-subtitle" id="wb-prac-${username}">📚 Practice Today: ${fmt(practice)}</div>
            `;

            // Update fill
            const fill = document.getElementById(`wb-ring-circle-${username}`);
            if (fill) {
                const MAX = 3 * 3600; // 3h
                const pct = Math.min(total / MAX, 1);
                const circ = 2 * Math.PI * 54;
                fill.style.strokeDasharray = circ;
                fill.style.strokeDashoffset = circ * (1 - pct);
            }
        },

        renderStudentChart(username, containerId) {
            const container = document.getElementById(containerId);
            if (!container) return;

            const { week } = api.getStudentData(username);
            const max = Math.max(...week.map(d => d.total), 1);
            const todayK = today();

            container.innerHTML = `
                <div class="wb-chart-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                    <span style="font-size:0.75rem; color:var(--text-muted); font-weight:600;">Last 7 Days</span>
                    <div class="wb-chart-legend" style="display:flex; gap:12px; font-size:0.7rem; font-weight:500;">
                        <span style="display:flex; align-items:center; gap:4px;"><span style="display:inline-block; width:8px; height:8px; background:var(--primary); border-radius:2px;"></span> App</span>
                        <span style="display:flex; align-items:center; gap:4px;"><span style="display:inline-block; width:8px; height:8px; background:#fb923c; border-radius:2px;"></span> Practice</span>
                    </div>
                </div>
                <div class="wb-chart" id="wb-chart-${username}"></div>
            `;
            const chartArea = container.querySelector('.wb-chart');

            week.forEach(d => {
                const isToday = d.date === todayK;
                const hTotal = Math.max(Math.round((d.total / max) * 100), isToday && !d.total ? 4 : 0);
                const hPrac = Math.max(Math.round((d.practice / max) * 100), 0);

                const col = document.createElement('div');
                col.className = 'wb-bar-col';
                col.innerHTML = `
                    <div class="wb-bar-wrap" style="gap: 2px;">
                        <div class="wb-bar-pair" style="display: flex; align-items: flex-end; width: 100%; height: 100%; gap: 2px;">
                            <div class="wb-bar ${isToday ? 'today' : ''}" style="height:${hTotal}%; flex: 1; min-width: 8px;" title="App Usage: ${fmt(d.total)}"></div>
                            <div class="wb-bar practice-bar" style="height:${hPrac}%; flex: 1; min-width: 8px; background: #fb923c;" title="Practice Time: ${fmt(d.practice)}"></div>
                        </div>
                    </div>
                    <div class="wb-bar-label ${isToday ? 'today' : ''}">${d.label}</div>
                `;
                chartArea.appendChild(col);
            });
        },

        renderTab() {
            const currentUser = Session.get();
            if (!currentUser) return;
            window.currentUser = currentUser;

            if (currentUser.role === 'teacher') {
                api.renderTeacherDashboard();
            } else if (currentUser.role === 'parent') {
                api.renderParentDashboard(currentUser);
            } else {
                // Student view
                api.renderStudentRing(currentUser.username, 'wb-ring-container');
                api.renderStudentChart(currentUser.username, 'wb-chart-container');

                const data = api.getStudentData(currentUser.username);
                const totalNum = document.getElementById('wb-total-number');
                const pracNum = document.getElementById('wb-practice-number');
                const streakNum = document.getElementById('wb-streak-number');
                const avgNum = document.getElementById('wb-avg-number');

                if (totalNum) totalNum.textContent = fmt(data.today.total);
                if (pracNum) pracNum.textContent = fmt(data.today.practice);
                if (streakNum) streakNum.textContent = data.streak;
                if (avgNum) avgNum.textContent = fmt(data.avg);
            }
        },

        renderTeacherDashboard() {
            const container = document.getElementById('wbStudentGrid');
            if (!container) return;

            const query = (document.getElementById('wbSearchInput')?.value || '').toLowerCase();
            const students = UserDB.getStudents() || [];

            let totalActiveToday = 0;
            let totalTimeAll = 0;
            let mostActive = { username: '', time: -1, name: '' };

            const cards = students
                .filter(s => {
                    const name = getDisplayName(s.username).toLowerCase();
                    return name.includes(query);
                })
                .map(s => {
                    const data = api.getStudentData(s.username);
                    const time = data.today.total;
                    const practice = data.today.practice;
                    const name = getDisplayName(s.username);

                    if (time > 0) totalActiveToday++;
                    totalTimeAll += time;
                    if (time > mostActive.time) {
                        mostActive = { username: s.username, time, name };
                    }

                    return `
                        <div class="card wb-student-card" onclick="WellbeingTracker.showStudentDetails('${s.username}')">
                            <div class="wb-sc-header">
                                <div class="wb-sc-name">${escHtml(name)}</div>
                                <div class="wb-sc-course">${escHtml(s.course || 'JEE')}</div>
                            </div>
                            <div class="wb-sc-body">
                                <div class="wb-sc-stat">
                                    <span class="label">Total Today:</span>
                                    <span class="value">${fmt(time)}</span>
                                </div>
                                <div class="wb-sc-stat">
                                    <span class="label">Practice:</span>
                                    <span class="value" style="color:var(--primary);">${fmt(practice)}</span>
                                </div>
                                <div class="wb-sc-stat">
                                    <span class="label">🔥 Streak:</span>
                                    <span class="value">${data.streak} days</span>
                                </div>
                            </div>
                            <div class="wb-sc-footer">Click for details →</div>
                        </div>
                    `;
                });

            container.innerHTML = cards.join('');

            // Update Summaries
            const elTotalActive = document.getElementById('wbTotalActive');
            const elClassAvg = document.getElementById('wbClassAvg');
            const elMostActive = document.getElementById('wbMostActive');

            if (elTotalActive) elTotalActive.textContent = totalActiveToday;
            if (elClassAvg) {
                const avg = students.length ? Math.round(totalTimeAll / students.length) : 0;
                elClassAvg.textContent = fmt(avg);
            }
            if (elMostActive) {
                elMostActive.textContent = mostActive.time > 0 ? mostActive.name : '–';
            }

            // Bind search
            const search = document.getElementById('wbSearchInput');
            if (search && !search.oninput) {
                search.oninput = () => api.renderTeacherDashboard();
            }
        },

        showStudentDetails(username) {
            const modal = document.getElementById('wellbeingModal');
            const content = document.getElementById('wbModalContent');
            if (!modal || !content) return;

            const name = getDisplayName(username);
            const data = api.getStudentData(username);

            content.innerHTML = `
                <div class="wb-modal-inner">
                    <div class="wb-modal-header">
                        <h4>${escHtml(name)}'s Usage Analytics</h4>
                        <p>Weekly breakdown of App Usage vs. Practice Time.</p>
                    </div>
                    
                    <div class="stats-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap:15px; margin-bottom:25px;">
                        <div class="card" style="text-align:center; padding:15px; background:var(--surface-alt);">
                            <div style="font-size:0.75rem; color:var(--text-muted);">Today Total</div>
                            <div style="font-size:1.2rem; font-weight:800; color:var(--primary);">${fmt(data.today.total)}</div>
                        </div>
                        <div class="card" style="text-align:center; padding:15px; background:var(--surface-alt);">
                            <div style="font-size:0.75rem; color:var(--text-muted);">Today Practice</div>
                            <div style="font-size:1.2rem; font-weight:800; color:var(--success);">${fmt(data.today.practice)}</div>
                        </div>
                        <div class="card" style="text-align:center; padding:15px; background:var(--surface-alt);">
                            <div style="font-size:0.75rem; color:var(--text-muted);">Weekly Avg</div>
                            <div style="font-size:1.2rem; font-weight:800; color:var(--primary-dark);">${fmt(data.avg)}</div>
                        </div>
                        <div class="card" style="text-align:center; padding:15px; background:var(--surface-alt);">
                            <div style="font-size:0.75rem; color:var(--text-muted);">🔥 Practice Streak</div>
                            <div style="font-size:1.2rem; font-weight:800; color:var(--secondary);">${data.streak} Days</div>
                        </div>
                    </div>

                    <div class="wb-main-row" style="display:flex; flex-direction:column; gap:20px;">
                        <div class="card">
                            <h3 style="font-size:0.9rem; margin-bottom:15px;">Daily Comparison</h3>
                            <div id="wb-modal-chart"></div>
                        </div>
                    </div>
                </div>
            `;

            if (typeof openModal === 'function') openModal('wellbeingModal');
            else modal.classList.add('active');

            // Render Chart
            api.renderStudentChart(username, 'wb-modal-chart');
        },

        renderParentDashboard(currentUser) {
            // Parent view logic
            const container = document.getElementById('wb-child-container');
            if (!container) return;

            // Fallback if not passed
            if (!currentUser) currentUser = Session.get();
            if (!currentUser) return;

            const childUsername = currentUser.childUsername;
            if (!childUsername) {
                container.innerHTML = '<div class="empty-state">No child linked to this account.</div>';
                return;
            }

            const data = api.getStudentData(childUsername);
            const childName = getDisplayName(childUsername);

            // Summary Message
            let msg = '';
            if (data.today.total > 120 * 60) {
                msg = `${childName} has spent over 2 hours on the app today. Keep an eye on it!`;
            } else {
                msg = `${childName} practiced ${data.practiceDays} out of 7 days this week 👍`;
            }

            document.getElementById('wb-parent-message').textContent = msg;

            api.renderStudentRing(childUsername, 'wb-ring-container');
            api.renderStudentChart(childUsername, 'wb-chart-container');

            const totalNum = document.getElementById('wb-total-number');
            const pracNum = document.getElementById('wb-practice-number');
            const streakNum = document.getElementById('wb-streak-number');
            const avgNum = document.getElementById('wb-avg-number');

            if (totalNum) totalNum.textContent = fmt(data.today.total);
            if (pracNum) pracNum.textContent = fmt(data.today.practice);
            if (streakNum) streakNum.textContent = data.streak;
            if (avgNum) avgNum.textContent = fmt(data.avg);
        }
    };

    return api;
})();

document.addEventListener('DOMContentLoaded', () => {
    WellbeingTracker.init();
});
