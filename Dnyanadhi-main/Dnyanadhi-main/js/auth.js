/* ================================================
   Dnyanadhi Institute – Auth JS (auth.js)
   ================================================ */

// ─── Shared helpers ───────────────────────────────
function showError(msg) {
    const el = document.getElementById('authError');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function showSuccess(msg) {
    const el = document.getElementById('authSuccess');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
}
function hideMessages() {
    ['authError', 'authSuccess'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
}

// Validator: Student/Teacher must end with @Dnyanadhi. Parent can be @Dnyanadhi OR 10-digit phone.
function validateUsername(username, role = 'student') {
    if (role === 'parent') {
        return /^[a-zA-Z0-9]+@Dnyanadhi$/i.test(username) || /^[0-9]{10}$/.test(username);
    }
    return /^[a-zA-Z0-9]+@Dnyanadhi$/i.test(username);
}

// ─── Slider UI Component ───────────────────────────
/**
 * Initializes a swipe-to-login slider.
 * @param {string} sliderId ID of the slider element
 * @param {string} formId ID of the associated form
 * @param {function} onComplete Callback when swipe is successful
 */
function initAuthSlider(sliderId, formId, onComplete) {
    const slider = document.getElementById(sliderId);
    const form = document.getElementById(formId);
    if (!slider || !form) return;

    const thumb = slider.querySelector('.slider-thumb');
    const fill = slider.querySelector('.slider-fill');
    const trackText = slider.querySelector('.slider-track-text');

    let isDragging = false;
    let startX = 0;
    let currentX = 0;
    let maxSlide = 0;

    function updateMaxSlide() {
        maxSlide = slider.offsetWidth - thumb.offsetWidth - 10;
    }

    // Check form validity to enable/disable slider
    function checkValidity() {
        if (form.checkValidity()) {
            slider.classList.remove('disabled');
            slider.classList.add('enabled');
        } else {
            slider.classList.add('disabled');
            slider.classList.remove('enabled');
        }
    }

    // Monitor input changes
    form.querySelectorAll('input, select').forEach(input => {
        input.addEventListener('input', checkValidity);
    });
    checkValidity(); // Initial check
    window.addEventListener('resize', updateMaxSlide);

    // Dragging Logic
    const startDrag = (e) => {
        if (slider.classList.contains('disabled') || slider.classList.contains('complete')) return;
        updateMaxSlide(); // Ensure fresh value
        isDragging = true;
        startX = (e.type === 'touchstart') ? e.touches[0].clientX : e.clientX;
        slider.classList.add('dragging');
        thumb.classList.remove('slider-spring');
        fill.classList.remove('slider-spring');
    };

    const doDrag = (e) => {
        if (!isDragging) return;
        const x = (e.type === 'touchmove') ? e.touches[0].clientX : e.clientX;
        currentX = Math.max(0, Math.min(x - startX, maxSlide));

        thumb.style.transform = `translateX(${currentX}px)`;
        fill.style.width = `${currentX + thumb.offsetWidth / 2}px`;

        if (maxSlide > 0 && currentX >= maxSlide) {
            onSuccess();
        }
    };

    const endDrag = () => {
        if (!isDragging) return;
        isDragging = false;
        slider.classList.remove('dragging');

        if (currentX < maxSlide) {
            // Snap back
            thumb.classList.add('slider-spring');
            fill.classList.add('slider-spring');
            thumb.style.transform = 'translateX(0)';
            fill.style.width = '0';
            currentX = 0;
        }
    };

    const onSuccess = () => {
        isDragging = false;
        slider.classList.add('complete', 'success-pulse');
        slider.classList.remove('dragging', 'enabled');

        // Final visual lock
        thumb.style.transform = `translateX(${maxSlide}px)`;
        fill.style.width = '100%';

        // Trigger action after brief animation
        setTimeout(() => {
            onComplete();
        }, 600);
    };

    // Events
    thumb.addEventListener('mousedown', startDrag);
    window.addEventListener('mousemove', doDrag);
    window.addEventListener('mouseup', endDrag);

    // Mobile Support
    thumb.addEventListener('touchstart', startDrag, { passive: true });
    window.addEventListener('touchmove', doDrag, { passive: false });
    window.addEventListener('touchend', endDrag);

    // Initial calculation
    setTimeout(updateMaxSlide, 100);
}

// ─── Exported Init Functions ─────────────────────
// ─── Unified Firebase Auth ────────────────────────
/**
 * Unified login function for all roles.
 * Role detection happens via Firestore after successful authentication.
 */
async function handleFirebaseLogin(e) {
    if (e) e.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const btn = document.querySelector('button[type="submit"]');

    try {
        if (btn) {
            btn.disabled = true;
            btn.innerText = 'Logging in...';
        }
        hideMessages();

        const userCredential = await auth.signInWithEmailAndPassword(email, password);
        const user = userCredential.user;

        // Fetch user data from Firestore
        const userDoc = await db.collection('users').doc(user.uid).get();

        if (userDoc.exists) {
            const userData = userDoc.data();

            // Set session data
            if (window.Session) Session.set(userData);

            const role = userData.role;

            // Redirect based on role
            switch (role) {
                case 'teacher':
                    window.location.href = 'teacher-dashboard.html';
                    break;
                case 'student':
                    window.location.href = 'student-dashboard.html';
                    break;
                case 'parent':
                    window.location.href = 'parent-dashboard.html';
                    break;
                default:
                    showError('User role not recognized. Please contact admin.');
                    await auth.signOut();
            }
        } else {
            showError('User data not found in Firestore. Please contact admin.');
            await auth.signOut();
        }
    } catch (error) {
        showError(error.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = 'Login';
        }
    }
}

/**
 * Global authentication state listener.
 * Redirects to login if not authenticated and trying to access protected pages.
 */
function initGlobalAuth() {
    const publicPages = ['index.html', 'login.html', 'login-student.html', 'login-teacher.html', 'login-parent.html', 'register-student.html', 'register-teacher.html', 'register-parent.html'];
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';

    auth.onAuthStateChanged(async (user) => {
        if (user) {
            // User is signed in
            console.log("Authenticated as:", user.email);

            // If on a public page, we might want to redirect to their dashboard
            const userDoc = await db.collection('users').doc(user.uid).get();
            if (userDoc.exists) {
                const userData = userDoc.data();

                // Ensure session is set
                if (window.Session) Session.set(userData);

                if (publicPages.includes(currentPage) && currentPage !== 'index.html') {
                    const role = userData.role;
                    const dashboard = role === 'teacher' ? 'teacher-dashboard.html' :
                        role === 'student' ? 'student-dashboard.html' :
                            role === 'parent' ? 'parent-dashboard.html' : 'index.html';
                    if (currentPage !== dashboard) window.location.href = dashboard;
                }
            }
        } else {
            // User is signed out
            console.log("Not authenticated");
            if (!publicPages.includes(currentPage)) {
                window.location.href = 'login.html';
            }
        }
    });
}

/**
 * Logs out the current user and redirects to home.
 */
async function handleLogout() {
    try {
        await auth.signOut();
        Session.clear();
        window.location.href = 'index.html';
    } catch (error) {
        console.error("Logout failed:", error);
    }
}

// ─── Legacy Wrappers (Optional redirection) ────────────────
// ─── Parent Login (Email + Phone/OTP) ─────────────
function initParentLogin() {
    const emailForm = document.getElementById('emailLoginForm');
    const phoneForm = document.getElementById('phoneLoginForm');
    const tabs = document.querySelectorAll('.tab-btn');

    if (!emailForm || !phoneForm) return;

    // Tab Switching
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const target = tab.dataset.tab;
            if (target === 'email') {
                emailForm.classList.remove('hidden');
                phoneForm.classList.add('hidden');
            } else {
                emailForm.classList.add('hidden');
                phoneForm.classList.remove('hidden');
            }
        });
    });

    // Email Login
    emailForm.addEventListener('submit', handleFirebaseLogin);

    // Phone Login logic
    const sendOtpBtn = document.getElementById('send-otp-btn');
    const verifyOtpBtn = document.getElementById('verify-otp-btn');
    const resendBtn = document.getElementById('resend-btn');
    let confirmationResult = null;

    if (sendOtpBtn) {
        sendOtpBtn.addEventListener('click', async () => {
            const countryCode = document.getElementById('countryCode').value;
            const phone = document.getElementById('phoneNum').value.trim();
            const fullPhone = countryCode + phone;

            if (phone.length !== 10) { showError('Enter a valid 10-digit number.'); return; }

            try {
                hideMessages();
                const btnText = sendOtpBtn.querySelector('.btn-text');
                const btnLoader = sendOtpBtn.querySelector('.btn-loader');
                if (btnText) btnText.classList.add('hidden');
                if (btnLoader) btnLoader.classList.remove('hidden');
                sendOtpBtn.disabled = true;

                // Setup Invisible reCAPTCHA
                if (!window.recaptchaVerifier) {
                    window.recaptchaVerifier = new firebase.auth.RecaptchaVerifier('send-otp-btn', {
                        size: 'invisible'
                    });
                }

                confirmationResult = await auth.signInWithPhoneNumber(fullPhone, window.recaptchaVerifier);

                document.getElementById('phone-entry').classList.add('hidden');
                document.getElementById('otp-section').classList.remove('hidden');
                startResendTimer();
            } catch (error) {
                showError(error.message);
                const btnText = sendOtpBtn.querySelector('.btn-text');
                const btnLoader = sendOtpBtn.querySelector('.btn-loader');
                if (btnText) btnText.classList.remove('hidden');
                if (btnLoader) btnLoader.classList.add('hidden');
                sendOtpBtn.disabled = false;
            }
        });
    }

    if (verifyOtpBtn) {
        verifyOtpBtn.addEventListener('click', async () => {
            const otp = document.getElementById('otpInput').value.trim();
            if (otp.length !== 6) { showError('Enter 6-digit OTP.'); return; }

            try {
                hideMessages();
                verifyOtpBtn.disabled = true;
                const result = await confirmationResult.confirm(otp);
                const user = result.user;

                // Check role in Firestore
                const userDoc = await db.collection('users').doc(user.uid).get();
                if (userDoc.exists && userDoc.data().role === 'parent') {
                    showSuccess('OTP Verified! Redirecting...');
                    setTimeout(() => { window.location.href = 'parent-dashboard.html'; }, 1500);
                } else {
                    showError('Only parent accounts can login here.');
                    await auth.signOut();
                    verifyOtpBtn.disabled = false;
                }
            } catch (error) {
                showError('Invalid or expired OTP.');
                verifyOtpBtn.disabled = false;
            }
        });
    }

    if (resendBtn) {
        resendBtn.addEventListener('click', () => {
            location.reload(); // Simplest way to reset the phone flow
        });
    }
}

function startResendTimer() {
    let timeLeft = 30;
    const timerEl = document.getElementById('timer');
    const resendBtn = document.getElementById('resend-btn');
    const timerText = document.getElementById('timerText');

    const interval = setInterval(() => {
        timeLeft--;
        if (timerEl) timerEl.textContent = timeLeft;
        if (timeLeft <= 0) {
            clearInterval(interval);
            if (timerText) timerText.classList.add('hidden');
            if (resendBtn) resendBtn.classList.remove('hidden');
        }
    }, 1000);
}

function initTeacherLogin() { initStudentLogin(); }
function initStudentLogin() {
    const form = document.getElementById('studentLoginForm') || document.getElementById('emailLoginForm');
    if (form) form.addEventListener('submit', handleFirebaseLogin);
}

// ─── Registration Functions ──────────────────────
function initStudentRegister() {
    const form = document.getElementById('registerStudentForm');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('fullName').value.trim();
        const email = document.getElementById('email').value.trim();
        const course = document.getElementById('course').value;
        const className = document.getElementById('class').value;
        const password = document.getElementById('regPassword').value;
        const confirm = document.getElementById('confirmPassword').value;
        const btn = form.querySelector('button[type="submit"]') || form.querySelector('.slider-thumb');

        if (password.length < 6) { showError('Password must be at least 6 characters.'); return; }
        if (password !== confirm) { showError('Passwords do not match.'); return; }

        try {
            if (btn) btn.disabled = true;
            hideMessages();

            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            const user = userCredential.user;

            const studentData = {
                uid: user.uid,
                name: fullName,
                email: email,
                role: 'student',
                course: course,
                class: className,
                enrollmentDate: new Date().toISOString(),
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            };

            // Save to unified users collection
            await db.collection('users').doc(user.uid).set(studentData);

            // Save to dedicated students collection via UserDB (handles Firestore + Local Cache)
            if (window.UserDB) {
                await UserDB.addStudent(studentData);
            }

            showSuccess(`Account created for ${fullName}! Redirecting to login...`);
            setTimeout(() => { window.location.href = 'login.html'; }, 2000);
        } catch (error) {
            showError(error.message);
            if (btn) btn.disabled = false;
        }
    });
}

function initTeacherRegister() {
    const form = document.getElementById('registerTeacherForm');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('fullName').value.trim();
        const email = document.getElementById('teacherEmail').value.trim();
        const password = document.getElementById('regPassword').value;
        const confirm = document.getElementById('confirmPassword').value;
        const btn = form.querySelector('button[type="submit"]');

        if (password.length < 6) { showError('Password must be at least 6 characters.'); return; }
        if (password !== confirm) { showError('Passwords do not match.'); return; }

        try {
            if (btn) btn.disabled = true;
            hideMessages();

            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            const user = userCredential.user;

            await db.collection('users').doc(user.uid).set({
                uid: user.uid,
                name: fullName,
                email: email,
                role: 'teacher',
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            showSuccess(`Teacher account created! Redirecting...`);
            setTimeout(() => { window.location.href = 'login.html'; }, 2000);
        } catch (error) {
            showError(error.message);
            if (btn) btn.disabled = false;
        }
    });
}

function initParentRegister() {
    const form = document.getElementById('registerParentForm');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('fullName').value.trim();
        const email = document.getElementById('parentEmail').value.trim();
        const linkedChildUID = document.getElementById('linkedChildUID').value.trim();
        const password = document.getElementById('regPassword').value;
        const confirm = document.getElementById('confirmPassword').value;
        const btn = form.querySelector('button[type="submit"]');

        if (password.length < 6) { showError('Password must be at least 6 characters.'); return; }
        if (password !== confirm) { showError('Passwords do not match.'); return; }

        try {
            if (btn) btn.disabled = true;
            hideMessages();

            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            const user = userCredential.user;

            await db.collection('users').doc(user.uid).set({
                uid: user.uid,
                name: fullName,
                email: email,
                role: 'parent',
                linkedChildUID: linkedChildUID,
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            showSuccess(`Parent account created! Redirecting...`);
            setTimeout(() => { window.location.href = 'login.html'; }, 2000);
        } catch (error) {
            showError(error.message);
            if (btn) btn.disabled = false;
        }
    });
}

// ─── Initialization ───────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initGlobalAuth();
});
