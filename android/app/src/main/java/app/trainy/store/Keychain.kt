package app.trainy.store

import android.content.Context
import app.trainy.core.TrainyJson
import kotlinx.serialization.KSerializer

/**
 * Port of Keychain.swift: small secrets (the share key, the sign-in token)
 * kept apart from the "trainy" preferences, in a private SharedPreferences
 * file "secure". Values are JSON, like the Swift's `JSONEncoder` data.
 *
 * Unlike the iOS Keychain this does not survive uninstalling the app, and it
 * is not encrypted beyond the app's private storage. Exclude "secure.xml"
 * from Auto Backup (backup rules) to match `ThisDeviceOnly`.
 */
class Keychain(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun data(account: String): String? = prefs.getString(account, null)

    /** Stores `data`, or removes the item when it is null. */
    fun set(data: String?, account: String) {
        prefs.edit().apply { if (data == null) remove(account) else putString(account, data) }.apply()
    }

    fun <T> value(serializer: KSerializer<T>, account: String): T? =
        data(account)?.let { runCatching { TrainyJson.decodeFromString(serializer, it) }.getOrNull() }

    fun <T> setValue(value: T?, serializer: KSerializer<T>, account: String) =
        set(value?.let { TrainyJson.encodeToString(serializer, it) }, account)

    companion object {
        const val FILE = "secure"
    }
}
