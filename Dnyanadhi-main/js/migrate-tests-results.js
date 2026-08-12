/* ================================================
   Dnyanadhi Institute – Tests & Results Migrator
   ================================================ */

async function migrateTestsAndResults() {
    console.log("🚀 Starting Tests & Results migration...");

    if (!window.db || !window.TestsDB || !window.ResultsDB) {
        console.error("❌ Firebase, TestsDB, or ResultsDB not initialized.");
        return;
    }

    // --- 1. Migrate Tests ---
    const tests = TestsDB.getAll();
    console.log(`🔍 Found ${tests.length} tests to migrate.`);
    let testSuccess = 0;
    for (const test of tests) {
        try {
            const id = test.id || generateId();
            await FirebaseDB.set('tests', id, {
                id: id,
                title: test.title || 'Untitled Test',
                subject: test.subject || 'General',
                questions: test.questions || [],
                createdBy: test.createdBy || 'unknown',
                createdAt: test.createdAt || test.date || Date.now(),
                course: test.course || '',
                duration: test.duration || 30
            });
            testSuccess++;
            console.log(`✅ Migrated Test: ${test.title}`);
        } catch (e) {
            console.error(`❌ Failed Test: ${test.title}`, e);
        }
    }

    // --- 2. Migrate Results ---
    const results = ResultsDB.getAll();
    console.log(`🔍 Found ${results.length} results to migrate.`);
    let resSuccess = 0;
    for (const res of results) {
        try {
            const id = res.id || generateId();
            await FirebaseDB.set('results', id, {
                id: id,
                studentID: res.studentID || res.student || 'unknown',
                testID: res.testID || res.testId || 'unknown',
                testTitle: res.testTitle || '',
                subject: res.subject || '',
                answers: res.answers || {},
                score: res.score || 0,
                total: res.total || 0,
                pct: res.pct || 0,
                submittedAt: res.submittedAt || res.date || Date.now(),
                autoSubmitted: res.autoSubmitted || false
            });
            resSuccess++;
            console.log(`✅ Migrated Result for: ${res.studentID || res.student}`);
        } catch (e) {
            console.error(`❌ Failed Result: ${res.id}`, e);
        }
    }

    console.log("========================================");
    console.log(`🏁 Migration Completed!`);
    console.log(`📊 Tests: ${testSuccess}/${tests.length}`);
    console.log(`📊 Results: ${resSuccess}/${results.length}`);
    console.log("========================================");
}

// Expose to window
window.migrateTestsAndResults = migrateTestsAndResults;
console.log("🛠️ Migration script loaded. Run 'migrateTestsAndResults()' to start.");
