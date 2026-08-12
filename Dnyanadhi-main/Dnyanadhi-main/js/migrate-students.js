/* ================================================
   Dnyanadhi Institute – Student Data Migrator
   ================================================ */

async function migrateStudentsToFirestore() {
    console.log("🚀 Starting student data migration...");

    if (!window.db || !window.UserDB) {
        console.error("❌ Firebase or UserDB not initialized.");
        return;
    }

    const students = UserDB.getStudents();
    if (!students.length) {
        console.warn("⚠️ No students found in localStorage to migrate.");
        return;
    }

    console.log(`found ${students.length} students to migrate.`);

    let successCount = 0;
    let errorCount = 0;

    for (const student of students) {
        try {
            // Ensure enrollmentDate exists
            if (!student.enrollmentDate) {
                student.enrollmentDate = new Date().toISOString();
            }

            // If the student doesn't have a UID (legacy), we use their username as the document ID
            // or email if available. Preferred is UID.
            const docId = student.uid || student.username || student.email;

            if (!docId) {
                console.warn("⚠️ Skipping student with no identifier:", student);
                continue;
            }

            await db.collection('students').doc(docId).set(student, { merge: true });

            // Also ensure they are in the 'users' collection for the login flow
            const userData = {
                uid: student.uid || docId,
                name: student.name,
                email: student.email || '',
                role: 'student',
                course: student.course || '',
                class: student.class || '',
                enrollmentDate: student.enrollmentDate,
                createdAt: student.createdAt || firebase.firestore.FieldValue.serverTimestamp()
            };
            await db.collection('users').doc(docId).set(userData, { merge: true });

            successCount++;
            console.log(`✅ Migrated: ${student.name || docId}`);
        } catch (error) {
            errorCount++;
            console.error(`❌ Failed to migrate ${student.name || 'unknown'}:`, error);
        }
    }

    console.log("========================================");
    console.log(`🏁 Migration Completed!`);
    console.log(`✅ Successfully migrated: ${successCount}`);
    console.log(`❌ Errors: ${errorCount}`);
    console.log("========================================");

    if (successCount > 0) {
        console.log("Note: You should now be able to see student data in Firestore.");
    }
}

// Expose to window for console usage
window.migrateStudentsToFirestore = migrateStudentsToFirestore;
console.log("🛠️ Migration script loaded. Run 'migrateStudentsToFirestore()' in the console to start.");
