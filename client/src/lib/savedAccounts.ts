import type { Session } from "@supabase/supabase-js";

/** Accounts offered under "Switch account", with their sessions, on this device. */
export type SavedAccount = {
  id: string;
  email?: string;
  name: string;
  session: Session;
};

const SAVED_ACCOUNTS_KEY = "iisc_saved_accounts";

export function readSavedAccounts(): SavedAccount[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_ACCOUNTS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function writeSavedAccounts(accounts: SavedAccount[]) {
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts));
}

/** Drop one account's saved session, so signing out really locks it. */
export function forgetSavedAccount(userId: string) {
  const accounts = readSavedAccounts();
  if (accounts.some((a) => a.id === userId)) writeSavedAccounts(accounts.filter((a) => a.id !== userId));
}
