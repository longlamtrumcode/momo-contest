// The trusted contact's number is kept in this browser; it is never sent to the server.
const KEY = 'shieldmate.trustedPhone';

export function cleanPhone(value) {
  const trimmed = String(value ?? '').trim();
  if (!/^\+?[\d\s.()-]+$/.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? `${trimmed.startsWith('+') ? '+' : ''}${digits}` : '';
}

export const smsLink = (phone, message) => `sms:${phone}?body=${encodeURIComponent(message)}`;

export function loadPhone() {
  try {
    return cleanPhone(window.localStorage.getItem(KEY));
  } catch {
    return '';
  }
}

export function savePhone(phone) {
  try {
    if (phone) window.localStorage.setItem(KEY, phone);
    else window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
