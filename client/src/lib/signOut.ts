import type { User } from "@supabase/supabase-js";
import { clearLocalSession, supabase } from "@/lib/supabase";
import { disableBiometricLogin, isBiometricEnabled, isBiometricEnabledFor, storeRefreshToken } from "@/lib/biometricAuth";
import { forgetSavedAccount } from "@/lib/savedAccounts";

/**
 * Sign the current account out of this device. The caller reloads the page.
 *
 * With fingerprint sign-in on for this account, only the device forgets the
 * session: ending it on the server would kill the token the fingerprint
 * unlocks, and the next fingerprint sign-in could never work.
 */
export async function signOutOfDevice(user: User | null): Promise<void> {
  // The "Switch account" copy would let anyone back in without a fingerprint.
  if (user) forgetSavedAccount(user.id);

  if (isBiometricEnabledFor(user)) {
    const { data } = await supabase.auth.getSession();
    // No session to read (offline with an expired one): the stored token is
    // already the newest, it follows every rotation.
    if (!data.session || (await storeRefreshToken(data.session))) {
      await clearLocalSession();
      return;
    }
    await disableBiometricLogin();
  }

  // "local" when someone else's fingerprint is enrolled here, as before.
  await (isBiometricEnabled() ? supabase.auth.signOut({ scope: "local" }) : supabase.auth.signOut());
}
