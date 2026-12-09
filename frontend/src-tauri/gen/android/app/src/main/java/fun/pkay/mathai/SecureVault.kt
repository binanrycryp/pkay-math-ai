package `fun`.pkay.mathai

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keystore-backed storage for the session token.
 *
 * A single AES-256-GCM key is generated inside the Android Keystore (it can never be
 * exported, even by the app itself). Values are encrypted before they reach
 * SharedPreferences, so a backup, a rooted copy of the app data directory or a
 * `run-as` dump only ever contains ciphertext. Deleting the key (app uninstall,
 * "clear storage", or `clear`) makes every stored value unrecoverable.
 */
object SecureVault {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val ALIAS = "pkay_secure_v1"
    private const val PREFS = "pkay_secure_store"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128
    private const val MAX_VALUE_CHARS = 8192

    private fun secretKey(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        val existing = store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                // The device credential is optional here: the app-level biometric gate
                // decides when to ask for it, so the vault keeps working headless.
                .setUserAuthenticationRequired(false)
                .build(),
        )
        return generator.generateKey()
    }

    @JvmStatic
    fun set(context: Context, key: String, value: String): Boolean {
        if (key.isEmpty() || value.length > MAX_VALUE_CHARS) return false
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey())
            val payload = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            prefs(context)
                .edit()
                .putString(slot(key), Base64.encodeToString(payload, Base64.NO_WRAP))
                .commit()
        } catch (_: Exception) {
            false
        }
    }

    @JvmStatic
    fun get(context: Context, key: String): String? {
        val encoded = prefs(context).getString(slot(key), null) ?: return null
        return try {
            val payload = Base64.decode(encoded, Base64.NO_WRAP)
            if (payload.size <= 12) return null
            val iv = payload.copyOfRange(0, 12)
            val body = payload.copyOfRange(12, payload.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_BITS, iv))
            String(cipher.doFinal(body), Charsets.UTF_8)
        } catch (_: Exception) {
            // A wiped or rotated key means the value is gone for good: drop the slot.
            prefs(context).edit().remove(slot(key)).commit()
            null
        }
    }

    @JvmStatic
    fun delete(context: Context, key: String): Boolean =
        prefs(context).edit().remove(slot(key)).commit()

    @JvmStatic
    fun clear(context: Context): Boolean = prefs(context).edit().clear().commit()

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun slot(key: String): String = "v1:$key"
}
