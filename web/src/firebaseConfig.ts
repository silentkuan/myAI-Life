// Firebase core imports
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

// Your own Firebase project (used for sign-in only). These values are public by design; see README.
const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string,
  appId: env.VITE_FIREBASE_APP_ID as string,
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);

// Auth instance
export const auth = getAuth(app);

// Google OAuth provider
export const googleProvider = new GoogleAuthProvider();

export const isFirebaseEnabled = true;