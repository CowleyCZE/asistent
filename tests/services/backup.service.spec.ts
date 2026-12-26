import { BackupService } from '../../app/services/backup.service';
import { BackupCipher, EncryptedBackupEnvelope } from '../../app/services/backup-crypto';

/**
 * ASI-03: export zálohy musí být šifrovaný heslem (formát v2),
 * plaintext export se nikdy nevrací. Šifra je injektovaná testovací
 * implementace (reverzibilní XOR + base64) – skutečná javax.crypto
 * implementace se ověřuje roundtripem na zařízení.
 */
const testCipher: BackupCipher = {
    encrypt(plaintext: string, password: string): EncryptedBackupEnvelope {
        if (!password) throw new Error('heslo');
        const xored = [...plaintext]
            .map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ password.charCodeAt(i % password.length)))
            .join('');
        return {
            version: 2,
            encrypted: true,
            kdf: 'PBKDF2WithHmacSHA256',
            iterations: 210000,
            cipher: 'AES/GCM/NoPadding',
            salt: 'c2FsdA==',
            iv: 'aXY=',
            data: Buffer.from(xored, 'binary').toString('base64'),
            exportedAt: new Date().toISOString()
        };
    },
    decrypt(envelope: EncryptedBackupEnvelope, password: string): string {
        const xored = Buffer.from(envelope.data, 'base64').toString('binary');
        const plain = [...xored]
            .map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ password.charCodeAt(i % password.length)))
            .join('');
        // Špatné heslo poznáme podle toho, že uvnitř není JSON payload v1.
        const parsed = JSON.parse(plain);
        if (!parsed || parsed.version !== 1) throw new Error('špatné heslo');
        return plain;
    }
};

describe('BackupService – šifrovaná záloha (ASI-03)', () => {
    const settings = {
        getSettings: () => ({ webhookAuth: 'tajny-token-123', actions: [] }),
        importSettings: jest.fn(() => true)
    };
    const history = {
        getHistory: () => [{ command: 'rozsviť' }],
        importHistory: jest.fn(() => true)
    };
    const logger = { error: jest.fn(), success: jest.fn(), warn: jest.fn(), info: jest.fn() };

    const makeService = () => new BackupService({
        settingsService: settings as any,
        historyService: history as any,
        logger: logger as any,
        cipher: testCipher
    });

    it('export bez hesla odmítne, plaintext nikdy nevrací', () => {
        expect(() => makeService().exportBackup('')).toThrow(/heslem/);
    });

    it('export je obálka v2 bez čitelného tokenu a jde obnovit heslem', () => {
        const svc = makeService();
        const exported = svc.exportBackup('spravne-heslo');
        expect(exported).not.toContain('tajny-token-123');
        const envelope = JSON.parse(exported);
        expect(envelope.version).toBe(2);
        expect(envelope.encrypted).toBe(true);

        const restored = svc.restoreFromJson(exported, 'spravne-heslo');
        expect(restored.success).toBe(true);
        expect(restored.warnings).toEqual([]);
        expect(settings.importSettings).toHaveBeenCalled();
        expect(history.importHistory).toHaveBeenCalled();
    });

    it('šifrovaná záloha bez hesla a se špatným heslem se neobnoví', () => {
        const svc = makeService();
        const exported = svc.exportBackup('spravne-heslo');
        expect(svc.restoreFromJson(exported).success).toBe(false);
        expect(svc.restoreFromJson(exported).errors.join(' ')).toMatch(/heslo/);
        expect(svc.restoreFromJson(exported, 'spatne-heslo').success).toBe(false);
    });

    it('stará plaintext záloha v1 se obnoví jen s varováním', () => {
        const svc = makeService();
        const legacy = JSON.stringify({
            version: 1,
            exportedAt: new Date().toISOString(),
            settings: { webhookAuth: 'x' },
            history: []
        });
        const restored = svc.restoreFromJson(legacy);
        expect(restored.success).toBe(true);
        expect(restored.warnings.join(' ')).toMatch(/nešifrovaném formátu/);
    });
});
