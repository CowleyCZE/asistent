import { isEncryptedBackup, createAndroidBackupCipher } from '../../app/services/backup-crypto';

/**
 * ASI-03: záloha v1 byla plaintext JSON (včetně tokenů) – tyto testy
 * hlídají formát v2 a to, že bez šifry nevznikne tichý plaintext.
 * Plný roundtrip přes javax.crypto patří na zařízení.
 */
describe('BackupCrypto (ASI-03)', () => {
    it('rozpozná šifrovanou obálku v2 a odmítne plaintext v1', () => {
        expect(isEncryptedBackup({
            version: 2, encrypted: true, data: 'x', salt: 'y', iv: 'z'
        })).toBe(true);
        expect(isEncryptedBackup({ version: 1, settings: {}, history: [] })).toBe(false);
        expect(isEncryptedBackup(null)).toBe(false);
        expect(isEncryptedBackup('{}')).toBe(false);
    });
    it('bez javax.crypto export selže nahlas, ne plaintextem', () => {
        expect(() => createAndroidBackupCipher()).toThrow(/javax\.crypto/);
    });
});
