import { randomBytes } from 'crypto';

const PASSWORD_CHARSET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
const TEAM_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Membuat password acak yang aman secara kriptografis (12 karakter).
 */
export function generateRandomPassword(length = 12): string {
  const bytes = randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += PASSWORD_CHARSET[bytes[i] % PASSWORD_CHARSET.length];
  }
  return result;
}

/**
 * Membuat kode tim unik (6 karakter huruf kapital & angka tanpa karakter ambigu).
 */
export function generateTeamCode(length = 6): string {
  const bytes = randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += TEAM_CODE_CHARSET[bytes[i] % TEAM_CODE_CHARSET.length];
  }
  return result;
}
