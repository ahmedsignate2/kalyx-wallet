jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-application', () => ({ getAndroidId: () => 'test' }));
import { findReferralCode, referralCode } from './referral';

describe('findReferralCode', () => {
  const code = referralCode('0x1234567890abcdef1234567890abcdef12345678');
  it('trouve le code copié par la page de téléchargement', () => {
    expect(findReferralCode(`Kalyx ${code}`)).toBe(code);
  });
  it('trouve le code dans un lien d’invitation', () => {
    expect(findReferralCode(`https://kalyxwallet.com/download?ref=${code}`)).toBe(code);
  });
  it('ignore un texte sans code valide', () => {
    expect(findReferralCode('Bonjour, voici mon adresse')).toBeNull();
    expect(findReferralCode('')).toBeNull();
  });
  it('accepte le code seul', () => {
    expect(findReferralCode(` ${code} `)).toBe(code);
  });
});
