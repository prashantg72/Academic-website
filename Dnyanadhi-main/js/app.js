/* ================================================
   Dnyanadhi Institute – Core App Utilities (app.js)
   ================================================ */

// ─── Local Storage Helper (Store) ──────────────────
const Store = {
    set(key, val) {
        localStorage.setItem(key, JSON.stringify(val));
    },
    get(key, defaultVal = null) {
        const stored = localStorage.getItem(key);
        try {
            return stored ? JSON.parse(stored) : defaultVal;
        } catch (e) {
            return defaultVal;
        }
    },
    remove(key) {
        localStorage.removeItem(key);
    }
};

// ─── Firestore Helper (FirebaseDB) ───────────────
const FirebaseDB = {
    async get(collectionName) {
        if (!window.db) return [];
        try {
            const snapshot = await db.collection(collectionName).get();
            return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (e) {
            console.error(`Error getting collection ${collectionName}:`, e);
            return [];
        }
    },
    async add(collectionName, data) {
        if (!window.db) return;
        try {
            return await db.collection(collectionName).add(data);
        } catch (e) {
            console.error(`Error adding to ${collectionName}:`, e);
        }
    },
    async set(collectionName, id, data) {
        if (!window.db) return;
        try {
            return await db.collection(collectionName).doc(id).set(data, { merge: true });
        } catch (e) {
            console.error(`Error setting doc ${id} in ${collectionName}:`, e);
        }
    },
    async update(collectionName, field, value, updates) {
        if (!window.db) return;
        try {
            const snapshot = await db.collection(collectionName).where(field, '==', value).get();
            const batch = db.batch();
            snapshot.docs.forEach(doc => {
                batch.update(doc.ref, updates);
            });
            return await batch.commit();
        } catch (e) {
            console.error(`Error updating docs in ${collectionName}:`, e);
        }
    },
    async save(collectionName, id, data) {
        return this.set(collectionName, id, data);
    },
    async delete(collectionName, id) {
        if (!window.db) return;
        try {
            return await db.collection(collectionName).doc(id).delete();
        } catch (e) {
            console.error(`Error deleting doc ${id} in ${collectionName}:`, e);
        }
    }
};

// ─── Session ──────────────────────────────────────
const Session = {
    KEY: 'dnya_session',
    set(user) {
        Store.set(this.KEY, user);
    },
    get() {
        // Try to get from localStorage first for immediate UI
        const stored = Store.get(this.KEY);
        if (stored) return stored;

        // If not in local storage but firebase has a user, we might need to wait for AppSync or auth listener
        return null;
    },
    clear() {
        Store.remove(this.KEY);
    },
    require(role, redirect) {
        const user = this.get();
        if (!user || user.role !== role) {
            // Note: initGlobalAuth in auth.js handles the primary redirection logic now
            // This is kept for secondary checks within dashboards
            if (!user) window.location.href = redirect;
            return null;
        }
        return user;
    }
};

// ─── User DB ─────────────────────────────────────
const UserDB = {
    STUDENTS_KEY: 'dnya_students',
    TEACHERS_KEY: 'dnya_teachers',
    PARENTS_KEY: 'dnya_parents',

    getStudents() { return Store.get(this.STUDENTS_KEY, []); },
    getTeachers() { return Store.get(this.TEACHERS_KEY, []); },
    getParents() { return Store.get(this.PARENTS_KEY, []); },

    saveStudents(arr) { Store.set(this.STUDENTS_KEY, arr); },
    saveTeachers(arr) { Store.set(this.TEACHERS_KEY, arr); },
    saveParents(arr) { Store.set(this.PARENTS_KEY, arr); },

    // Firebase Sync Methods
    async syncFromFirebase() {
        if (!window.db) return;

        // Students are now expected to be in 'users' collection with role 'student'
        // OR in a dedicated 'students' collection. The request said 'students' collection.
        const students = await FirebaseDB.get('students');
        if (students.length) this.saveStudents(students);

        const teachers = await FirebaseDB.get('teachers');
        if (teachers.length) this.saveTeachers(teachers);

        const parents = await FirebaseDB.get('parents');
        if (parents.length) this.saveParents(parents);

        console.log("Data synced from Firebase Firestore.");
    },

    findStudent(username) {
        return this.getStudents().find(s => s.email && s.email.toLowerCase() === username.toLowerCase() || s.username && s.username.toLowerCase() === username.toLowerCase());
    },
    findTeacher(username) {
        return this.getTeachers().find(t => t.email && t.email.toLowerCase() === username.toLowerCase() || t.username && t.username.toLowerCase() === username.toLowerCase());
    },
    findParent(username) {
        return this.getParents().find(p => p.email && p.email.toLowerCase() === username.toLowerCase() || p.username && p.username.toLowerCase() === username.toLowerCase());
    },

    async addStudent(student) {
        const students = this.getStudents();
        // Default fields for tracking
        student.profilePic = student.profilePic || '';
        student.totalUsageTime = 0;
        student.lastActive = Date.now();
        student.enrollmentDate = student.enrollmentDate || new Date().toISOString();
        // Fee structure
        student.fees = student.fees || { total: 0, paid: 0, pending: 0 };

        // If we have a UID, use it as document ID
        if (student.uid) {
            await FirebaseDB.set('students', student.uid, student);
        } else {
            await FirebaseDB.add('students', student);
        }

        // Also update local cache
        const idx = students.findIndex(s => s.uid === student.uid || (s.email && s.email === student.email));
        if (idx > -1) students[idx] = student;
        else students.push(student);
        this.saveStudents(students);
    },
    addTeacher(teacher) {
        const teachers = this.getTeachers();
        teacher.profilePic = teacher.profilePic || '';
        teachers.push(teacher);
        this.saveTeachers(teachers);
        FirebaseDB.add('teachers', teacher);
    },
    async addParent(parent) {
        const parents = this.getParents();
        parent.profilePic = parent.profilePic || '';
        parent.children = parent.children || [];
        if (parent.childUsername) {
            if (!parent.children.includes(parent.childUsername)) {
                parent.children.push(parent.childUsername);
            }
            delete parent.childUsername;
        }
        parents.push(parent);
        this.saveParents(parents);
        FirebaseDB.add('parents', parent);
    },

    async updateStudent(uid, updates) {
        let students = this.getStudents();
        const idx = students.findIndex(s => s.uid === uid);
        if (idx > -1) {
            students[idx] = { ...students[idx], ...updates };
            this.saveStudents(students);
            await FirebaseDB.set('students', uid, updates);
        }
    },
    updateTeacher(username, updates) {
        let teachers = this.getTeachers();
        teachers = teachers.map(t => t.username.toLowerCase() === username.toLowerCase() ? { ...t, ...updates } : t);
        this.saveTeachers(teachers);
        FirebaseDB.update('teachers', 'username', username, updates);
    },
    updateParent(username, updates) {
        let parents = this.getParents();
        parents = parents.map(p => p.username.toLowerCase() === username.toLowerCase() ? { ...p, ...updates } : p);
        this.saveParents(parents);
        FirebaseDB.update('parents', 'username', username, updates);
    }
};

// ─── Tests DB ─────────────────────────────────────
const TestsDB = {
    KEY: 'dnya_tests',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    async add(test) {
        const all = this.getAll();
        test.id = test.id || generateId();
        test.createdAt = test.createdAt || Date.now();
        all.push(test);
        this.save(all);

        // Use set to control ID
        if (window.db) {
            await FirebaseDB.set('tests', test.id, {
                id: test.id,
                title: test.title,
                subject: test.subject,
                questions: test.questions,
                createdBy: test.createdBy,
                createdAt: test.createdAt,
                course: test.course || '',
                duration: test.duration || 30
            });
        }
    },
    findById(id) { return this.getAll().find(t => t.id === id); },
    async deleteById(id) {
        const all = this.getAll().filter(t => t.id !== id);
        this.save(all);
        if (window.db) {
            await FirebaseDB.update('tests', 'id', id, { deleted: true });
        }
    },
    getByTeacher(username) {
        return this.getAll().filter(t => t.createdBy && t.createdBy.toLowerCase() === username.toLowerCase());
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('tests');
        if (items.length) this.save(items.filter(i => !i.deleted));
    }
};

// ─── Practice Questions DB ────────────────────────
const PracticeDB = {
    KEY: 'dnya_practice',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    add(q) {
        const all = this.getAll();
        all.push(q);
        this.save(all);
        FirebaseDB.add('practice', q);
    },
    deleteById(id) {
        const all = this.getAll().filter(q => q.id !== id);
        this.save(all);
        FirebaseDB.update('practice', 'id', id, { deleted: true });
    },
    getByTeacher(username) { return this.getAll().filter(q => q.createdBy.toLowerCase() === username.toLowerCase()); },
    filter({ subject, difficulty, exam }) {
        let all = this.getAll();
        if (subject && subject !== 'all') all = all.filter(q => q.subject === subject);
        if (difficulty && difficulty !== 'all') all = all.filter(q => q.difficulty === difficulty);
        return all;
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('practice');
        if (items.length) this.save(items.filter(i => !i.deleted));
    }
};

// ─── Results DB ───────────────────────────────────
const ResultsDB = {
    KEY: 'dnya_results',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    async add(result) {
        const all = this.getAll();
        result.id = result.id || generateId();
        result.submittedAt = result.submittedAt || Date.now();
        all.push(result);
        this.save(all);

        if (window.db) {
            // studentID, testID, answers, score, submittedAt, autoSubmitted
            await FirebaseDB.set('results', result.id, {
                id: result.id,
                studentID: result.studentID || result.student, // Support both legacy and new
                testID: result.testID,
                testTitle: result.testTitle || '',
                subject: result.subject || '',
                answers: result.answers,
                score: result.score,
                total: result.total,
                pct: result.pct,
                submittedAt: result.submittedAt,
                autoSubmitted: result.autoSubmitted || false
            });
        }
    },
    getByStudent(usernameOrUid) {
        return this.getAll().filter(r =>
            (r.studentID && r.studentID.toLowerCase() === usernameOrUid.toLowerCase()) ||
            (r.student && r.student.toLowerCase() === usernameOrUid.toLowerCase())
        );
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('results');
        if (items.length) this.save(items);
    }
};

// ─── Parent-Student Links DB ─────────────────────
const ParentStudentLinksDB = {
    KEY: 'dnya_ps_links',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    add(parentUsername, studentUsername) {
        const all = this.getAll();
        const id = `${parentUsername}_${studentUsername}`.replace(/\s+/g, '_');
        const link = { id, parentUsername, studentUsername, timestamp: Date.now() };

        const exists = all.find(l => l.id === id);
        if (!exists) {
            all.push(link);
            this.save(all);
            if (window.db) FirebaseDB.set('parent_student_links', id, link);
        }
    },
    getByParent(parentUsername) {
        return this.getAll().filter(l => l.parentUsername.toLowerCase() === parentUsername.toLowerCase());
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('parent_student_links');
        if (items.length) this.save(items);
    }
};

// ─── Attendance DB ────────────────────────────────
const AttendanceDB = {
    KEY: 'dnya_attendance',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    add(record) {
        let all = this.getAll();
        record.timestamp = Date.now();

        // UNIQUE KEY: studentUsername + date (e.g., Rahul@Dnyanadhi_2026-03-01)
        const uniqueKey = `${record.studentUsername}_${record.date}`.replace(/\s+/g, '_');
        record.id = uniqueKey;

        // Update local state
        const existingIdx = all.findIndex(a => a.id === uniqueKey);
        if (existingIdx > -1) {
            all[existingIdx] = record;
        } else {
            all.push(record);
        }

        this.save(all);
        if (window.db) {
            // UPSERT logic: Use setDoc with the uniqueKey
            FirebaseDB.set('attendance', uniqueKey, record);
        }
    },
    getByStudent(username) {
        return this.getAll().filter(a => a.studentUsername.toLowerCase() === username.toLowerCase());
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('attendance');
        if (items.length) {
            const clean = [];
            const seen = new Set();
            const toDeleteIds = [];

            // Sort newest first
            items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

            items.forEach(item => {
                const key = `${item.studentUsername}_${item.date}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    clean.push(item);
                } else {
                    // This is a duplicate (older), mark for deletion from Firestore
                    // Only delete if it doesn't have our new composite ID format
                    const compositeKey = `${item.studentUsername}_${item.date}`.replace(/\s+/g, '_');
                    if (item.id !== compositeKey) {
                        toDeleteIds.push(item.id);
                    }
                }
            });

            this.save(clean);

            // Clean up Firestore duplicates in the background
            if (toDeleteIds.length > 0) {
                console.log(`Cleaning up ${toDeleteIds.length} duplicates from Firestore...`);
                toDeleteIds.forEach(id => {
                    FirebaseDB.delete('attendance', id);
                });
            }
        }
    }
};

// ─── Study Materials DB ──────────────────────────
const MaterialsDB = {
    KEY: 'dnya_materials',
    getAll() { return Store.get(this.KEY, []); },
    save(arr) { Store.set(this.KEY, arr); },
    add(material) {
        const all = this.getAll();
        material.id = material.id || generateId();
        material.uploadedAt = Date.now();
        all.push(material);
        this.save(all);
        if (window.db) FirebaseDB.add('materials', material);
    },
    deleteById(id) {
        let all = this.getAll();
        all = all.filter(m => m.id !== id);
        this.save(all);
        if (window.db) FirebaseDB.update('materials', 'id', id, { deleted: true });
    },
    getByClass(classSection) {
        return this.getAll().filter(m => m.classSection === classSection && !m.deleted);
    },
    getByTeacher(teacherId) {
        return this.getAll().filter(m => m.teacherId === teacherId && !m.deleted);
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('materials');
        if (items.length) this.save(items.filter(i => !i.deleted));
    }
};

// ─── Complaints Database ──────────────────────────
const ComplaintsDB = {
    async add(complaint) {
        const id = generateId();
        const code = `CMP-${Math.floor(1000 + Math.random() * 9000)}`;
        const data = {
            id,
            complaintCode: code,
            ...complaint,
            status: 'Pending',
            teacherResponse: '',
            submittedAt: Date.now()
        };
        const complaints = Store.get('complaints') || [];
        complaints.push(data);
        Store.set('complaints', complaints);
        if (window.db) await FirebaseDB.save('complaints', id, data);
        return code;
    },
    getAll() { return Store.get('complaints') || []; },
    findById(id) { return this.getAll().find(c => c.id === id); },
    findByCode(code) { return this.getAll().find(c => c.complaintCode.toUpperCase() === code.toUpperCase()); },
    async updateStatus(id, status) {
        const complaints = this.getAll();
        const idx = complaints.findIndex(c => c.id === id);
        if (idx !== -1) {
            complaints[idx].status = status;
            Store.set('complaints', complaints);
            if (window.db) await FirebaseDB.save('complaints', id, complaints[idx]);
        }
    },
    async addResponse(id, response) {
        const complaints = this.getAll();
        const idx = complaints.findIndex(c => c.id === id);
        if (idx !== -1) {
            complaints[idx].teacherResponse = response;
            Store.set('complaints', complaints);
            if (window.db) await FirebaseDB.save('complaints', id, complaints[idx]);
        }
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('complaints');
        if (items.length) Store.set('complaints', items);
    }
};

// ─── Screen Time DB (screentime collection) ───────
const ScreenTimeDB = {
    /**
     * Move all legacy localStorage usage_* entries into Firestore.
     * Keys: usage_<studentID>_<YYYY-MM-DD> → { total, practice }
     */
    async migrateFromLocal() {
        if (!window.db || !window.localStorage) return;

        // Prevent repeated heavy migrations
        const doneFlag = localStorage.getItem('usage_migrated_v1');
        if (doneFlag === '1') return;

        try {
            const keys = Object.keys(localStorage);
            for (const key of keys) {
                if (!key.startsWith('usage_')) continue;
                const parts = key.split('_');
                if (parts.length < 3) continue;

                // usage_<studentID>_<date>
                const studentID = parts.slice(1, -1).join('_');
                const date = parts[parts.length - 1];

                let val;
                try {
                    val = JSON.parse(localStorage.getItem(key) || '{}');
                } catch {
                    val = {};
                }

                const totalTime = Number(val.total || 0);
                const practiceTime = Number(val.practice || 0);
                const docId = `${studentID}_${date}`;

                await FirebaseDB.set('screentime', docId, {
                    studentID,
                    date,
                    totalTime,
                    practiceTime,
                    updatedAt: Date.now()
                });
            }

            localStorage.setItem('usage_migrated_v1', '1');
        } catch (e) {
            console.error('ScreenTimeDB.migrateFromLocal failed', e);
        }
    },

    /**
     * Save a single day entry for a student into Firestore.
     */
    async saveDay(studentID, date, data) {
        if (!window.db || !studentID || !date) return;
        const totalTime = Number(data.total || data.totalTime || 0);
        const practiceTime = Number(data.practice || data.practiceTime || 0);
        const docId = `${studentID}_${date}`;

        try {
            await FirebaseDB.set('screentime', docId, {
                studentID,
                date,
                totalTime,
                practiceTime,
                updatedAt: Date.now()
            });
        } catch (e) {
            console.error('ScreenTimeDB.saveDay failed', e);
        }
    },

    /**
     * Pull all screentime documents from Firestore and hydrate localStorage usage_* keys
     * so that WellbeingTracker can continue to read from local cache on all views.
     */
    async syncFromFirebase() {
        if (!window.db || !window.localStorage) return;
        const items = await FirebaseDB.get('screentime');
        if (!items.length) return;

        items.forEach(item => {
            const studentID = item.studentID;
            const date = item.date;
            if (!studentID || !date) return;

            const key = `usage_${studentID}_${date}`;
            const payload = {
                total: Number(item.totalTime || 0),
                practice: Number(item.practiceTime || 0)
            };

            try {
                localStorage.setItem(key, JSON.stringify(payload));
            } catch (e) {
                console.error('ScreenTimeDB.syncFromFirebase localStorage error', e);
            }
        });
    }
};

// ─── Online Status DB (onlineStatus collection) ────
const OnlineStatusDB = {
    /**
     * Migrate legacy localStorage status_* entries into Firestore.
     * Keys: status_<username> → { online, lastSeen, todayLoginTime? }
     */
    async migrateFromLocal() {
        if (!window.db || !window.localStorage) return;

        const doneFlag = localStorage.getItem('status_migrated_v1');
        if (doneFlag === '1') return;

        try {
            const keys = Object.keys(localStorage);
            for (const key of keys) {
                if (!key.startsWith('status_')) continue;
                const username = key.slice('status_'.length);

                let val;
                try {
                    val = JSON.parse(localStorage.getItem(key) || '{}');
                } catch {
                    val = {};
                }

                const online = !!val.online;
                const lastSeen = val.lastSeen || Date.now();
                const todayLoginTime = val.todayLoginTime || lastSeen;

                // Try to resolve a stable UID for this username
                let uid = username;
                try {
                    const student = UserDB.findStudent(username);
                    if (student && student.uid) uid = student.uid;
                } catch {
                    // ignore lookup errors, fall back to username as ID
                }

                await FirebaseDB.set('onlineStatus', uid, {
                    uid,
                    username,
                    online,
                    lastSeen,
                    todayLoginTime
                });
            }

            localStorage.setItem('status_migrated_v1', '1');
        } catch (e) {
            console.error('OnlineStatusDB.migrateFromLocal failed', e);
        }
    },

    /**
     * Sync onlineStatus from Firestore into local cache for dashboards
     * that still rely on Store.get('status_<username>').
     */
    async syncFromFirebase() {
        if (!window.db || !window.localStorage) return;
        const items = await FirebaseDB.get('onlineStatus');
        if (!items.length) return;

        items.forEach(item => {
            const username = item.username;
            if (!username) return;
            const payload = {
                online: !!item.online,
                lastSeen: item.lastSeen || 0,
                todayLoginTime: item.todayLoginTime || 0
            };
            try {
                Store.set('status_' + username, payload);
            } catch (e) {
                console.error('OnlineStatusDB.syncFromFirebase localStorage error', e);
            }
        });
    }
};

// ─── Announcements DB ─────────────────────────────
const AnnouncementsDB = {
    KEY: 'dnya_announcements',
    getAll() {
        return Store.get(this.KEY, []);
    },
    save(arr) {
        Store.set(this.KEY, arr);
    },
    /**
     * Normalize an announcement object to the canonical shape and
     * ensure it has all required fields for Firestore.
     */
    _normalize(raw) {
        if (!raw) return null;
        const id = raw.id || generateId();
        const createdAt =
            raw.createdAt ||
            raw.date ||
            new Date().toISOString();
        const createdBy = raw.createdBy || raw.author || '';

        const data = {
            id,
            title: raw.title || '',
            message: raw.message || '',
            audience: raw.audience || 'Both',
            createdBy,
            createdAt,
            pinned: !!raw.pinned
        };

        // Backwards‑compat fields for existing UI code
        data.author = createdBy;
        data.date = createdAt;

        return data;
    },
    add(announcement) {
        const arr = this.getAll();
        const norm = this._normalize(announcement);
        const existingIdx = arr.findIndex(a => a.id === norm.id);
        if (existingIdx > -1) arr[existingIdx] = norm;
        else arr.unshift(norm);
        this.save(arr);
        if (window.db) FirebaseDB.set('announcements', norm.id, norm);
        return norm;
    },
    deleteById(id) {
        let arr = this.getAll();
        arr = arr.filter(a => a.id !== id);
        this.save(arr);
        if (window.db) FirebaseDB.delete('announcements', id);
    },
    /**
     * One‑time migration of legacy announcements from localStorage to Firestore.
     */
    async migrateFromLocal() {
        if (!window.db) return;
        const legacy = Store.get(this.KEY, []);
        if (!Array.isArray(legacy) || legacy.length === 0) return;

        for (const item of legacy) {
            try {
                const norm = this._normalize(item);
                await FirebaseDB.set('announcements', norm.id, norm);
            } catch (e) {
                console.error('Error migrating announcement', item && item.id, e);
            }
        }
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('announcements');
        if (items.length) {
            const normalized = items.map(it => this._normalize(it));
            this.save(normalized);
        }
    },
    /**
     * Subscribe to all announcements in real time using onSnapshot.
     * Keeps local cache in sync and invokes the callback with the array.
     */
    subscribeAll(callback) {
        if (!window.db) {
            const current = this.getAll();
            if (typeof callback === 'function') callback(current);
            return null;
        }
        return db.collection('announcements').onSnapshot(snapshot => {
            const items = [];
            snapshot.forEach(doc => {
                const data = doc.data() || {};
                data.id = data.id || doc.id;
                items.push(this._normalize(data));
            });
            this.save(items);
            if (typeof callback === 'function') callback(items);
        }, err => {
            console.error('Announcements onSnapshot error:', err);
        });
    }
};

// ─── Fees DB ──────────────────────────────────────
const FeesDB = {
    KEY: 'dnya_fees',
    saveLocal(uid, data) {
        const all = Store.get(this.KEY, {});
        all[uid] = data;
        Store.set(this.KEY, all);
    },
    getLocal(uid) {
        return Store.get(this.KEY, {})[uid] || null;
    },
    /**
     * Migrate any legacy fee data stored in localStorage to Firestore.
     * - Moves data from the `dnya_fees` map
     * - Also moves `student.fees` from the students cache (if present)
     */
    async migrateFromLocal() {
        if (!window.db) return;

        // 1) Migrate from central local map (dnya_fees)
        const localMap = Store.get(this.KEY, {});
        for (const uid of Object.keys(localMap)) {
            const fee = localMap[uid] || {};
            try {
                await FirebaseDB.set('fees', uid, {
                    uid,
                    totalFee: Number(fee.totalFee ?? fee.total ?? 0) || 0,
                    paidAmount: Number(fee.paidAmount ?? fee.paid ?? 0) || 0,
                    remainingAmount: Number(
                        fee.remainingAmount ??
                        fee.pending ??
                        ((Number(fee.totalFee ?? fee.total ?? 0) || 0) - (Number(fee.paidAmount ?? fee.paid ?? 0) || 0))
                    ),
                    dueDate: fee.dueDate || '',
                    note: fee.note || '',
                    status: fee.status || 'Pending',
                    history: fee.history || [],
                    updatedAt: fee.updatedAt || Date.now()
                });
            } catch (e) {
                console.error('Error migrating fee doc from local cache for', uid, e);
            }
        }

        // 2) Migrate from per-student embedded fees (if any)
        if (typeof UserDB !== 'undefined' && UserDB.getStudents) {
            const students = UserDB.getStudents() || [];
            for (const s of students) {
                if (!s || !s.fees) continue;
                const uid = s.uid || s.username || s.email;
                if (!uid) continue;
                const fee = s.fees || {};
                try {
                    await FirebaseDB.set('fees', uid, {
                        uid,
                        totalFee: Number(fee.totalFee ?? fee.total ?? 0) || 0,
                        paidAmount: Number(fee.paidAmount ?? fee.paid ?? 0) || 0,
                        remainingAmount: Number(
                            fee.remainingAmount ??
                            fee.pending ??
                            ((Number(fee.totalFee ?? fee.total ?? 0) || 0) - (Number(fee.paidAmount ?? fee.paid ?? 0) || 0))
                        ),
                        dueDate: fee.dueDate || '',
                        note: fee.note || '',
                        status: fee.status || 'Pending',
                        history: fee.history || [],
                        updatedAt: Date.now()
                    });
                } catch (e) {
                    console.error('Error migrating embedded student fees for', uid, e);
                }
            }
        }
    },
    async save(uid, feeData) {
        // Ensure standard fields
        const data = {
            uid,
            totalFee: Number(feeData.totalFee) || 0,
            paidAmount: Number(feeData.paidAmount) || 0,
            remainingAmount: (Number(feeData.totalFee) || 0) - (Number(feeData.paidAmount) || 0),
            dueDate: feeData.dueDate || '',
            note: feeData.note || '',
            status: feeData.status || 'Pending',
            history: feeData.history || [],
            updatedAt: Date.now()
        };

        this.saveLocal(uid, data);
        if (window.db) {
            await FirebaseDB.set('fees', uid, data);
        }
    },
    subscribe(uid, callback) {
        if (!window.db) return null;
        return db.collection('fees').doc(uid).onSnapshot(doc => {
            if (doc.exists) {
                const data = doc.data();
                this.saveLocal(uid, data);
                callback(data);
            } else {
                callback(null);
            }
        });
    },
    async syncFromFirebase() {
        if (!window.db) return;
        const items = await FirebaseDB.get('fees');
        const all = {};
        items.forEach(item => { all[item.id] = item; });
        Store.set(this.KEY, all);
    },
    /**
     * Subscribe to all fee documents in real time.
     * Uses db.collection('fees').onSnapshot and keeps local cache in sync.
     */
    subscribeAll(callback) {
        if (!window.db) {
            const all = Store.get(this.KEY, {});
            if (typeof callback === 'function') callback(all);
            return null;
        }
        return db.collection('fees').onSnapshot(snapshot => {
            const all = {};
            snapshot.forEach(doc => {
                const data = doc.data() || {};
                all[doc.id] = { uid: doc.id, ...data };
            });
            Store.set(FeesDB.KEY, all);
            if (typeof callback === 'function') callback(all);
        }, err => {
            console.error('Error in fees onSnapshot listener:', err);
        });
    }
};

// ─── Global App Sync ──────────────────────────────
window.AppSync = async function () {
    console.log("AppSync starting...");
    // Wait for window.db to be available (it's loaded via module script)
    let attempts = 0;
    while (!window.db && attempts < 20) {
        await new Promise(r => setTimeout(r, 100)); // wait 100ms
        attempts++;
    }

    if (window.db) {
        try { await UserDB.syncFromFirebase(); } catch (e) { console.error("UserDB sync failed", e); }
        try { await TestsDB.syncFromFirebase(); } catch (e) { console.error("TestsDB sync failed", e); }
        try { await PracticeDB.syncFromFirebase(); } catch (e) { console.error("PracticeDB sync failed", e); }
        try { await ResultsDB.syncFromFirebase(); } catch (e) { console.error("ResultsDB sync failed", e); }
        try { await AttendanceDB.syncFromFirebase(); } catch (e) { console.error("AttendanceDB sync failed", e); }
        try { await ParentStudentLinksDB.syncFromFirebase(); } catch (e) { console.error("ParentStudentLinksDB sync failed", e); }
        try { await MaterialsDB.syncFromFirebase(); } catch (e) { console.error("MaterialsDB sync failed", e); }
        try { await ComplaintsDB.syncFromFirebase(); } catch (e) { console.error("ComplaintsDB sync failed", e); }
        try {
            // Move legacy local announcements into Firestore once, then hydrate cache.
            await AnnouncementsDB.migrateFromLocal();
            await AnnouncementsDB.syncFromFirebase();
        } catch (e) {
            console.error("AnnouncementsDB sync/migration failed", e);
        }
        try {
            // Move legacy per-day usage_* keys into Firestore screentime,
            // then hydrate local cache on all dashboards.
            await ScreenTimeDB.migrateFromLocal();
            await ScreenTimeDB.syncFromFirebase();
        } catch (e) {
            console.error("ScreenTimeDB sync/migration failed", e);
        }
        try {
            // Move legacy status_* keys into Firestore onlineStatus,
            // then hydrate local cache for dashboards.
            await OnlineStatusDB.migrateFromLocal();
            await OnlineStatusDB.syncFromFirebase();
        } catch (e) {
            console.error("OnlineStatusDB sync/migration failed", e);
        }
        try {
            // First move any legacy local fee data into Firestore,
            // then hydrate the local cache from the canonical Firestore collection.
            await FeesDB.migrateFromLocal();
            await FeesDB.syncFromFirebase();
        } catch (e) {
            console.error("FeesDB sync/migration failed", e);
        }
        console.log("AppSync complete.");
    } else {
        console.warn("Firebase not available, using local data.");
    }
};

// ─── Formatters ───────────────────────────────────
function nameToUsername(name) {
    return name.trim().replace(/\s+/g, '') + '@Dnyanadhi';
}
function usernameToInitial(username) {
    return username.charAt(0).toUpperCase();
}
function getDisplayName(username) {
    return username.replace('@Dnyanadhi', '').replace(/@.*/, '');
}
function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function formatDate(ts) {
    return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── Seed Demo Data ───────────────────────────────
// seedDemoData has been removed to start with a clean state.

// ─── Show/hide password toggle ────────────────────
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.toggle-pwd').forEach(btn => {
        btn.addEventListener('click', () => {
            const inp = btn.closest('.input-wrap').querySelector('input');
            if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
        });
    });
});
