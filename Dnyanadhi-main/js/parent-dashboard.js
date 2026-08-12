/* ================================================
   Dnyanadhi Institute – Parent Dashboard JS
   ================================================ */

let currentUser = null;
let activeChildUsername = null;
let feesUnsubscribe = null;
let announcementsUnsubscribe = null;

document.addEventListener('DOMContentLoaded', async () => {
    // 1. Sync from Firebase
    await AppSync();

    // Auth guard
    window.currentUser = Session.require('parent', 'login-parent.html');
    if (!window.currentUser) return;
    currentUser = window.currentUser; // Sync local variable

    // 2. Load linked children from permanent DB
    const links = ParentStudentLinksDB.getByParent(currentUser.username);
    currentUser.children = links.map(l => l.studentUsername);

    // Default to first child if available
    if (currentUser.children.length > 0) {
        activeChildUsername = currentUser.children[0];
        // Hide linking section if already has a child (per user request)
        const linkSection = document.getElementById('linkStudentSection');
        if (linkSection) linkSection.style.display = 'none';
    }

    initUI();
    initTabs();
    initSidebar();
    initChildLinking();
    refreshChildData();
    loadProfile();
    initProfileForms();
});

// Helper for escaping HTML
function escHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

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
            el.style.backgroundSize = 'cover';
        } else {
            el.textContent = initial;
            el.style.backgroundImage = 'none';
        }
    });

    document.getElementById('sideUserName').textContent = currentUser.username;
    document.getElementById('topUserName').textContent = displayName;

    document.getElementById('logoutBtn').addEventListener('click', handleLogout);
}

function refreshChildData() {
    updateChildSelector();
    updateNameDisplays();
    loadOverview();
    loadResults();
    loadAnalysis();
    loadFees();
    loadAttendanceTab();

    // Sync child for wellbeing tracking
    if (activeChildUsername && window.currentUser) {
        window.currentUser.childUsername = activeChildUsername;
        Session.set(window.currentUser);
    }

    // Re-render wellbeing if it's the active tab
    const wbTab = document.getElementById('tab-wellbeing');
    if (wbTab && wbTab.classList.contains('active') && typeof WellbeingTracker !== 'undefined') {
        WellbeingTracker.renderTab();
    }
}

function updateNameDisplays() {
    const name = activeChildUsername ? getDisplayName(activeChildUsername) : "No Student Linked";
    document.querySelectorAll('.active-student-name').forEach(el => {
        el.textContent = name;
    });
}

function updateChildSelector() {
    const selector = document.getElementById('activeChildSelector');
    if (!selector) return;

    if (!currentUser.children || currentUser.children.length === 0) {
        selector.innerHTML = '<option value="">No students linked</option>';
        selector.disabled = true;
        return;
    }

    selector.disabled = false;
    selector.innerHTML = currentUser.children.map(uname =>
        `<option value="${uname}" ${uname === activeChildUsername ? 'selected' : ''}>${uname}</option>`
    ).join('');

    selector.onchange = (e) => {
        activeChildUsername = e.target.value;
        refreshChildData();
    };
}

function initChildLinking() {
    const form = document.getElementById('linkStudentForm');
    const msg = document.getElementById('linkMsg');
    if (!form) return;

    form.onsubmit = async (e) => {
        e.preventDefault();
        const username = document.getElementById('linkUsername').value.trim();
        msg.classList.add('hidden');

        const student = UserDB.findStudent(username);
        if (!student) {
            msg.textContent = "Student not found. Please check the username.";
            msg.className = "form-msg error";
            msg.classList.remove('hidden');
            return;
        }

        if (currentUser.children && currentUser.children.includes(student.username)) {
            msg.textContent = "This student is already linked to your account.";
            msg.className = "form-msg error";
            msg.classList.remove('hidden');
            return;
        }

        // Update local, storage and PERMANENT DB
        ParentStudentLinksDB.add(currentUser.username, student.username);

        if (!currentUser.children) currentUser.children = [];
        if (!currentUser.children.includes(student.username)) {
            currentUser.children.push(student.username);
        }

        Session.set(currentUser);

        msg.textContent = "Student linked successfully!";
        msg.className = "form-msg success";
        msg.classList.remove('hidden');
        form.reset();

        // Hide linking section now that we have a success
        const linkSection = document.getElementById('linkStudentSection');
        if (linkSection) {
            setTimeout(() => { linkSection.style.display = 'none'; }, 2000);
        }

        activeChildUsername = student.username;
        refreshChildData();
    };
}

// ─── Sidebar toggle (mobile) ──────────────────────
function initSidebar() {
    const sidebar = document.getElementById('sidebar');
    const toggle = document.getElementById('sidebarToggle');
    if (sidebar && toggle) {
        toggle.addEventListener('click', () => {
            sidebar.classList.toggle('open');
        });
    }
}

// ─── Tabs ─────────────────────────────────────────
function initTabs() {
    const titles = { overview: "Overview", results: "Child's Results", attendance: "Attendance", announcements: "Announcements", profile: 'My Profile', wellbeing: 'Digital Wellbeing' };
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', e => {
            e.preventDefault();
            const tab = item.dataset.tab;
            if (!tab) return;

            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));

            item.classList.add('active');
            const targetTab = document.getElementById(`tab-${tab}`);
            if (targetTab) targetTab.classList.add('active');

            const titleEl = document.getElementById('topbarTitle');
            if (titleEl && titles[tab]) titleEl.textContent = titles[tab];

            if (tab === 'attendance') loadAttendanceTab();
            if (tab === 'announcements') loadParentAnnouncements();
            if (tab === 'wellbeing' && typeof WellbeingTracker !== 'undefined') WellbeingTracker.renderTab();

            // Close sidebar on mobile
            const sidebar = document.getElementById('sidebar');
            if (sidebar) sidebar.classList.remove('open');
        });
    });
}

// ─── Results ──────────────────────────────────────
function loadResults() {
    const list = document.getElementById('resultsList');
    if (!activeChildUsername) {
        list.innerHTML = `<div class="empty-state"><div class="empty-icon">🔗</div><p>No student account linked.</p></div>`;
        return;
    }

    const myResults = ResultsDB.getByStudent(activeChildUsername);

    if (!myResults.length) {
        list.innerHTML = `<div class="empty-state"><div class="empty-icon">📈</div><p>Your child hasn't taken any tests yet.</p></div>`;
        return;
    }

    // Sort newest first
    myResults.sort((a, b) => b.date - a.date);

    list.innerHTML = myResults.map(res => {
        const perc = Math.round((res.score / res.total) * 100);
        let color = perc >= 80 ? 'green' : (perc >= 50 ? 'yellow' : 'red');

        return `
      <div class="result-item">
        <div class="ri-details">
          <div class="ri-title">${escHtml(res.testTitle)}</div>
          <div class="ri-meta">Completed on ${formatDate(res.date)}</div>
        </div>
        <div class="ri-score ${color}">${res.score}/${res.total} <span>(${perc}%)</span></div>
      </div>
    `;
    }).join('');
}

// ─── Overview ─────────────────────────────────────
function loadOverview() {
    if (!activeChildUsername) {
        document.getElementById('statTestsTaken').textContent = '0';
        document.getElementById('statAvgScore').textContent = '0%';
        document.getElementById('statUsageTime').textContent = '0m';
        return;
    }
    const myResults = ResultsDB.getByStudent(activeChildUsername);

    document.getElementById('statTestsTaken').textContent = myResults.length;

    let avg = 0;
    if (myResults.length > 0) {
        const totalPerc = myResults.reduce((sum, res) => sum + (res.score / res.total), 0);
        avg = Math.round((totalPerc / myResults.length) * 100);
    }
    document.getElementById('statAvgScore').textContent = avg + '%';

    const s = UserDB.findStudent(activeChildUsername);
    if (s) {
        document.getElementById('statUsageTime').textContent = (s.totalUsageTime || 0) + 'm';
    }
}

// ─── Detailed Analysis ────────────────────────────
function loadAnalysis() {
    const container = document.getElementById('analysisSection');
    if (!container) return;

    if (!activeChildUsername) {
        container.innerHTML = '';
        return;
    }

    const results = ResultsDB.getByStudent(activeChildUsername);
    if (!results.length) {
        container.innerHTML = '<div class="card" style="grid-column: 1/-1; padding:20px; text-align:center; color:var(--text-faint);">No data available for analysis yet.</div>';
        return;
    }

    // Calculate subject performance
    const subjects = {};
    results.forEach(r => {
        const sub = r.subject || 'General';
        if (!subjects[sub]) subjects[sub] = { score: 0, total: 0, count: 0 };
        subjects[sub].score += r.score;
        subjects[sub].total += r.total;
        subjects[sub].count++;
    });

    container.innerHTML = Object.entries(subjects).map(([name, data]) => {
        const perc = Math.round((data.score / data.total) * 100);
        let color = perc >= 80 ? 'var(--success)' : (perc >= 50 ? 'var(--warning)' : 'var(--error)');

        return `
            <div class="card" style="padding:20px; border-left:4px solid ${color};">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <span style="font-weight:800; font-size:0.9rem;">${name}</span>
                    <span style="font-weight:900; color:${color}; font-size:1.1rem;">${perc}%</span>
                </div>
                <div style="background:var(--surface2); height:8px; border-radius:4px; overflow:hidden;">
                    <div style="background:${color}; width:${perc}%; height:100%;"></div>
                </div>
                <div style="margin-top:10px; font-size:0.75rem; color:var(--text-faint);">
                    Based on ${data.count} tests taken
                </div>
            </div>
        `;
    }).join('');
}

// ─── Fees ─────────────────────────────────────────
function loadFees() {
    const totalEl = document.getElementById('feeTotal');
    const paidEl = document.getElementById('feePaid');
    const pendEl = document.getElementById('feePending');
    if (!totalEl) return;

    if (!activeChildUsername) {
        totalEl.textContent = '₹0';
        paidEl.textContent = '₹0';
        pendEl.textContent = '₹0';
        return;
    }

    // Tear down any previous listener when switching children
    if (typeof feesUnsubscribe === 'function') {
        feesUnsubscribe();
        feesUnsubscribe = null;
    }

    const student = UserDB.findStudent(activeChildUsername);
    const uid = (student && (student.uid || student.username)) || activeChildUsername;

    function updateFeeUI(data) {
        const fee = data || { totalFee: 0, paidAmount: 0, remainingAmount: 0 };
        const total = Number(fee.totalFee || 0);
        const paid = Number(fee.paidAmount || 0);
        const remaining = fee.remainingAmount != null
            ? Number(fee.remainingAmount)
            : (total - paid);

        totalEl.textContent = `₹${total.toLocaleString('en-IN')}`;
        paidEl.textContent = `₹${paid.toLocaleString('en-IN')}`;
        pendEl.textContent = `₹${remaining.toLocaleString('en-IN')}`;
    }

    // Initialise from local cache for instant UI
    if (window.FeesDB) {
        const cached = FeesDB.getLocal(uid);
        if (cached) updateFeeUI(cached);
    }

    // Subscribe for real-time updates from Firestore
    if (window.db && window.FeesDB) {
        feesUnsubscribe = FeesDB.subscribe(uid, feeDoc => {
            updateFeeUI(feeDoc || { totalFee: 0, paidAmount: 0, remainingAmount: 0 });
        });
    } else {
        // Fallback to any legacy embedded fees if Firestore not available
        const legacyFees = student?.fees || { total: 0, paid: 0, pending: 0 };
        updateFeeUI({
            totalFee: legacyFees.total,
            paidAmount: legacyFees.paid,
            remainingAmount: legacyFees.pending
        });
    }
}

// ─── Profile ────────────────────────────────────────
function loadProfile() {
    const pUsername = document.getElementById('profileUsername');
    if (pUsername) pUsername.textContent = currentUser.username;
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
                UserDB.updateParent(currentUser.username, { profilePic: base64 });
                currentUser.profilePic = base64;
                Session.set(currentUser);
                initUI();
            };
            reader.readAsDataURL(file);
        });
    }

    const nameInput = document.getElementById('newNameInput');
    const preview = document.getElementById('usernamePreview');
    const changeUserForm = document.getElementById('changeUsernameForm');
    const userMsg = document.getElementById('usernameMsg');

    if (nameInput && preview) {
        nameInput.addEventListener('input', () => {
            const val = nameInput.value.trim();
            preview.textContent = val ? `Your new username will be: ${val}@Dnyanadhi` : '';
        });
    }

    if (changeUserForm) {
        changeUserForm.addEventListener('submit', e => {
            e.preventDefault();
            const newName = nameInput.value.trim();
            const pass = document.getElementById('confirmPassForUsername').value;

            userMsg.classList.add('hidden');
            userMsg.className = 'form-msg';

            if (!newName) return;
            const parent = UserDB.findParent(currentUser.username);

            if (parent.password !== pass) {
                userMsg.textContent = 'Incorrect password.';
                userMsg.classList.add('error');
                userMsg.classList.remove('hidden');
                return;
            }

            const newUsername = nameToUsername(newName);
            if (newUsername.toLowerCase() === currentUser.username.toLowerCase()) {
                userMsg.textContent = 'Name is the same as current.';
                userMsg.classList.add('error');
                userMsg.classList.remove('hidden');
                return;
            }

            if (UserDB.findParent(newUsername) || UserDB.findStudent(newUsername) || UserDB.findTeacher(newUsername)) {
                userMsg.textContent = 'Username is already taken.';
                userMsg.classList.add('error');
                userMsg.classList.remove('hidden');
                return;
            }

            // Update user
            UserDB.updateParent(currentUser.username, { username: newUsername, fullName: newName });
            currentUser.username = newUsername;
            currentUser.fullName = newName;
            Session.set(currentUser);

            userMsg.textContent = 'Username updated successfully!';
            userMsg.classList.add('success');
            userMsg.classList.remove('hidden');

            changeUserForm.reset();
            preview.textContent = '';
            initUI();
            loadProfile();
        });
    }

    const changePassForm = document.getElementById('changePasswordForm');
    const passMsg = document.getElementById('passwordMsg');

    if (changePassForm) {
        changePassForm.addEventListener('submit', e => {
            e.preventDefault();
            const curr = document.getElementById('currentPass').value;
            const newp = document.getElementById('newPass').value;
            const conf = document.getElementById('confirmNewPass').value;

            passMsg.classList.add('hidden');
            passMsg.className = 'form-msg';

            const parent = UserDB.findParent(currentUser.username);
            if (parent.password !== curr) {
                passMsg.textContent = 'Current password incorrect.';
                passMsg.classList.add('error');
                passMsg.classList.remove('hidden');
                return;
            }

            if (newp.length < 6) {
                passMsg.textContent = 'New password must be at least 6 chars.';
                passMsg.classList.add('error');
                passMsg.classList.remove('hidden');
                return;
            }

            if (newp !== conf) {
                passMsg.textContent = 'New passwords do not match.';
                passMsg.classList.add('error');
                passMsg.classList.remove('hidden');
                return;
            }

            UserDB.updateParent(currentUser.username, { password: newp });
            passMsg.textContent = 'Password updated successfully!';
            passMsg.classList.add('success');
            passMsg.classList.remove('hidden');
            changePassForm.reset();
        });
    }
}

// ─── Attendance Logic ─────────────────────────────
function loadAttendanceTab() {
    if (!activeChildUsername) {
        const percEl = document.getElementById('attPerc');
        const presEl = document.getElementById('attPresent');
        const tabEl = document.getElementById('parentAttTable');
        if (percEl) percEl.textContent = '0%';
        if (presEl) presEl.textContent = '0';
        if (tabEl) tabEl.innerHTML = '<tr><td colspan="2" style="text-align:center; padding:20px;">No student linked.</td></tr>';
        return;
    }

    const records = AttendanceDB.getByStudent(activeChildUsername);
    const tbody = document.getElementById('parentAttTable');
    if (!tbody) return;

    // Stats
    const total = records.length;
    const present = records.filter(r => r.status === 'Present' || r.status === 'Late').length;
    const perc = total > 0 ? Math.round((present / total) * 100) : 0;

    const percEl = document.getElementById('attPerc');
    const presEl = document.getElementById('attPresent');
    if (percEl) percEl.textContent = `${perc}%`;
    if (presEl) presEl.textContent = present;

    if (!total) {
        tbody.innerHTML = '<tr><td colspan="2" style="text-align:center; padding:20px;">No records found for this student.</td></tr>';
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

/* ==========================================================
   Announcements (Parent View)
   ========================================================== */
function loadParentAnnouncements() {
    const container = document.getElementById('parentAnnouncementsList');
    const emptyState = document.getElementById('parentAnnEmptyState');
    if (!container) return;

    // Filter announcements visible to parents ONLY or BOTH
    let announcements = AnnouncementsDB.getAll().filter(a =>
        a.audience === 'Parents Only' || a.audience === 'Both'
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
        if (ann.audience === 'Parents Only') {
            audienceBadge = `<span class="audience-badge parents">👨‍👩‍👧 Parents</span>`;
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

// Ensure realtime announcements for parents once DOM is ready and AppSync has run
document.addEventListener('DOMContentLoaded', () => {
    if (window.db && window.AnnouncementsDB && !announcementsUnsubscribe) {
        announcementsUnsubscribe = AnnouncementsDB.subscribeAll(() => {
            loadParentAnnouncements();
        });
    }
});
