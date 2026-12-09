/**
 * Shared owner PIN contract for the shop's central cloud-sync endpoints.
 * The expected value stays server-side in SHOP_INVENTORY_PIN; the browser only
 * holds the owner's entered PIN for the lifetime of the current tab session.
 */
export const SHOP_INVENTORY_PIN_HEADER = 'x-shop-inventory-pin';
export const SHOP_INVENTORY_PIN_SESSION_KEY = 'motorboy:shop_inventory_pin_session_v1';
export const SHOP_INVENTORY_PIN_MAX_LENGTH = 256;

export type ShopInventoryPinCheck = 'valid' | 'invalid' | 'not_configured';

/**
 * Compare a supplied PIN without a direct early-exit string comparison.
 * Hashing first makes the comparison length fixed; only the digest is compared.
 */
export async function checkShopInventoryPin(
  expectedValue: unknown,
  suppliedValue: unknown,
): Promise<ShopInventoryPinCheck> {
  const expected = typeof expectedValue === 'string' ? expectedValue.trim() : '';
  const supplied = typeof suppliedValue === 'string' ? suppliedValue.trim() : '';

  if (!expected) return 'not_configured';
  if (!supplied || expected.length > SHOP_INVENTORY_PIN_MAX_LENGTH || supplied.length > SHOP_INVENTORY_PIN_MAX_LENGTH) {
    return 'invalid';
  }

  try {
    const encoder = new TextEncoder();
    const [expectedHash, suppliedHash] = await Promise.all([
      globalThis.crypto.subtle.digest('SHA-256', encoder.encode(expected)),
      globalThis.crypto.subtle.digest('SHA-256', encoder.encode(supplied)),
    ]);
    const a = new Uint8Array(expectedHash);
    const b = new Uint8Array(suppliedHash);
    let difference = 0;
    for (let i = 0; i < a.length; i += 1) difference |= a[i] ^ b[i];
    return difference === 0 ? 'valid' : 'invalid';
  } catch {
    // Fail closed if Web Crypto is unavailable in the runtime.
    return 'invalid';
  }
}

export function loadShopInventoryPinFromSession(): string {
  try {
    if (typeof window === 'undefined') return '';
    return window.sessionStorage.getItem(SHOP_INVENTORY_PIN_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function saveShopInventoryPinToSession(value: string): boolean {
  const pin = typeof value === 'string' ? value.trim() : '';
  if (!pin || pin.length > SHOP_INVENTORY_PIN_MAX_LENGTH) return false;
  try {
    if (typeof window === 'undefined') return false;
    window.sessionStorage.setItem(SHOP_INVENTORY_PIN_SESSION_KEY, pin);
    return true;
  } catch {
    return false;
  }
}

export function clearShopInventoryPinFromSession(): void {
  try {
    if (typeof window !== 'undefined') window.sessionStorage.removeItem(SHOP_INVENTORY_PIN_SESSION_KEY);
  } catch {
    // Ignore unavailable or blocked session storage.
  }
}
