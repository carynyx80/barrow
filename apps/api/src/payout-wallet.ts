/** The server-held payout wallet. The key stays inside this module's closure; only the address leaves it. */
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { payoutKey } from "./env";

let acct: PrivateKeyAccount | null | undefined;
export function payoutAccount(): PrivateKeyAccount | null {
  if (acct === undefined) {
    const k = payoutKey();
    acct = k ? privateKeyToAccount(k) : null;
  }
  return acct;
}
/** Lowercase payout address, or null when no (valid) key is configured. */
export const payoutAddress = (): string | null => payoutAccount()?.address.toLowerCase() ?? null;

/** Test hook. */
export function setPayoutAccountForTests(a: PrivateKeyAccount | null) {
  acct = a;
}
