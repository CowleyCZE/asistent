/**
 * BackupCrypto (ASI-03): šifrovaný formát zálohy v2.
 *
 * Záloha v1 byla plaintext JSON včetně webhookAuth, IFTTT klíčů a HA
 * tokenů v akcích. Formát v2 je obálka šifrovaná heslem uživatele:
 * PBKDF2WithHmacSHA256 (210 000 iterací, 256bit klíč) + AES/GCM/NoPadding,
 * náhodný salt (16 B) a IV (12 B) přes SecureRandom, base64 přes
 * android.util.Base64. Heslo se nikam neukládá ani neloguje.
 *
 * Bez dostupné šifry (runtime bez javax.crypto, např. Jest/Node) se
 * export odmítne chybou – nikdy se tiše nevrátí plaintext. V testech
 * se injektuje vlastní BackupCipher.
 */
export interface EncryptedBackupEnvelope {
    version: 2;
    encrypted: true;
    kdf: 'PBKDF2WithHmacSHA256';
    iterations: number;
    cipher: 'AES/GCM/NoPadding';
    salt: string; // base64, 16 B náhodných
    iv: string;   // base64, 12 B náhodných
    data: string; // base64 ciphertext včetně GCM tagu
    exportedAt: string;
}

export interface BackupCipher {
    encrypt(plaintext: string, password: string): EncryptedBackupEnvelope;
    decrypt(envelope: EncryptedBackupEnvelope, password: string): string;
}

export const BACKUP_KDF_ITERATIONS = 210000;

/**
 * Horní hranice iterací přijatá při obnově. Počet iterací v obálce
 * pochází ze souboru zálohy, takže bez stropu by podvržený soubor
 * mohl obnovu zaseknout na libovolně dlouhém odvozování klíče.
 */
export const BACKUP_KDF_MAX_ITERATIONS = 1000000;

/** Ověří počet iterací z obálky; neplatný nebo příliš vysoký odmítne. */
export const resolveBackupIterations = (iterations: unknown): number => {
    if (iterations === undefined || iterations === null) {
        return BACKUP_KDF_ITERATIONS;
    }
    if (typeof iterations !== 'number' || !Number.isInteger(iterations)
        || iterations < 1 || iterations > BACKUP_KDF_MAX_ITERATIONS) {
        throw new Error('Nepodporovaný počet iterací v záloze.');
    }
    return iterations;
};

export const isEncryptedBackup = (v: unknown): v is EncryptedBackupEnvelope =>
    !!v && typeof v === 'object'
    && (v as any).version === 2 && (v as any).encrypted === true
    && typeof (v as any).data === 'string' && typeof (v as any).salt === 'string'
    && typeof (v as any).iv === 'string';

/**
 * Android implementace přes javax.crypto. V runtime bez Java API
 * vyhazuje – volající musí export odmítnout, ne degradovat na plaintext.
 * Roundtrip na reálném zařízení ověřuje vlastník (blokátor ASI-03).
 */
export function createAndroidBackupCipher(): BackupCipher {
    const g: any = globalThis as any;
    const javax = g?.javax?.crypto;
    const java = g?.java;
    const android = g?.android;
    if (!javax?.Cipher || !javax?.SecretKeyFactory || !java?.security?.SecureRandom
        || !android?.util?.Base64) {
        throw new Error('Šifrování zálohy není v tomto runtime dostupné (chybí javax.crypto).');
    }

    const NO_WRAP = 2; // android.util.Base64.NO_WRAP
    const ENCRYPT_MODE = 1; // javax.crypto.Cipher.ENCRYPT_MODE
    const DECRYPT_MODE = 2; // javax.crypto.Cipher.DECRYPT_MODE

    const randomBytes = (length: number): any => {
        const bytes = (Array as any).create('byte', length);
        new java.security.SecureRandom().nextBytes(bytes);
        return bytes;
    };

    const deriveKey = (password: string, salt: any, iterations: number): any => {
        const spec = new javax.spec.PBEKeySpec(
            new java.lang.String(password).toCharArray(), salt, iterations, 256);
        try {
            const factory = javax.SecretKeyFactory.getInstance('PBKDF2WithHmacSHA256');
            const keyBytes = factory.generateSecret(spec).getEncoded();
            return new javax.spec.SecretKeySpec(keyBytes, 'AES');
        } finally {
            if (typeof spec.clearPassword === 'function') {
                spec.clearPassword();
            }
        }
    };

    const runCipher = (mode: number, key: any, iv: any, input: any): any => {
        const cipher = javax.Cipher.getInstance('AES/GCM/NoPadding');
        cipher.init(mode, key, new javax.spec.GCMParameterSpec(128, iv));
        return cipher.doFinal(input);
    };

    return {
        encrypt(plaintext: string, password: string): EncryptedBackupEnvelope {
            if (!password) {
                throw new Error('Záloha musí být šifrovaná heslem – heslo nesmí být prázdné.');
            }
            const salt = randomBytes(16);
            const iv = randomBytes(12);
            const key = deriveKey(password, salt, BACKUP_KDF_ITERATIONS);
            const cipherBytes = runCipher(ENCRYPT_MODE, key, iv,
                new java.lang.String(plaintext).getBytes('UTF-8'));
            return {
                version: 2,
                encrypted: true,
                kdf: 'PBKDF2WithHmacSHA256',
                iterations: BACKUP_KDF_ITERATIONS,
                cipher: 'AES/GCM/NoPadding',
                salt: android.util.Base64.encodeToString(salt, NO_WRAP),
                iv: android.util.Base64.encodeToString(iv, NO_WRAP),
                data: android.util.Base64.encodeToString(cipherBytes, NO_WRAP),
                exportedAt: new Date().toISOString()
            };
        },
        decrypt(envelope: EncryptedBackupEnvelope, password: string): string {
            if (!password) {
                throw new Error('Šifrovaná záloha vyžaduje heslo.');
            }
            if (envelope.kdf !== 'PBKDF2WithHmacSHA256'
                || envelope.cipher !== 'AES/GCM/NoPadding') {
                throw new Error('Nepodporovaný formát šifrované zálohy.');
            }
            const salt = android.util.Base64.decode(envelope.salt, NO_WRAP);
            const iv = android.util.Base64.decode(envelope.iv, NO_WRAP);
            const data = android.util.Base64.decode(envelope.data, NO_WRAP);
            const iterations = resolveBackupIterations(envelope.iterations);
            const key = deriveKey(password, salt, iterations);
            let plainBytes: any;
            try {
                plainBytes = runCipher(DECRYPT_MODE, key, iv, data);
            } catch (e) {
                // GCM tag nesedí = špatné heslo nebo poškozená záloha.
                throw new Error('Zálohu se nepodařilo dešifrovat (špatné heslo nebo poškozený soubor).');
            }
            return '' + new java.lang.String(plainBytes, 'UTF-8');
        }
    };
}
