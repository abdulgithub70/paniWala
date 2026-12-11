// TODO: move these to the Setting table when an admin panel exists.
export const STALE_LOCATION_SEC = 90; // vendor hidden from customers if no update for this long
export const AUTO_OFFLINE_SEC = 600; // vendor forced offline after this long without any update
export const NEARBY_RADIUS_M = 3000;
export const MIN_PRICE_PAISE = 1000; // Rs 10 per can
export const MAX_PRICE_PAISE = 20000; // Rs 200 per can
export const MAX_SAVED_ADDRESSES = 10;

// ---- orders and dispatch ----
export const DEFAULT_PRICE_PAISE = 2000; // used only for the customer's estimate, Rs 20 per can
export const MAX_CANS_PER_ORDER = 20;
export const OFFER_TIMEOUT_SEC = 45; // how long one vendor has to accept
export const MAX_OFFER_ATTEMPTS = 5; // no longer used by dispatch, kept so old imports still compile
export const SEARCH_TIMEOUT_SEC = 900; // an order keeps searching for up to 15 minutes
export const REOFFER_COOLDOWN_SEC = 120; // a vendor who did not answer can be asked again after this
export const CART_SPEED_KMH = 3.5; // a vendor pushing a thela through narrow lanes

// ---- finishing orders when the vendor forgets the last buttons ----
export const AUTO_COMPLETE_ARRIVED_SEC = 600; // tapped "arrived" but never "delivered": completed after 10 minutes
export const AUTO_COMPLETE_ACTIVE_SEC = 1800; // tapped nothing after accepting: completed after 30 minutes

// ---- manual OTP (admin sends it by WhatsApp or SMS) ----
export const OTP_TTL_SEC = 600; // a code works for 10 minutes
export const OTP_MAX_ATTEMPTS = 5; // wrong guesses before the code is thrown away
export const OTP_RESEND_ALERT_SEC = 60; // asking again after this long rings the admin again (same code)
export const OTP_MAX_PER_HOUR = 5; // new codes per phone number per hour
