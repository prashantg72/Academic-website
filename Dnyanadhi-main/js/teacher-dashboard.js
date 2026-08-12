/* ================================================
   Dnyanadhi Institute – Teacher Dashboard JS
   ================================================ */

let currentUser = null;
let questionCount = 0;
let pendingDeleteId = null;
let feesUnsubscribe = null;
let announcementsUnsubscribe = null;

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Sync from Firebase
  await AppSync();

  currentUser = Session.require('teacher', 'login-teacher.html');
  if (!currentUser) return;

  initUI();
  initTabs();
  initSidebar();
  loadMyTests();
  loadMyPractice();
  loadProfile();
  loadOverview();
  initCreateTest();
  initAddPractice();
  initProfileForms();
  initDeleteModal();
  initMaterialsTab();

  // Refresh online students periodically
  setInterval(loadOverview, 60000);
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

// ─── Sidebar toggle ───────────────────────────────
function initSidebar() {
  const sidebar = document.getElementById('sidebar');
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    sidebar.classList.toggle('open');
  });
}

// ─── Tabs ─────────────────────────────────────────
function initTabs() {
  const titles = {
    'overview': 'Overview',
    'create-test': 'Create Test',
    'my-tests': 'My Tests',
    'add-practice': 'Practice Questions',
    'attendance': 'Attendance Management',
    'materials': 'Study Materials',
    'complaints': 'Student Complaints',
    'wellbeing': 'Digital Wellbeing',
    'profile': 'My Profile'
  };
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      const tab = item.dataset.tab;
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
      item.classList.add('active');
      document.getElementById(`tab-${tab}`).classList.add('active');
      document.getElementById('topbarTitle').textContent = titles[tab] || '';
      document.getElementById('sidebar').classList.remove('open');

      if (tab === 'my-tests') loadMyTests();
      if (tab === 'add-practice') loadMyPractice();
      if (tab === 'attendance') initAttendanceTab();
      if (tab === 'materials') loadMaterialsHistory();
      if (tab === 'complaints') loadTeacherComplaints();
      if (tab === 'students') loadLiveMonitor();
      if (tab === 'announcements') loadTeacherAnnouncements();
      if (tab === 'wellbeing' && typeof WellbeingTracker !== 'undefined') WellbeingTracker.renderTab();
      if (tab === 'fees') loadFeesTab();
    });
  });
}

// ─── Overview ─────────────────────────────────────
function loadOverview() {
  // Stat: Total Tests Created
  const allTests = TestsDB.getAll();
  const myTests = allTests.filter(t => t.teacherId === currentUser.username);
  const statEl = document.getElementById('statTotalTests');
  if (statEl) statEl.textContent = myTests.length;

  // Online Students Table
  const tbody = document.getElementById('onlineStudentsTable');
  if (!tbody) return;

  const allStudents = UserDB.getStudents() || [];
  const now = Date.now();
  // Sort so recently active are first
  allStudents.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));

  if (allStudents.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text-muted);">No students registered.</td></tr>`;
    return;
  }

  let rows = '';
  for (const student of allStudents) {
    const lastActive = student.lastActive || 0;
    const msSinceActive = now - lastActive;
    const isOnline = msSinceActive < 120000; // Active in last 2 minutes
    const statusHtml = isOnline
      ? `<span style="color:var(--success); font-weight:600;">● Online</span>`
      : `<span style="color:var(--text-muted);">○ Offline</span>`;

    const usageMin = student.totalUsageTime || 0;

    let lastActiveText = "Never";
    if (lastActive > 0) {
      const d = new Date(lastActive);
      lastActiveText = d.toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
    }

    rows += `
      <tr style="border-bottom: 1px solid var(--border);">
        <td style="padding: 12px; font-weight: 600; color: var(--primary-dark);">${getDisplayName(student.username)}</td>
        <td style="padding: 12px;">${student.course || 'N/A'}</td>
        <td style="padding: 12px;">${statusHtml}</td>
        <td style="padding: 12px; color: var(--text-muted); font-size: 0.85rem;">${lastActiveText}</td>
      </tr>
    `;
  }
  tbody.innerHTML = rows;
}

// ─── Live Monitor ─────────────────────────────────
let liveMonitorInterval = null;

function loadLiveMonitor() {
  renderLiveMonitor();
  if (liveMonitorInterval) clearInterval(liveMonitorInterval);
  liveMonitorInterval = setInterval(renderLiveMonitor, 10000);

  // Bind inputs
  const searchInput = document.getElementById('liveSearchInput');
  const courseFilter = document.getElementById('liveCourseFilter');

  if (searchInput) {
    searchInput.oninput = () => renderLiveMonitor();
  }
  if (courseFilter) {
    courseFilter.onchange = () => renderLiveMonitor();
  }
}

function renderLiveMonitor() {
  const container = document.getElementById('liveStudentGrid');
  const emptyState = document.getElementById('liveEmptyState');
  if (!container) return; // Not on the tab

  const students = UserDB.getStudents() || [];
  const query = (document.getElementById('liveSearchInput')?.value || '').toLowerCase();
  const filter = document.getElementById('liveCourseFilter')?.value || 'All';

  let onlineCount = 0;
  let jeeCount = 0;
  let neetCount = 0;
  let cetCount = 0;

  const now = Date.now();
  const cardsHtml = students.map(student => {
    // Determine course counts
    const course = student.course || 'Unknown';
    if (course === 'JEE') jeeCount++;
    else if (course === 'NEET') neetCount++;
    else if (course === 'MHT-CET') cetCount++;

    // Determine status
    let statusData = Store.get('status_' + student.username) || { online: false, lastSeen: student.lastActive || 0 };
    // Fallback: If status update missed but lastActive is very recent (e.g. within 2 mins)
    if (now - statusData.lastSeen < 120000) {
      statusData.online = true;
    }

    if (statusData.online) onlineCount++;

    return { student, course, statusData };
  })
    .filter(item => {
      const matchesSearch = getDisplayName(item.student.username).toLowerCase().includes(query);
      const matchesCourse = filter === 'All' || item.course === filter;
      return matchesSearch && matchesCourse;
    })
    .map(item => {
      const { student, course, statusData } = item;

      let courseBadgeClass = 'badge-primary';
      if (course === 'NEET') courseBadgeClass = 'badge-success';
      if (course === 'MHT-CET') courseBadgeClass = 'badge-warning';

      let statusDisplay = '';
      if (statusData.online) {
        statusDisplay = `<span style="color:#16a34a; font-weight:700; display:flex; align-items:center; gap:6px;">
                         <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#16a34a;"></span>
                         Online Now
                       </span>`;
      } else {
        let timeText = 'Never';
        if (statusData.lastSeen > 0) {
          timeText = new Date(statusData.lastSeen).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit' });
          // Check if today
          const isToday = new Date(statusData.lastSeen).toDateString() === new Date().toDateString();
          if (isToday) timeText = `Today, ${timeText}`;
          else timeText = new Date(statusData.lastSeen).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        }
        statusDisplay = `<span style="color:#a8a29e; font-weight:600; display:flex; align-items:center; gap:6px;">
                         <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#d6d3d1;"></span>
                         Last seen: ${timeText}
                       </span>`;
      }

      // Time came online today... checking local storage for login time? 
      // We can just use lastSeen if offline, or "Active" if online.

      return `
      <div class="card" style="padding:16px; border-left:4px solid ${statusData.online ? '#16a34a' : '#d6d3d1'};">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px;">
          <h3 style="font-size:1.1rem; margin:0; color:var(--primary-dark);">${getDisplayName(student.username)}</h3>
        </div>
        <div style="margin-bottom:12px;">
          <span class="badge ${courseBadgeClass}" style="font-size:0.75rem;">${course}</span>
        </div>
        <div style="font-size:0.9rem;">
          ${statusDisplay}
        </div>
      </div>
    `;
    });

  // Update Summaries
  const elOnline = document.getElementById('liveOnlineCount');
  const elTotal = document.getElementById('liveTotalCount');
  const elJee = document.getElementById('liveJeeCount');
  const elNeet = document.getElementById('liveNeetCount');
  const elCet = document.getElementById('liveCetCount');

  if (elOnline) elOnline.textContent = onlineCount;
  if (elTotal) elTotal.textContent = students.length;
  if (elJee) elJee.textContent = jeeCount;
  if (elNeet) elNeet.textContent = neetCount;
  if (elCet) elCet.textContent = cetCount;

  if (cardsHtml.length > 0) {
    container.innerHTML = cardsHtml.join('');
    emptyState.classList.add('hidden');
  } else {
    container.innerHTML = '';
    emptyState.classList.remove('hidden');
  }
}


// ─── Create Test ──────────────────────────────────
function initCreateTest() {
  document.getElementById('addQuestionBtn').addEventListener('click', addQuestionBlock);
  document.getElementById('publishTestBtn').addEventListener('click', publishTest);

  // Add one question by default
  addQuestionBlock();
}

function addQuestionBlock() {
  questionCount++;
  const qi = questionCount;
  const container = document.getElementById('questionsList');

  const qDiv = document.createElement('div');
  qDiv.className = 'q-item';
  qDiv.id = `qitem-${qi}`;
  qDiv.innerHTML = `
    <div class="q-item-header">
      <span class="q-num">Question ${qi}</span>
      <button class="q-remove" onclick="removeQuestion(${qi})">Remove</button>
    </div>
    <div class="q-form">
      <div class="form-group">
        <label>Question text</label>
        <div class="input-wrap" style="margin-top:4px;">
          <textarea id="qtext-${qi}" rows="2" placeholder="Enter question…" style="padding-left:14px;"></textarea>
        </div>
      </div>
      <div class="form-group" style="margin-top:10px;">
        <label>Question Image (Optional)</label>
        <div style="display:flex; gap:10px; align-items:center; margin-top:5px;">
           <label for="qimg-${qi}" class="btn btn-outline btn-sm" style="cursor:pointer; font-size:0.8rem;">Upload/Camera</label>
           <input type="file" id="qimg-${qi}" accept="image/*" capture="environment" style="display:none;" onchange="handleQuestionImage(event, ${qi})" />
           <div id="qpreview-${qi}" style="width:50px; height:50px; border:1px solid var(--border); border-radius:4px; display:none; background-size:contain; background-repeat:no-repeat; background-position:center;"></div>
        </div>
        <input type="hidden" id="qimg-data-${qi}" />
      </div>
      <div class="options-builder">
        <label style="font-size:0.78rem;color:var(--text-faint);font-weight:500;">Answer options (select the correct one)</label>
        ${['A', 'B', 'C', 'D'].map((letter, oi) => `
          <div class="option-row">
            <input type="radio" name="correct-${qi}" value="${oi}" id="r${qi}opt${oi}"/>
            <label for="r${qi}opt${oi}" class="opt-label">${letter}</label>
            <input type="text" id="qopt-${qi}-${oi}" placeholder="Option ${letter}" class="opt-input"/>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  container.appendChild(qDiv);
}

function removeQuestion(qi) {
  const el = document.getElementById(`qitem-${qi}`);
  if (el) el.remove();
}

async function publishTest() {
  const title = document.getElementById('testTitle').value.trim();
  const subject = document.getElementById('testSubject').value;
  const duration = parseInt(document.getElementById('testDuration').value);
  const desc = document.getElementById('testDesc').value.trim();
  const startTime = document.getElementById('testStartTime').value;
  const endTime = document.getElementById('testEndTime').value;
  const offlineReq = document.getElementById('testOfflineReq').checked;
  const msg = document.getElementById('createTestMsg');

  if (!title) { showMsg(msg, 'error', 'Please enter a test title.'); return; }
  if (!subject) { showMsg(msg, 'error', 'Please select a subject.'); return; }
  if (isNaN(duration) || duration <= 0) { showMsg(msg, 'error', 'Please enter a valid duration.'); return; }

  const qItems = document.querySelectorAll('.q-item');
  if (!qItems.length) { showMsg(msg, 'error', 'Please add at least one question.'); return; }

  const questions = [];
  let valid = true;

  qItems.forEach(item => {
    const qi = item.id.replace('qitem-', '');
    const text = document.getElementById(`qtext-${qi}`).value.trim();
    const imgUrl = document.getElementById(`qimg-data-${qi}`)?.value || '';
    const opts = [0, 1, 2, 3].map(oi => (document.getElementById(`qopt-${qi}-${oi}`)?.value.trim()) || '');
    const correctRadio = item.querySelector(`input[name="correct-${qi}"]:checked`);

    if (!text) { showMsg(msg, 'error', 'All questions must have text.'); valid = false; return; }
    if (opts.some(o => !o)) { showMsg(msg, 'error', 'All answer options must be filled in.'); valid = false; return; }
    if (!correctRadio) { showMsg(msg, 'error', 'Please mark the correct answer for every question.'); valid = false; return; }

    questions.push({ text, imageUrl: imgUrl, options: opts, correct: parseInt(correctRadio.value) });
  });

  if (!valid) return;

  const test = {
    id: generateId(),
    title,
    subject,
    duration,
    description: desc,
    startTime,
    endTime,
    offlineReq,
    questions,
    createdBy: currentUser.username,
    createdAt: Date.now()
  };

  try {
    await TestsDB.add(test);
    showMsg(msg, 'success', `✅ Test "${title}" published successfully!`);

    // Reset form
    document.getElementById('testTitle').value = '';
    document.getElementById('testSubject').value = '';
    document.getElementById('testDuration').value = '30';
    document.getElementById('testDesc').value = '';
    document.getElementById('questionsList').innerHTML = '';
    questionCount = 0;
    addQuestionBlock();
  } catch (error) {
    showMsg(msg, 'error', 'Failed to publish test. Please try again.');
    console.error(error);
  }
}

// ─── My Tests ─────────────────────────────────────
function loadMyTests() {
  const tests = TestsDB.getByTeacher(currentUser.username);
  const grid = document.getElementById('myTestsGrid');

  if (!tests.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-icon">📋</div><p>You haven\'t created any tests yet.</p></div>';
    return;
  }

  grid.innerHTML = tests.map(test => `
    <div class="test-card">
      <div class="tc-header">
        <div class="tc-title">${escHtml(test.title)}</div>
        <span class="tc-subject-badge">${escHtml(test.subject)}</span>
      </div>
      <div class="tc-meta">
        <div class="tc-meta-item">🕑 ${test.duration} min</div>
        <div class="tc-meta-item">❓ ${test.questions.length} Questions</div>
        <div class="tc-meta-item">📅 ${formatDate(test.createdAt)}</div>
      </div>
      ${test.description ? `<div class="tc-desc">${escHtml(test.description)}</div>` : ''}
      <div class="tc-teacher-actions">
        <button class="btn btn-danger btn-sm" onclick="confirmDelete('${test.id}')">🗑 Delete</button>
      </div>
    </div>
  `).join('');
}

// ─── Delete Modal ─────────────────────────────────
function initDeleteModal() {
  document.getElementById('cancelDelete').addEventListener('click', () => closeModal('deleteModal'));
  document.getElementById('confirmDelete').addEventListener('click', () => {
    if (pendingDeleteId) {
      TestsDB.deleteById(pendingDeleteId);
      pendingDeleteId = null;
      closeModal('deleteModal');
      loadMyTests();
    }
  });
}

function confirmDelete(testId) {
  pendingDeleteId = testId;
  openModal('deleteModal');
}

// ─── Add Practice Questions ───────────────────────
function initAddPractice() {
  document.getElementById('savePracticeBtn').addEventListener('click', savePracticeQuestion);
}

function savePracticeQuestion() {
  const question = document.getElementById('pQuestion').value.trim();
  const subject = document.getElementById('pSubject').value;
  const difficulty = document.getElementById('pDifficulty').value;
  const opts = [0, 1, 2, 3].map(i => document.getElementById(`opt${i}`).value.trim());
  const correctRad = document.querySelector('input[name="correctOpt"]:checked');
  const msg = document.getElementById('practiceMsg');

  if (!question) { showMsg(msg, 'error', 'Please enter the question text.'); return; }
  if (!subject) { showMsg(msg, 'error', 'Please select a subject.'); return; }
  if (!difficulty) { showMsg(msg, 'error', 'Please select a difficulty level.'); return; }
  if (opts.some(o => !o)) { showMsg(msg, 'error', 'Please fill in all four answer options.'); return; }
  if (!correctRad) { showMsg(msg, 'error', 'Please mark the correct answer.'); return; }

  PracticeDB.add({
    id: generateId(), question, subject, difficulty,
    options: opts, correct: parseInt(correctRad.value),
    createdBy: currentUser.username
  });

  showMsg(msg, 'success', 'Question added to practice bank!');

  // Reset
  document.getElementById('pQuestion').value = '';
  document.getElementById('pSubject').value = '';
  document.getElementById('pDifficulty').value = '';
  [0, 1, 2, 3].forEach(i => document.getElementById(`opt${i}`).value = '');
  const checked = document.querySelector('input[name="correctOpt"]:checked');
  if (checked) checked.checked = false;

  loadMyPractice();
}

function loadMyPractice() {
  const qs = PracticeDB.getByTeacher(currentUser.username);
  const list = document.getElementById('myPracticeList');

  if (!qs.length) {
    list.innerHTML = '<div class="empty-state" style="padding:30px 0;"><div class="empty-icon">📚</div><p>No questions added yet.</p></div>';
    return;
  }

  list.innerHTML = qs.map(q => `
    <div class="pq-card">
      <button class="pq-delete" onclick="deletePracticeQ('${q.id}')">Delete</button>
      <div class="pq-meta">
        <span class="pq-tag subject">${escHtml(q.subject)}</span>
        <span class="pq-tag ${q.difficulty.toLowerCase()}">${escHtml(q.difficulty)}</span>
      </div>
      <div class="pq-question">${escHtml(q.question)}</div>
      <div class="pq-options" style="pointer-events:none;">
        ${q.options.map((opt, oi) => `
          <div class="pq-option ${oi === q.correct ? 'correct' : ''}">
            <span class="opt-letter">${['A', 'B', 'C', 'D'][oi]}</span>
            ${escHtml(opt)}
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function deletePracticeQ(id) {
  PracticeDB.deleteById(id);
  loadMyPractice();
}

// ─── Fees (Teacher View) ───────────────────────────
function loadFeesTab() {
  const searchInput = document.getElementById('feeSearchInput');
  if (searchInput && !searchInput._feesBound) {
    searchInput.addEventListener('input', renderTeacherFeesTable);
    searchInput._feesBound = true;
  }

  // Set up a single collection-level listener for real-time fee updates
  if (!feesUnsubscribe && window.db && window.FeesDB) {
    feesUnsubscribe = FeesDB.subscribeAll(() => {
      renderTeacherFeesTable();
    });
  }

  renderTeacherFeesTable();
}

function renderTeacherFeesTable() {
  const tbody = document.getElementById('teacherFeesTable');
  if (!tbody) return;

  const searchVal = (document.getElementById('feeSearchInput')?.value || '').toLowerCase();
  const students = UserDB.getStudents() || [];
  const allFees = Store.get(FeesDB.KEY, {});

  const rows = students
    .filter(s => {
      const displayName = getDisplayName(s.username || '').toLowerCase();
      const uname = (s.username || '').toLowerCase();
      if (!searchVal) return true;
      return displayName.includes(searchVal) || uname.includes(searchVal);
    })
    .map(s => {
      const uid = s.uid || s.username;
      const fee = uid ? (allFees[uid] || null) : null;

      const total = Number(fee?.totalFee || 0);
      const paid = Number(fee?.paidAmount || 0);
      const remaining = fee && fee.remainingAmount != null
        ? Number(fee.remainingAmount)
        : (total - paid);
      const status = fee?.status || 'Not Set';

      return `
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:12px;">
            <div style="font-weight:600;">${escHtml(getDisplayName(s.username))}</div>
            <div style="font-size:0.8rem; color:var(--text-muted);">${escHtml(s.username)}</div>
          </td>
          <td style="padding:12px;">₹${total.toLocaleString('en-IN')}</td>
          <td style="padding:12px; color:var(--success);">₹${paid.toLocaleString('en-IN')}</td>
          <td style="padding:12px; color:var(--error);">₹${remaining.toLocaleString('en-IN')}</td>
          <td style="padding:12px;">${escHtml(status)}</td>
          <td style="padding:12px; font-size:0.85rem; color:var(--text-faint);">
            Real-time from Firestore
          </td>
        </tr>
      `;
    });

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:20px;">No students found.</td></tr>';
  } else {
    tbody.innerHTML = rows.join('');
  }
}

// ─── Profile ────────────────────────────────────────
function loadProfile() {
  const pUsername = document.getElementById('profileUsername');
  if (pUsername) pUsername.textContent = currentUser.username;
  const pSubject = document.getElementById('profileSubject');
  if (pSubject) pSubject.textContent = currentUser.subject || 'All Subjects';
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
        UserDB.updateTeacher(currentUser.username, { profilePic: base64 });
        currentUser.profilePic = base64;
        Session.set(currentUser);
        initUI();
      };
      reader.readAsDataURL(file);
    });
  }

  const newNameInput = document.getElementById('newNameInput');
  const preview = document.getElementById('usernamePreview');
  if (newNameInput) {
    newNameInput.addEventListener('input', () => {
      const v = newNameInput.value.trim();
      preview.textContent = v ? `→ ${nameToUsername(v)}` : '';
    });
  }

  // Change username
  const usernameForm = document.getElementById('changeUsernameForm');
  if (usernameForm) {
    usernameForm.addEventListener('submit', e => {
      e.preventDefault();
      const newName = newNameInput.value.trim();
      const pass = document.getElementById('confirmPassForUsername').value;
      const msg = document.getElementById('usernameMsg');

      const teacher = UserDB.findTeacher(currentUser.username);
      if (!teacher || teacher.password !== pass) {
        showMsg(msg, 'error', 'Incorrect password.'); return;
      }
      if (!newName) { showMsg(msg, 'error', 'Please enter a new name.'); return; }

      const newUsername = nameToUsername(newName);
      if (UserDB.findTeacher(newUsername) && newUsername.toLowerCase() !== currentUser.username.toLowerCase()) {
        showMsg(msg, 'error', 'That username is already taken.'); return;
      }

      UserDB.updateTeacher(currentUser.username, { username: newUsername, fullName: newName });
      currentUser.username = newUsername;
      Session.set(currentUser);

      loadProfile();
      initUI();
      showMsg(msg, 'success', `Username updated to ${newUsername}`);
      usernameForm.reset();
      preview.textContent = '';
    });
  }

  // Change password
  const passForm = document.getElementById('changePasswordForm');
  if (passForm) {
    passForm.addEventListener('submit', e => {
      e.preventDefault();
      const currentPass = document.getElementById('currentPass').value;
      const newPass = document.getElementById('newPass').value;
      const confirmNew = document.getElementById('confirmNewPass').value;
      const msg = document.getElementById('passwordMsg');

      const teacher = UserDB.findTeacher(currentUser.username);
      if (!teacher || teacher.password !== currentPass) {
        showMsg(msg, 'error', 'Current password is incorrect.'); return;
      }
      if (newPass.length < 6) { showMsg(msg, 'error', 'Password must be at least 6 characters.'); return; }
      if (newPass !== confirmNew) { showMsg(msg, 'error', 'Passwords do not match.'); return; }

      UserDB.updateTeacher(currentUser.username, { password: newPass });
      showMsg(msg, 'success', 'Password updated successfully!');
      passForm.reset();
    });
  }
}

// ─── Helpers ──────────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }

function showMsg(el, type, msg) {
  el.textContent = msg;
  el.className = `form-msg ${type}`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 5000);
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Image Helpers ────────────────────────────────
function handleQuestionImage(event, qi) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    const base64 = e.target.result;
    const hiddenInput = document.getElementById(`qimg-data-${qi}`);
    if (hiddenInput) hiddenInput.value = base64;

    const preview = document.getElementById(`qpreview-${qi}`);
    if (preview) {
      preview.style.display = 'block';
      preview.style.backgroundImage = `url(${base64})`;
    }
  };
  reader.readAsDataURL(file);
}
// ─── Attendance Logic ─────────────────────────────
function initAttendanceTab() {
  const dateInput = document.getElementById('attMarkDate');
  if (dateInput) {
    if (!dateInput.value) dateInput.value = new Date().toISOString().split('T')[0];
    dateInput.addEventListener('change', loadMarkTable);
  }

  loadMarkTable();
  loadAttendanceHistory();

  // Populate student filter in history
  const studentFilter = document.getElementById('attHistoryStudent');
  if (studentFilter) {
    const students = UserDB.getStudents();
    studentFilter.innerHTML = '<option value="all">All Students</option>' +
      students.map(s => `<option value="${s.username}">${escHtml(s.fullName)} (${escHtml(s.username)})</option>`).join('');

    studentFilter.addEventListener('change', loadAttendanceHistory);
  }

  document.getElementById('saveBulkAttBtn').onclick = saveBulkAttendance;
}

function switchAttView(view) {
  document.querySelectorAll('.att-sub-view').forEach(v => v.classList.add('hidden'));
  document.querySelectorAll('.tab-sub-nav .btn').forEach(b => b.classList.remove('active'));

  if (view === 'mark') {
    document.getElementById('attViewMark').classList.remove('hidden');
    document.getElementById('btnMarkView').classList.add('active');
  } else {
    document.getElementById('attViewHistory').classList.remove('hidden');
    document.getElementById('btnHistoryView').classList.add('active');
    loadAttendanceHistory();
  }
}
window.switchAttView = switchAttView; // Export to global for onclick

function loadMarkTable() {
  const tbody = document.getElementById('attMarkTable');
  const date = document.getElementById('attMarkDate')?.value;
  if (!tbody || !date) return;

  const students = UserDB.getStudents();
  if (!students.length) {
    tbody.innerHTML = '<tr><td colspan="2" style="text-align:center; padding:20px;">No students found.</td></tr>';
    return;
  }

  const allAttendance = AttendanceDB.getAll();

  tbody.innerHTML = students.map(s => {
    // Check if attendance already exists for this student on this date
    const existing = allAttendance.find(a =>
      a.studentUsername.toLowerCase() === s.username.toLowerCase() &&
      a.date === date
    );
    const status = existing ? existing.status : 'Present'; // Default to Present if new

    return `
      <tr style="border-bottom:1px solid var(--border);">
        <td style="padding:12px;">
          <div style="font-weight:600;">${escHtml(s.fullName)}</div>
          <div style="font-size:0.8rem; color:var(--text-muted);">${escHtml(s.username)}</div>
        </td>
        <td style="padding:12px;">
          <div class="att-marking-radios" style="display:flex; gap:15px;">
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer; color:var(--success); font-weight:500;">
              <input type="radio" name="att-${s.username}" value="Present" ${status === 'Present' ? 'checked' : ''} /> P
            </label>
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer; color:var(--error); font-weight:500;">
              <input type="radio" name="att-${s.username}" value="Absent" ${status === 'Absent' ? 'checked' : ''} /> A
            </label>
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer; color:var(--primary-dark); font-weight:500;">
              <input type="radio" name="att-${s.username}" value="Late" ${status === 'Late' ? 'checked' : ''} /> L
            </label>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function saveBulkAttendance() {
  const date = document.getElementById('attMarkDate').value;
  const msg = document.getElementById('markAttMsg');
  if (!date) { showMsg(msg, 'error', 'Please select a date.'); return; }

  const students = UserDB.getStudents();
  let count = 0;

  students.forEach(s => {
    const radio = document.querySelector(`input[name="att-${s.username}"]:checked`);
    if (radio) {
      AttendanceDB.add({
        studentUsername: s.username,
        status: radio.value,
        date: date,
        markedBy: currentUser.username
      });
      count++;
    }
  });

  showMsg(msg, 'success', `✅ Attendance for ${count} students saved for ${date}.`);
  loadAttendanceHistory();
}

function loadAttendanceHistory() {
  const tbody = document.getElementById('attHistoryTable');
  if (!tbody) return;

  const studentFilter = document.getElementById('attHistoryStudent').value;
  let records = AttendanceDB.getAll();

  if (studentFilter !== 'all') {
    records = records.filter(r => r.studentUsername === studentFilter);
  }

  // Sort by date desc
  records.sort((a, b) => b.date.localeCompare(a.date) || b.timestamp - a.timestamp);

  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:20px;">No records found.</td></tr>';
    return;
  }

  tbody.innerHTML = records.map(r => {
    const s = UserDB.findStudent(r.studentUsername) || { fullName: r.studentUsername };
    const statusCls = r.status === 'Present' ? 'color:var(--success)' : r.status === 'Absent' ? 'color:var(--error)' : 'color:var(--primary-dark)';
    return `
      <tr style="border-bottom:1px solid var(--border);">
        <td style="padding:10px; font-weight:500;">${r.date}</td>
        <td style="padding:10px;">${escHtml(s.fullName)} <br><span style="font-size:0.75rem; color:var(--text-muted);">${escHtml(r.studentUsername)}</span></td>
        <td style="padding:10px; font-weight:700; ${statusCls}">${r.status}</td>
        <td style="padding:10px; font-size:0.85rem; color:var(--text-faint);">${new Date(r.timestamp).toLocaleTimeString()}</td>
      </tr>
    `;
  }).join('');
}

// ─── Study Materials ──────────────────────────────
window.switchMaterialView = function (view) {
  document.querySelectorAll('.mat-sub-view').forEach(v => v.classList.add('hidden'));
  document.getElementById(`materialView${view.charAt(0).toUpperCase() + view.slice(1)}`).classList.remove('hidden');

  document.getElementById('btnMaterialUpload').classList.toggle('active', view === 'upload');
  document.getElementById('btnMaterialHistory').classList.toggle('active', view === 'history');

  if (view === 'history') loadMaterialsHistory();
};

function initMaterialsTab() {
  const form = document.getElementById('uploadMaterialForm');
  const typeSelect = document.getElementById('matType');
  const fileInput = document.getElementById('matFile');
  const urlInput = document.getElementById('matUrl');
  const sourceLabel = document.getElementById('matSourceLabel');

  if (!form) return;

  typeSelect.addEventListener('change', () => {
    const type = typeSelect.value;
    if (type === 'file' || type === 'image') {
      fileInput.classList.remove('hidden');
      urlInput.classList.add('hidden');
      sourceLabel.textContent = type === 'file' ? 'Upload File' : 'Upload Image';
      fileInput.required = true;
      urlInput.required = false;
    } else {
      fileInput.classList.add('hidden');
      urlInput.classList.remove('hidden');
      sourceLabel.textContent = type === 'video' ? 'Video Link' : 'Website Link';
      fileInput.required = false;
      urlInput.required = true;
    }
  });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('matUploadMsg');
    msg.classList.add('hidden');

    const title = document.getElementById('matTitle').value.trim();
    const type = typeSelect.value;
    const classSection = document.getElementById('matClass').value;
    const subject = document.getElementById('matSubject').value;
    const description = document.getElementById('matDesc').value.trim();

    let url = '';
    if (type === 'file' || type === 'image') {
      const file = fileInput.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { // 2MB limit for Base64 prototype
        msg.textContent = "File too large. Please use a link for files over 2MB.";
        msg.className = "form-msg error";
        msg.classList.remove('hidden');
        return;
      }
      url = await fileToBase64(file);
    } else {
      url = urlInput.value.trim();
    }

    const material = {
      title,
      type,
      url,
      classSection,
      subject,
      description,
      teacherId: currentUser.username,
      teacherName: currentUser.fullName || currentUser.username
    };

    MaterialsDB.add(material);

    msg.textContent = "Material shared successfully!";
    msg.className = "form-msg success";
    msg.classList.remove('hidden');
    form.reset();
    typeSelect.dispatchEvent(new Event('change'));

    setTimeout(() => {
      switchMaterialView('history');
    }, 1500);
  };
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
    reader.onerror = error => reject(error);
  });
}

function loadMaterialsHistory() {
  const tbody = document.getElementById('matHistoryTable');
  if (!tbody) return;

  const materials = MaterialsDB.getByTeacher(currentUser.username);

  if (!materials.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px;">No materials shared yet.</td></tr>';
    return;
  }

  // Sort newest first
  materials.sort((a, b) => b.uploadedAt - a.uploadedAt);

  tbody.innerHTML = materials.map(m => {
    const typeIcon = m.type === 'file' ? '📎' : m.type === 'video' ? '🎥' : m.type === 'image' ? '🖼️' : '🔗';
    return `
      <tr style="border-bottom:1px solid var(--border);">
        <td style="padding:10px;">
          <div style="font-weight:600;">${typeIcon} ${escHtml(m.title)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escHtml(m.type.toUpperCase())}</div>
        </td>
        <td style="padding:10px;">${escHtml(m.classSection)}</td>
        <td style="padding:10px;"><span class="badge" style="background:var(--primary-light); color:var(--primary-dark);">${escHtml(m.subject)}</span></td>
        <td style="padding:10px; font-size:0.85rem; color:var(--text-faint);">${new Date(m.uploadedAt).toLocaleDateString()}</td>
        <td style="padding:10px;">
          <button class="btn btn-outline btn-sm" style="color:var(--error); border-color:var(--error);" onclick="deleteMaterial('${m.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

window.deleteMaterial = function (id) {
  if (confirm("Are you sure you want to delete this study material?")) {
    MaterialsDB.deleteById(id);
    loadMaterialsHistory();
  }
};
// ─── Complaints Logic ────────────────────────────
function loadTeacherComplaints() {
  const filter = document.getElementById('compStatusFilter').value;
  const list = document.getElementById('teacherComplaintsList');
  const empty = document.getElementById('teacherComplaintsEmpty');

  let complaints = ComplaintsDB.getAll();
  // Sort by date newest first
  complaints.sort((a, b) => b.submittedAt - a.submittedAt);

  if (filter !== 'all') {
    complaints = complaints.filter(c => c.status === filter);
  }

  if (complaints.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = complaints.map(c => {
    const catColors = {
      'Bullying': '#ff4d4d',
      'Teacher Behavior': '#ffa500',
      'Facilities': '#2196f3',
      'Homework/Workload': '#9c27b0',
      'Other': '#757575'
    };

    return `
      <div class="card" style="border-left: 5px solid ${catColors[c.category] || 'var(--primary)'}; padding: 20px; margin-bottom: 20px;">
          <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 15px;">
              <div>
                  <span style="background: ${catColors[c.category] || 'var(--primary)'}; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; text-transform: uppercase;">${c.category}</span>
                  <h3 style="margin: 10px 0 5px 0;">${c.title}</h3>
                  <div style="font-size: 0.8rem; color: var(--text-muted);">
                      <span>Code: <strong>${c.complaintCode}</strong></span> • 
                      <span>Submitted: ${formatDate(c.submittedAt)}</span> • 
                      <span>For: <strong>${c.classSection}</strong></span>
                  </div>
              </div>
              <div>
                  <select onchange="updateCompStatus('${c.id}', this.value)" class="filter-select" style="padding: 5px 10px; font-size: 0.85rem;">
                      <option value="Pending" ${c.status === 'Pending' ? 'selected' : ''}>Pending</option>
                      <option value="In Progress" ${c.status === 'In Progress' ? 'selected' : ''}>In Progress</option>
                      <option value="Resolved" ${c.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
                  </select>
              </div>
          </div>
          <p style="margin-bottom: 20px; white-space: pre-wrap;">${c.description}</p>
          
          <div style="background: var(--surface-alt); padding: 15px; border-radius: 8px;">
              <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 8px;">Teacher's Response/Note:</label>
              <div style="display: flex; gap: 10px;">
                  <textarea id="resp-${c.id}" placeholder="Type your response here..." style="flex: 1; min-height: 60px; padding: 10px; border: 1px solid var(--border); border-radius: 4px; background: var(--surface); color: var(--text); font-size: 0.9rem;">${c.teacherResponse || ''}</textarea>
                  <button class="btn btn-teacher btn-sm" onclick="saveCompResponse('${c.id}')">Save Note</button>
              </div>
          </div>
      </div>
    `;
  }).join('');
}

async function updateCompStatus(id, status) {
  await ComplaintsDB.updateStatus(id, status);
}

async function saveCompResponse(id) {
  const resp = document.getElementById(`resp-${id}`).value;
  await ComplaintsDB.addResponse(id, resp);
  alert("Response saved successfully!");
}

/* ==========================================================
   Announcements Logic
   ========================================================== */
function initAnnouncements() {
  // Audience chip toggle
  const chips = document.querySelectorAll('.audience-chip');
  if (chips.length) {
    chips.forEach(chip => {
      chip.addEventListener('click', () => {
        chips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        document.getElementById('annAudience').value = chip.dataset.val;
      });
    });
  }

  // Form submission
  const form = document.getElementById('announcementForm');
  if (form) {
    form.addEventListener('submit', e => {
      e.preventDefault();

      const title = document.getElementById('annTitle').value.trim();
      const message = document.getElementById('annMessage').value.trim();
      const audience = document.getElementById('annAudience').value;
      const pinned = document.getElementById('annPinned').checked;

      if (!title || !message) return;

      const ann = {
        title,
        message,
        audience,
        pinned,
        author: currentUser.username,
        date: new Date().toISOString()
      };

      AnnouncementsDB.add(ann);
      form.reset();

      // Reset chips and checkbox
      document.querySelectorAll('.audience-chip').forEach(c => c.classList.remove('active'));
      document.querySelector('.audience-chip[data-val="Both"]').classList.add('active');
      document.getElementById('annAudience').value = 'Both';
      document.getElementById('annPinned').checked = false;

      loadTeacherAnnouncements();
    });
  }

  // Realtime announcements from Firestore
  if (!announcementsUnsubscribe && window.db && window.AnnouncementsDB) {
    announcementsUnsubscribe = AnnouncementsDB.subscribeAll(() => {
      loadTeacherAnnouncements();
    });
  } else {
    // Fallback: render from whatever is in local cache
    loadTeacherAnnouncements();
  }
}

function loadTeacherAnnouncements() {
  const container = document.getElementById('teacherAnnouncementsList');
  const emptyState = document.getElementById('annEmptyState');
  if (!container) return;

  const allAnn = AnnouncementsDB.getAll();

  if (allAnn.length === 0) {
    container.innerHTML = '';
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  // Sort: pinned first, then by date descending
  allAnn.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const ad = new Date(a.createdAt || a.date || 0);
    const bd = new Date(b.createdAt || b.date || 0);
    return bd - ad;
  });

  container.innerHTML = allAnn.map(ann => {
    const rawDate = ann.createdAt || ann.date;
    const localeDate = rawDate ? new Date(rawDate).toLocaleString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }) : '';

    let audienceBadge = '';
    if (ann.audience === 'Students Only') {
      audienceBadge = `<span class="audience-badge students">🎓 Students</span>`;
    } else if (ann.audience === 'Parents Only') {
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
        <div class="announcement-actions">
          <button class="btn btn-outline btn-sm btn-danger" onclick="deleteAnnouncement('${ann.id}')">Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

window.deleteAnnouncement = function (id) {
  if (confirm('Are you sure you want to delete this announcement?')) {
    AnnouncementsDB.deleteById(id);
    loadTeacherAnnouncements();
  }
};

document.addEventListener('DOMContentLoaded', () => {
  // Other initializations might occur here too
  // Waiting a tick to ensure DOM is ready
  setTimeout(() => {
    initAnnouncements();
  }, 100);
});

window.loadTeacherComplaints = loadTeacherComplaints;
window.updateCompStatus = updateCompStatus;
window.saveCompResponse = saveCompResponse;
