/**
 * Supabase client.
 *
 * Keys are read from environment variables that you paste into .env yourself
 * (see .env.example). They are never written in code. The "anon" key is
 * designed to ship inside the app: what protects data is Row Level Security
 * in the database, not the secrecy of this key.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/**
 * True when the page was opened from a password reset link. Read here, at
 * start-up, because the Supabase client consumes the link and announces it
 * before any screen has had a chance to listen.
 */
export const openedFromRecoveryLink =
  Platform.OS === 'web' && typeof window !== 'undefined' && /[#&?]type=recovery(&|$)/.test(window.location.hash + window.location.search);

/** False until .env has both values. Screens use this to show setup help. */
export const isSupabaseConfigured = url.length > 0 && anonKey.length > 0;

/** Null when not configured, so the app can still open and explain what is missing. */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        // On the web, a password reset link returns to the app with a session in the URL.
        detectSessionInUrl: Platform.OS === 'web',
      },
    })
  : null;
