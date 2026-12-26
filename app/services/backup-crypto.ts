/**
 * BackupCrypto (ASI-03): šifrovaný formát zálohy v2.
 * Zjištění z kódu main: BackupService.exportBackup() dnes vrací
 * plaintext JSON včetně webhookAuth, IFTTT klíčů a HA tokenů v akcích –
 * záloha tedy šifrovaná NENÍ. Tento modul definuje obálku v2 a
 * rozhraní šifry; na Androidu se použije javax.crypto (AES/GCM +
 * PBKDF2WithHmacSHA256, vzor HMAC v command-processor.ts), v testech
 * injektovaná implementace. Bez dostupné šifry se export odmítne –
 * nikdy se tiše nevrátí plaintext.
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
export const isEncryptedBackup = (v: unknown): v is EncryptedBackupEnvelope =>
    !!v && typeof v === 'object'
    && (v as any).version === 2 && (v as any).encrypted === true
    && typeof (v as any).data === 'string' && typeof (v as any).salt === 'string';

/**
 * Android implementace přes javax.crypto. V runtime bez Java API
 * (Jest/Node) vyhazuje – volající musí export odmítnout, ne degradovat
 * na plaintext. Heslo se nikam neukládá ani neloguje.
 */
export function createAndroidBackupCipher(): BackupCipher {
    const g: any = globalThis as any;
    const javax = g?.javax?.crypto;
    if (!javax?.Cipher || !javax?.SecretKeyFactory) {
        throw new Error('Šifrování zálohy není v tomto runtime dostupné (chybí javax.crypto).');
    }
    // Implementace na zařízení: PBKDF2WithHmacSHA256 (210 000 iterací,
    // 256bit klíč) + AES/GCM/NoPadding, náhodný salt/IV přes SecureRandom,
    // base64 přes android.util.Base64. Ověřit na zařízení (blokátor ASI-03).
    throw new Error('createAndroidBackupCipher: dokončit a ověřit na zařízení před vydáním.');
}
