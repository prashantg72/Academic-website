// firebase-config.js
// Initialize Firebase with the provided configuration
const firebaseConfig = {
    apiKey: 'AIzaSyCLi-Y48TxP5hxbAk_5i1a8dVNeFlCZHow',
    authDomain: 'dnyanadhi-1c38c.firebaseapp.com',
    projectId: 'dnyanadhi-1c38c',
    storageBucket: 'dnyanadhi-1c38c.firebasestorage.app',
    messagingSenderId: '810871410931',
    appId: '1:810871410931:web:ecbb6a95d33731cdbce786'
};

// Initialize Firebase using the compat version for global access
firebase.initializeApp(firebaseConfig);

// Make auth and db globally available
window.auth = firebase.auth();
window.db = firebase.firestore();
