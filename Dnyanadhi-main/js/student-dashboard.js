/* ================================================
   Dnyanadhi Institute – Student Dashboard JS
   ================================================ */

let currentUser = null;
let activeTestId = null;
let timerInterval = null;
let timeLeft = 0;
let userAnswers = {};
let announcementsUnsubscribe = null;

document.addEventListener('DOMContentLoaded', async () => {
    // 1. Sync from Firebase
    await AppSync();

    // 2. Auth guard
    currentUser = Session.require('student', 'login-student.html');
    if (!currentUser) return;

    initUI();
    initTabs();
    initSidebar();
    loadTests();
    loadPractice();
    loadResults();
    loadProfile();
    loadOverview();
    initProfileForms();
    initTestModal();

    // Start usage tracking
    UsageTracker.start(currentUser.username, currentUser.role);
    OnlineTracker.start(currentUser.username);

    // Realtime announcements stream for students
    if (window.db && window.AnnouncementsDB && !announcementsUnsubscribe) {
        announcementsUnsubscribe = AnnouncementsDB.subscribeAll(() => {
            loadStudentAnnouncements();
        });
    }
});

const OnlineTracker = {
    interval: null,
    start(username) {
        if (!username) return;

        const uid = (window.currentUser && (currentUser.uid || currentUser.username)) || username;
        const todayLoginTime = Date.now();

        const updateStatus = (online) => {
            const now = Date.now();
            const payload = {
                online,
                lastSeen: now,
                todayLoginTime
            };

            // Keep local cache for teacher dashboards that read from Store
            Store.set('status_' + username, payload);

            // Canonical Firestore doc per student
            if (window.db) {
                FirebaseDB.set('onlineStatus', uid, {
                    uid,
                    username,
                    online,
                    lastSeen: now,
                    todayLoginTime
                });
            }
        };

        updateStatus(true);
        this.interval = setInterval(() => updateStatus(true), 30000);

        window.addEventListener('beforeunload', () => {
            updateStatus(false);
        });
    },
    stop() {
        if (this.interval) clearInterval(this.interval);
    }
};

const UsageTracker = {
    interval: null,
    start(username, role) {
        if (role !== 'student') return;
        // Ping immediately
        let s = UserDB.findStudent(username);
        if (s) UserDB.updateStudent(username, { lastActive: Date.now() });

        this.interval = setInterval(() => {
            let st = UserDB.findStudent(username);
            if (st) {
                UserDB.updateStudent(username, {
                    totalUsageTime: (st.totalUsageTime || 0) + 1,
                    lastActive: Date.now()
                });
                // Update UI if we are on the dashboard
                const usageEl = document.getElementById('statUsageTime');
                if (usageEl) usageEl.textContent = ((st.totalUsageTime || 0) + 1) + 'm';
            }
        }, 60000);
    },
    stop() {
        if (this.interval) clearInterval(this.interval);
    }
};

// ─── UI Setup ─────────────────────────────────────
function initUI() {
    const initial = usernameToInitial(currentUser.username);
    const displayName = getDisplayName(currentUser.username);

    // Update avatars
    const avatars = ['sideUserAvatar', 'topUserAvatar', 'profileAvatar'];
    avatars.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (currentUser.profilePic) {
            el.textContent = '';
            el.style.backgroundImage = `url(${currentUser.profilePic})`;
        } else {
            el.textContent = initial;
            el.style.backgroundImage = 'none';
        }
    });

    document.getElementById('sideUserName').textContent = currentUser.username;
    document.getElementById('topUserName').textContent = displayName;

    document.getElementById('logoutBtn').addEventListener('click', () => {
        UsageTracker.stop();
        OnlineTracker.stop();
        handleLogout();
    });
}

// ─── Overview ─────────────────────────────────────
function loadOverview() {
    const myResults = ResultsDB.getByStudent(currentUser.username);
    document.getElementById('statTestsTaken').textContent = myResults.length;

    let avg = 0;
    if (myResults.length > 0) {
        const totalPerc = myResults.reduce((sum, res) => sum + (res.score / res.total), 0);
        avg = Math.round((totalPerc / myResults.length) * 100);
    }
    document.getElementById('statAvgScore').textContent = avg + '%';

    const s = UserDB.findStudent(currentUser.username);
    document.getElementById('statUsageTime').textContent = (s.totalUsageTime || 0) + 'm';
}

// ─── Sidebar toggle (mobile) ──────────────────────
function initSidebar() {
    const sidebar = document.getElementById('sidebar');
    document.getElementById('sidebarToggle').addEventListener('click', () => {
        sidebar.classList.toggle('open');
    });
}

// ─── Tabs ─────────────────────────────────────────
function initTabs() {
    const titles = { overview: 'Overview', tests: 'Available Tests', practice: 'Practice Questions', results: 'My Results', attendance: 'My Attendance', materials: 'Study Materials', complaints: 'Complaint Box', wellbeing: 'Screen Time', announcements: 'Announcements', profile: 'My Profile' };
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', e => {
            e.preventDefault();
            const tab = item.dataset.tab;
            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
            item.classList.add('active');
            document.getElementById(`tab-${tab}`).classList.add('active');
            document.getElementById('topbarTitle').textContent = titles[tab] || '';

            if (tab === 'attendance') loadAttendanceTab();
            if (tab === 'materials') loadMaterialsTab();
            if (tab === 'complaints') loadComplaintsTab();
            if (tab === 'announcements') loadStudentAnnouncements();
            if (tab === 'wellbeing') WellbeingTracker.renderTab();

            // Practice tracking
            if (tab === 'practice' || tab === 'tests') WellbeingTracker.startPractice();
            else WellbeingTracker.stopPractice();

            // Close sidebar on mobile
            document.getElementById('sidebar').classList.remove('open');
        });
    });
}

// ─── Tests ────────────────────────────────────────
function loadTests() {
    const tests = TestsDB.getAll();
    const grid = document.getElementById('testsGrid');
    const myResults = ResultsDB.getByStudent(currentUser.username);
    const attempted = new Set(myResults.map(r => r.testID || r.testId));

    if (!tests.length) {
        grid.innerHTML = `<div class="empty-state"><div class="empty-icon">📭</div><p>No tests available yet. Check back soon!</p></div>`;
        return;
    }

    grid.innerHTML = tests.map(test => {
        const done = attempted.has(test.id);
        const result = myResults.find(r => (r.testID || r.testId) === test.id);
        return `
      <div class="test-card">
        <div class="tc-header">
          <div class="tc-title">${escHtml(test.title)}</div>
          <span class="tc-subject-badge">${escHtml(test.subject)}</span>
        </div>
        <div class="tc-meta">
          <div class="tc-meta-item">🕑 ${test.duration} min</div>
          <div class="tc-meta-item">❓ ${test.questions.length} Qs</div>
          ${test.startTime ? `<div class="tc-meta-item" style="color:var(--primary-dark);">📅 ${test.startTime} – ${test.endTime}</div>` : ''}
          ${test.offlineReq ? `<div class="tc-meta-item" style="color:var(--secondary);">🔌 Offline Required</div>` : ''}
        </div>
        ${test.description ? `<div class="tc-desc">${escHtml(test.description)}</div>` : ''}
        <div class="tc-actions">
          ${done
                ? `<button class="btn btn-outline btn-sm" disabled>✅ Attempted – ${result.score}/${result.total}</button>`
                : `<button class="btn btn-primary btn-sm" onclick="startTest('${test.id}')">Start Test</button>`
            }
        </div>
      </div>
    `;
    }).join('');
}

// ─── Start / Attempt Test ─────────────────────────
function startTest(testId) {
    const test = TestsDB.findById(testId);
    if (!test) return;

    // 1. Scheduling Check
    if (test.startTime && test.endTime) {
        const now = new Date();
        const nowTime = now.getHours().toString().padStart(2, '0') + ":" + now.getMinutes().toString().padStart(2, '0');
        if (nowTime < test.startTime || nowTime > test.endTime) {
            alert(`This test is only available between ${test.startTime} and ${test.endTime}.`);
            return;
        }
    }

    // 2. Offline Check
    if (test.offlineReq && navigator.onLine) {
        alert("This test requires you to be OFFLINE. Please turn on Flight Mode or turn off Wi-Fi/Data before starting.");
        return;
    }

    // 3. Request Fullscreen
    const docEl = document.documentElement;
    if (docEl.requestFullscreen) docEl.requestFullscreen();
    else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();

    activeTestId = testId;
    userAnswers = {};
    timeLeft = test.duration * 60;

    document.getElementById('modalTestTitle').textContent = test.title;
    renderTestQuestions(test.questions);
    openModal('testModal');
    startTimer();

    // 4. Anti-cheat listener
    window.addEventListener('blur', handleCheating);
    document.addEventListener('visibilitychange', handleCheating);
}

function handleCheating() {
    if (!activeTestId) return;

    // The moment they leave the tab
    if (document.hidden || !document.hasFocus()) {
        submitTest(true);
        showAutoSubmitOverlay();
    }
}

function showAutoSubmitOverlay() {
    const overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100vw';
    overlay.style.height = '100vh';
    overlay.style.backgroundColor = 'var(--error)';
    overlay.style.color = '#fff';
    overlay.style.display = 'flex';
    overlay.style.flexDirection = 'column';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.zIndex = '1000000';
    overlay.style.padding = '40px';
    overlay.style.textAlign = 'center';

    overlay.innerHTML = `
        <div style="font-size:4rem; margin-bottom:20px;">⚠️</div>
        <h1 style="font-size:2.5rem; margin-bottom:20px; font-weight:900;">Test Auto-Submitted!</h1>
        <p style="font-size:1.5rem; max-width:600px; opacity:0.9;">You left the test tab. Your answers have been submitted automatically for security.</p>
    `;
    document.body.appendChild(overlay);

    // Cannot be dismissed
}

function renderTestQuestions(questions) {
    const container = document.getElementById('testQuestionsContainer');
    container.innerHTML = questions.map((q, qi) => `
    <div class="tq-item">
      <div class="tq-num">Q${qi + 1}.</div>
      <div class="tq-question">
        ${escHtml(q.text)}
        ${q.imageUrl ? `<br><img src="${escHtml(q.imageUrl)}" alt="Question Image" style="max-width:100%; max-height: 250px; margin-top:10px; border-radius:8px; display: block;">` : ''}
      </div>
      <div class="tq-options">
        ${q.options.map((opt, oi) => `
          <label class="tq-option" id="qq${qi}opt${oi}">
            <input type="radio" name="q${qi}" value="${oi}" onchange="userAnswers[${qi}]=${oi}"/>
            <span class="opt-letter">${['A', 'B', 'C', 'D'][oi]}</span>
            ${escHtml(opt)}
          </label>
        `).join('')}
      </div>
    </div>
  `).join('');

    // Highlight selected option visually
    container.querySelectorAll('input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', () => {
            const name = radio.name;
            document.querySelectorAll(`input[name="${name}"]`).forEach(r => {
                r.closest('.tq-option').classList.remove('selected');
            });
            radio.closest('.tq-option').classList.add('selected');
        });
    });
}

function startTimer() {
    clearInterval(timerInterval);
    updateTimerDisplay();
    timerInterval = setInterval(() => {
        timeLeft--;
        updateTimerDisplay();
        if (timeLeft <= 0) { clearInterval(timerInterval); submitTest(true); }
        if (timeLeft <= 60) document.getElementById('modalTimer').classList.add('urgent');
    }, 1000);
}

function updateTimerDisplay() {
    const m = Math.floor(timeLeft / 60).toString().padStart(2, '0');
    const s = (timeLeft % 60).toString().padStart(2, '0');
    document.getElementById('modalTimer').textContent = `${m}:${s}`;
}

function initTestModal() {
    document.getElementById('submitTest').addEventListener('click', () => {
        if (confirm("Are you sure you want to submit your test?")) {
            cleanupAntiCheat();
            submitTest(false);
        }
    });
    document.getElementById('cancelTest').addEventListener('click', () => {
        if (confirm("Cancelling will lose all progress. Exit?")) {
            cleanupAntiCheat();
            clearInterval(timerInterval);
            closeModal('testModal');
            activeTestId = null;
            if (document.fullscreenElement) document.exitFullscreen();
        }
    });
    document.getElementById('closeResult').addEventListener('click', () => {
        closeModal('resultModal');
        loadTests();
        loadResults();
    });
}

async function submitTest(auto) {
    clearInterval(timerInterval);
    const test = TestsDB.findById(activeTestId);
    if (!test) return;

    let correct = 0;
    test.questions.forEach((q, qi) => {
        if (userAnswers[qi] !== undefined && userAnswers[qi] === q.correct) correct++;
    });

    const total = test.questions.length;
    const pct = Math.round((correct / total) * 100);

    // Save result
    await ResultsDB.add({
        testID: activeTestId,
        testTitle: test.title,
        subject: test.subject,
        studentID: currentUser.uid || currentUser.username,
        score: correct,
        total,
        pct,
        submittedAt: Date.now(),
        autoSubmitted: !!auto
    });

    closeModal('testModal');

    // Show result
    const icon = pct >= 70 ? '🎉' : pct >= 40 ? '👍' : '😅';
    document.getElementById('resultIcon').textContent = icon;
    document.getElementById('resultScore').textContent = `${correct} / ${total}  (${pct}%)`;
    document.getElementById('resultMessage').textContent = auto
        ? 'Time\'s up! Your answers have been submitted.' : 'Test submitted successfully!';
    openModal('resultModal');
    if (document.fullscreenElement) document.exitFullscreen();
}

function cleanupAntiCheat() {
    window.removeEventListener('blur', handleCheating);
    document.removeEventListener('visibilitychange', handleCheating);
}

// ─── Practice Questions ───────────────────────────
function loadPractice() {
    renderPractice();

    document.getElementById('subjectFilter').addEventListener('change', renderPractice);
    document.getElementById('diffFilter').addEventListener('change', renderPractice);
}

function renderPractice() {
    const subject = document.getElementById('subjectFilter').value;
    const difficulty = document.getElementById('diffFilter').value;
    const qs = PracticeDB.filter({ subject, difficulty });
    const list = document.getElementById('practiceList');

    if (!qs.length) {
        list.innerHTML = '<div class="empty-state"><div class="empty-icon">💡</div><p>No practice questions found for these filters.</p></div>';
        return;
    }

    list.innerHTML = qs.map(q => `
    <div class="pq-card" id="pq-${q.id}">
      <div class="pq-meta">
        <span class="pq-tag subject">${escHtml(q.subject)}</span>
        <span class="pq-tag ${q.difficulty.toLowerCase()}">${escHtml(q.difficulty)}</span>
      </div>
      <div class="pq-question">${escHtml(q.question)}</div>
      <div class="pq-options">
        ${q.options.map((opt, oi) => `
          <div class="pq-option" onclick="checkAnswer('${q.id}', ${oi}, ${q.correct})">
            <span class="opt-letter">${['A', 'B', 'C', 'D'][oi]}</span>
            ${escHtml(opt)}
          </div>
        `).join('')}
      </div>
      <div class="pq-feedback" id="fb-${q.id}"></div>
    </div>
  `).join('');
}

function checkAnswer(qId, selected, correct) {
    const card = document.getElementById(`pq-${qId}`);
    if (!card) return;
    // If already answered, ignore
    if (card.querySelector('.pq-option.correct') || card.querySelector('.pq-option.wrong')) return;

    const opts = card.querySelectorAll('.pq-option');
    opts.forEach((opt, i) => {
        opt.style.pointerEvents = 'none';
        if (i === correct) opt.classList.add('correct');
        else if (i === selected && selected !== correct) opt.classList.add('wrong');
    });

    const fb = document.getElementById(`fb-${qId}`);
    if (selected === correct) {
        fb.textContent = '✅ Correct! Well done!';
        fb.className = 'pq-feedback show correct-fb';
    } else {
        fb.textContent = `❌ Incorrect. The correct answer is: ${['A', 'B', 'C', 'D'][correct]}`;
        fb.className = 'pq-feedback show wrong-fb';
    }
}

// ─── Results ──────────────────────────────────────
function loadResults() {
    const results = ResultsDB.getByStudent(currentUser.username);
    const list = document.getElementById('resultsList');

    if (!results.length) {
        list.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><p>No test results yet. Attempt a test first!</p></div>';
        return;
    }

    list.innerHTML = [...results].reverse().map(r => {
        const cls = r.pct >= 70 ? 'score-good' : r.pct >= 40 ? 'score-avg' : 'score-poor';
        return `
      <div class="result-card">
        <div class="result-score-circle ${cls}">${r.pct}%</div>
        <div class="result-info">
          <div class="result-test-title">${escHtml(r.testTitle)}</div>
          <div class="result-meta">
            <span>${escHtml(r.subject)}</span> &middot;
            <span>${r.score}/${r.total} correct</span> &middot;
            <span>${formatDate(r.submittedAt || r.date)}</span>
          </div>
        </div>
      </div>
    `;
    }).join('');
}

// ─── Profile ────────────────────────────────────────
function loadProfile() {
    const pUsername = document.getElementById('profileUsername');
    if (pUsername) pUsername.textContent = currentUser.username;

    // Update profile preview text (handled by initUI's avatar logic)
}

function initProfileForms() {
    // ─── Profile Pic Upload ───
    const picInput = document.getElementById('profilePicUpload');
    if (picInput) {
        picInput.addEventListener('change', e => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function (event) {
                const base64 = event.target.result;
                // Update DB
                UserDB.updateStudent(currentUser.username, { profilePic: base64 });
                // Update Session
                currentUser.profilePic = base64;
                Session.set(currentUser);
                // Refresh UI
                initUI();
            };
            reader.readAsDataURL(file);
        });
    }

    // Live preview of username
    const newNameInput = document.getElementById('newNameInput');
    const preview = document.getElementById('usernamePreview');
    if (newNameInput) {
        newNameInput.addEventListener('input', () => {
            const v = newNameInput.value.trim();
            preview.textContent = v ? `→ ${nameToUsername(v)}` : '';
        });
    }

    // Change username form
    const usernameForm = document.getElementById('changeUsernameForm');
    if (usernameForm) {
        usernameForm.addEventListener('submit', e => {
            e.preventDefault();
            const newName = newNameInput.value.trim();
            const pass = document.getElementById('confirmPassForUsername').value;
            const msg = document.getElementById('usernameMsg');

            const student = UserDB.findStudent(currentUser.username);
            if (!student || student.password !== pass) {
                showMsg(msg, 'error', 'Incorrect password.');
                return;
            }
            if (!newName) { showMsg(msg, 'error', 'Please enter a new name.'); return; }

            const newUsername = nameToUsername(newName);
            if (UserDB.findStudent(newUsername) && newUsername.toLowerCase() !== currentUser.username.toLowerCase()) {
                showMsg(msg, 'error', 'That username is already taken.');
                return;
            }

            // Update
            UserDB.updateStudent(currentUser.username, { username: newUsername, fullName: newName });
            currentUser.username = newUsername;
            Session.set(currentUser);

            loadProfile();
            initUI();
            showMsg(msg, 'success', `Username updated to ${newUsername}`);
            usernameForm.reset();
            preview.textContent = '';
        });
    }

    // Change password form
    const passForm = document.getElementById('changePasswordForm');
    if (passForm) {
        passForm.addEventListener('submit', e => {
            e.preventDefault();
            const currentPass = document.getElementById('currentPass').value;
            const newPass = document.getElementById('newPass').value;
            const confirmNew = document.getElementById('confirmNewPass').value;
            const msg = document.getElementById('passwordMsg');

            const student = UserDB.findStudent(currentUser.username);
            if (!student || student.password !== currentPass) {
                showMsg(msg, 'error', 'Current password is incorrect.');
                return;
            }
            if (newPass.length < 6) { showMsg(msg, 'error', 'New password must be at least 6 characters.'); return; }
            if (newPass !== confirmNew) { showMsg(msg, 'error', 'Passwords do not match.'); return; }

            UserDB.updateStudent(currentUser.username, { password: newPass });
            showMsg(msg, 'success', 'Password updated successfully!');
            passForm.reset();
        });
    }
}

// ─── Modal Helpers ────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }

// ─── Misc ─────────────────────────────────────────
function showMsg(el, type, msg) {
    el.textContent = msg;
    el.className = `form-msg ${type}`;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 4000);
}

function escHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Attendance Logic ─────────────────────────────
function loadAttendanceTab() {
    const records = AttendanceDB.getByStudent(currentUser.username);
    const tbody = document.getElementById('studentAttTable');
    if (!tbody) return;

    // Stats
    const total = records.length;
    const present = records.filter(r => r.status === 'Present' || r.status === 'Late').length;
    const perc = total > 0 ? Math.round((present / total) * 100) : 0;

    document.getElementById('attPerc').textContent = `${perc}%`;
    document.getElementById('attPresent').textContent = present;

    if (!total) {
        tbody.innerHTML = '<tr><td colspan="2" style="text-align:center; padding:20px;">No attendance records found yet.</td></tr>';
        return;
    }

    // Sort desc
    records.sort((a, b) => b.date.localeCompare(a.date));

    tbody.innerHTML = records.map(r => {
        const statusCls = r.status === 'Present' ? 'color:var(--success)' : r.status === 'Absent' ? 'color:var(--error)' : 'color:var(--primary-dark)';
        return `
      <tr style="border-bottom:1px solid var(--border);">
        <td style="padding:12px; font-weight:500;">${r.date}</td>
        <td style="padding:12px; font-weight:700; ${statusCls}">${r.status}</td>
      </tr>
    `;
    }).join('');
}

// ─── Study Materials ──────────────────────────────
let allMaterials = [];
let currentMatFilter = 'all';

function loadMaterialsTab() {
    // Determine student's class (using a default for now if not set)
    const student = UserDB.findStudent(currentUser.username);
    const classSection = student.classSection || 'JEE'; // Fallback

    allMaterials = MaterialsDB.getByClass(classSection);
    renderMaterials();
}

window.filterMaterials = function (subject) {
    currentMatFilter = subject;
    document.querySelectorAll('.mat-filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.textContent === subject || (subject === 'all' && btn.textContent === 'All'));
    });
    renderMaterials();
};

function renderMaterials() {
    const grid = document.getElementById('materialsGrid');
    const empty = document.getElementById('materialsEmpty');
    if (!grid) return;

    const filtered = currentMatFilter === 'all'
        ? allMaterials
        : allMaterials.filter(m => m.subject === currentMatFilter);

    if (!filtered.length) {
        grid.classList.add('hidden');
        empty.classList.remove('hidden');
        return;
    }

    grid.classList.remove('hidden');
    empty.classList.add('hidden');

    grid.innerHTML = filtered.map(m => {
        const typeIcon = m.type === 'file' ? '📎' : m.type === 'video' ? '🎥' : m.type === 'image' ? '🖼️' : '🔗';
        const date = new Date(m.uploadedAt).toLocaleDateString();

        return `
            <div class="card material-card" style="padding:0; overflow:hidden; display:flex; flex-direction:column; border:1px solid var(--border);">
                <div class="mat-card-header" style="background:var(--surface-alt); padding:20px; text-align:center; position:relative;">
                    <div style="font-size:3rem;">${typeIcon}</div>
                    <span class="badge" style="position:absolute; top:10px; right:10px; background:var(--primary-light); color:var(--primary-dark); font-size:0.7rem;">${escHtml(m.subject)}</span>
                </div>
                <div class="mat-card-body" style="padding:15px; flex:1;">
                    <h4 style="margin-bottom:5px; font-size:1rem;">${escHtml(m.title)}</h4>
                    <p style="font-size:0.8rem; color:var(--text-muted); margin-bottom:10px;">${escHtml(m.description || 'No description.')}</p>
                    <div style="font-size:0.75rem; color:var(--text-faint);">
                        By ${escHtml(m.teacherName)} • ${date}
                    </div>
                </div>
                <div class="mat-card-footer" style="padding:10px 15px; background:var(--surface); border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center;">
                    <button class="btn btn-primary btn-sm full-w" onclick="openMaterial('${m.id}')">${getMatActionText(m.type)}</button>
                </div>
            </div>
        `;
    }).join('');
}

function getMatActionText(type) {
    if (type === 'file') return 'Download / View';
    if (type === 'video') return 'Watch Video';
    if (type === 'image') return 'View Image';
    return 'Open Link';
}

window.openMaterial = function (id) {
    const m = allMaterials.find(x => x.id === id);
    if (!m) return;

    if (m.type === 'file' || m.type === 'image') {
        const win = window.open();
        win.document.write(`<iframe src="${m.url}" frameborder="0" style="border:0; top:0px; left:0px; bottom:0px; right:0px; width:100%; height:100%;" allowfullscreen></iframe>`);
        win.document.title = m.title;
    } else {
        window.open(m.url, '_blank');
    }
};
// ─── Complaint Box Logic ─────────────────────────
function loadComplaintsTab() {
    const student = UserDB.getCurrentUser();
    if (!student) return;

    // Prefill Exam/Class from student profile
    const compClassInput = document.getElementById('compClass');
    if (compClassInput) {
        compClassInput.value = student.classSection || 'JEE';
    }

    // Initialize Track Button
    const trackBtn = document.getElementById('trackBtn');
    if (trackBtn) {
        trackBtn.onclick = trackComplaint;
    }

    // Initialize Submit Form
    const compForm = document.getElementById('complaintForm');
    if (compForm) {
        compForm.onsubmit = async (e) => {
            e.preventDefault();
            const category = document.getElementById('compCategory').value;
            const title = document.getElementById('compTitle').value;
            const description = document.getElementById('compDesc').value;
            const classSection = document.getElementById('compClass').value;

            const code = await ComplaintsDB.add({
                category,
                title,
                description,
                classSection
            });

            // Show success
            document.getElementById('complaintForm').classList.add('hidden');
            document.getElementById('compSuccess').classList.remove('hidden');
            document.getElementById('compCodeDisplay').innerText = code;
        };
    }
}

async function trackComplaint() {
    const code = document.getElementById('trackCodeInput').value.trim();
    const resultDiv = document.getElementById('trackResult');

    if (!code) return;

    const complaint = ComplaintsDB.findByCode(code);
    resultDiv.classList.remove('hidden');

    if (!complaint) {
        resultDiv.innerHTML = `
            <div style="color: var(--danger); text-align: center;">
                <strong>Invalid Code</strong>
                <p style="font-size: 0.85rem; margin-top: 5px;">No complaint found with code "${code}".</p>
            </div>
        `;
        return;
    }

    const statusColors = {
        'Pending': 'var(--text-muted)',
        'In Progress': 'var(--secondary)',
        'Resolved': 'var(--success)'
    };

    resultDiv.innerHTML = `
        <div style="margin-bottom: 15px;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 10px;">
                <span style="font-weight: 700; color: var(--primary);">${complaint.complaintCode}</span>
                <span style="color: ${statusColors[complaint.status] || 'var(--text)'}; font-weight: 600;">● ${complaint.status}</span>
            </div>
            <h4 style="margin-bottom: 5px;">${complaint.title}</h4>
            <p style="font-size: 0.85rem; color: var(--text-muted);">${complaint.description}</p>
        </div>
        <div style="border-top: 1px solid var(--border); padding-top: 15px;">
            <strong style="display: block; margin-bottom: 5px; font-size: 0.85rem;">Teacher's Response:</strong>
            <p style="font-style: italic; font-size: 0.9rem; color: var(--primary);">
                ${complaint.teacherResponse || "No response yet. We are looking into this."}
            </p>
        </div>
    `;
}

/* ==========================================================
   Announcements (Student View)
   ========================================================== */
function loadStudentAnnouncements() {
    const container = document.getElementById('studentAnnouncementsList');
    const emptyState = document.getElementById('stuAnnEmptyState');
    if (!container) return;

    // Filter announcements visible to students ONLY or BOTH
    let announcements = AnnouncementsDB.getAll().filter(a =>
        a.audience === 'Students Only' || a.audience === 'Both'
    );

    if (announcements.length === 0) {
        container.innerHTML = '';
        emptyState.classList.remove('hidden');
        return;
    }

    emptyState.classList.add('hidden');

    // Sort: pinned first, then by createdAt/date descending
    announcements.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const ad = new Date(a.createdAt || a.date || 0);
        const bd = new Date(b.createdAt || b.date || 0);
        return bd - ad;
    });

    container.innerHTML = announcements.map(ann => {
        const rawDate = ann.createdAt || ann.date;
        const localeDate = rawDate ? new Date(rawDate).toLocaleString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        }) : '';

        let audienceBadge = '';
        if (ann.audience === 'Students Only') {
            audienceBadge = `<span class="audience-badge students">🎓 Students</span>`;
        } else {
            audienceBadge = `<span class="audience-badge both">👥 Both</span>`;
        }

        return `
            <div class="announcement-card ${ann.pinned ? 'pinned' : ''}">
                <div class="announcement-header">
                <div class="announcement-title">
                    📢 ${escHtml(ann.title)} ${ann.pinned ? '<span class="pinned-badge">📌 Pinned</span>' : ''}
                </div>
                </div>
                <div class="announcement-message">${escHtml(ann.message)}</div>
                <div class="announcement-footer">
                <div>📅 ${localeDate}</div>
                <div class="announcement-badges">
                    ${audienceBadge}
                </div>
                </div>
            </div>
        `;
    }).join('');
}
