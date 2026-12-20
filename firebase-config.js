/*
 * US Books Hub — Firebase Realtime Database Hook (Future-Proof)
 * When ready to manage books & receive feedback live from Firebase:
 * 1. Set databaseUrl to your Firebase Realtime Database URL (e.g. "https://your-app-default-rtdb.firebaseio.com")
 * 2. Set enabled: true
 * Books stored at /books.json will merge/override automatically,
 * and user Feedback / Book Requests will save directly to /feedback.json!
 */
window.US_FIREBASE_CONFIG = {
  enabled: false,
  databaseUrl: ""
};
