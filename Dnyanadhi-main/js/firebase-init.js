/* ================================================
   Dnyanadhi Institute – Firebase Initialization
   ================================================ */

// Import the functions you need from the SDKs you need
// (Using CDN imports for simplicity in this protoype)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, collection, getDocs, addDoc, setDoc, updateDoc, deleteDoc, doc, query, where } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyDUNvJFYXsBfm4uoBmrVrHtTe_ISpbpbfU",
    authDomain: "dnyanadhi-6005a.firebaseapp.com",
    projectId: "dnyanadhi-6005a",
    storageBucket: "dnyanadhi-6005a.firebasestorage.app"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// Export for use in other modules
window.db = db;
window.auth = auth;
window.fbCollection = collection;
window.fbGetDocs = getDocs;
window.fbAddDoc = addDoc;
window.fbSetDoc = setDoc;
window.fbUpdateDoc = updateDoc;
window.fbDeleteDoc = deleteDoc;
window.fbDoc = doc;
window.fbQuery = query;
window.fbWhere = where;

console.log("Firebase initialized successfully.");
