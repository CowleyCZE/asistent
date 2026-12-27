import {
    isEncryptedBackup, createAndroidBackupCipher, resolveBackupIterations,
    BACKUP_KDF_ITERATIONS, BACKUP_KDF_MAX_ITERATIONS
} from '../../app/services/backup-crypto';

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
    it('iterace z obálky mají horní hranici (podvržený soubor obnovu nezasekne)', () => {
        expect(resolveBackupIterations(undefined)).toBe(BACKUP_KDF_ITERATIONS);
        expect(resolveBackupIterations(BACKUP_KDF_ITERATIONS)).toBe(BACKUP_KDF_ITERATIONS);
        expect(resolveBackupIterations(BACKUP_KDF_MAX_ITERATIONS)).toBe(BACKUP_KDF_MAX_ITERATIONS);
        expect(() => resolveBackupIterations(BACKUP_KDF_MAX_ITERATIONS + 1)).toThrow(/iterací/);
        expect(() => resolveBackupIterations(0)).toThrow(/iterací/);
        expect(() => resolveBackupIterations('210000')).toThrow(/iterací/);
    });
    it('bez javax.crypto export selže nahlas, ne plaintextem', () => {
        expect(() => createAndroidBackupCipher()).toThrow(/javax\.crypto/);
    });
});
