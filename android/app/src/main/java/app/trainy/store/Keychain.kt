package app.trainy.store

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import app.trainy.core.TrainyJson
import kotlinx.serialization.KSerializer
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Port of Keychain.swift: small secrets (the share key, the sign-in token)
 * kept apart from the "trainy" preferences, in a private SharedPreferences
 * file "secure". Values are JSON, like the Swift's `JSONEncoder` data.
 *
 * Each value is sealed with AES-GCM under a key that lives in the Android
 * Keystore and never leaves it, stored as "v1:" + Base64(IV + ciphertext).
 * Values written in the clear by older builds are sealed the first time
 * they are read. "secure.xml" is also left out of backups (backup rules),
 * like the iOS item's `ThisDeviceOnly`: the key couldn't open it elsewhere.
 *
 * Unlike the iOS Keychain this does not survive uninstalling the app.
 */
class Keychain(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun data(account: String): String? {
        val stored = prefs.getString(account, null) ?: return null
        if (!stored.startsWith(PREFIX)) {
            // Written in the clear by an older build: sealed now, the clear copy replaced.
            seal(stored)?.let { prefs.edit().putString(account, it).apply() }
            return stored
        }
        return try {
            open(stored)
        } catch (_: AEADBadTagException) {
            // The key can't open it (the Keystore was reset): it is gone for good.
            prefs.edit().remove(account).apply()
            null
        } catch (_: IllegalArgumentException) {
            prefs.edit().remove(account).apply()
            null
        } catch (_: GeneralSecurityException) {
            // The Keystore failing for a moment: kept, to be read next time.
            null
        } catch (_: RuntimeException) {
            // The Keystore failing for a moment (ProviderException): kept, to be read next time.
            null
        }
    }

    /** Stores `data`, or removes the item when it is null. */
    fun set(data: String?, account: String) {
        // If the Keystore can't be used on this phone, the value is kept in the clear in the
        // app's private storage (as before), rather than losing the sign-in.
        prefs.edit().apply { if (data == null) remove(account) else putString(account, seal(data) ?: data) }.apply()
    }

    fun <T> value(serializer: KSerializer<T>, account: String): T? =
        data(account)?.let { runCatching { TrainyJson.decodeFromString(serializer, it) }.getOrNull() }

    fun <T> setValue(value: T?, serializer: KSerializer<T>, account: String) =
        set(value?.let { TrainyJson.encodeToString(serializer, it) }, account)

    /** "v1:" + Base64(IV + ciphertext), or null when the Keystore can't be used. */
    private fun seal(plain: String): String? = runCatching {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        PREFIX + Base64.getEncoder().encodeToString(cipher.iv + cipher.doFinal(plain.toByteArray(Charsets.UTF_8)))
    }.getOrNull()

    /** Throws when the value can't be opened. */
    private fun open(stored: String): String {
        val bytes = Base64.getDecoder().decode(stored.removePrefix(PREFIX))
        require(bytes.size > IV_SIZE)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, bytes, 0, IV_SIZE))
        return String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8)
    }

    companion object {
        const val FILE = "secure"
        private const val PREFIX = "v1:"
        private const val ALIAS = "trainy.keychain"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_SIZE = 12
        private const val TAG_BITS = 128

        /** The one key, made the first time it is needed (once, even with two callers at a time). */
        @Synchronized
        private fun key(): SecretKey {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build(),
                )
                generateKey()
            }
        }
    }
}
