import { isEncryptedBackup, createAndroidBackupCipher } from '../../app/services/backup-crypto';

/**
 * ASI-03: záloha v main je plaintext JSON (včetně tokenů) – tyto testy
 * hlídají nový formát v2 a to, že bez šifry nevznikne tichý plaintext.
 * Plný roundtrip encrypt→restore patří na zařízení (javax.crypto).
 */
describe('BackupCrypto (ASI-03)', () => {
    it('rozpozná šifrovanou obálku v2 a odmítne plaintext v1', () => {
        expect(isEncryptedBackup({ version: 2, encrypted: true, data: 'x', salt: 'y' })).toBe(true);
        expect(isEncryptedBackup({ version: 1, settings: {}, history: [] })).toBe(false);
        expect(isEncryptedBackup(null)).toBe(false);
        expect(isEncryptedBackup('{}')).toBe(false);
    });
    it('bez javax.crypto export selže nahlas, ne plaintextem', () => {
        expect(() => createAndroidBackupCipher()).toThrow(/javax\.crypto|zařízení/);
    });
});
