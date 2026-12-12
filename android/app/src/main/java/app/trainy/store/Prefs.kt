package app.trainy.store

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import app.trainy.core.KeyValueStore
import app.trainy.core.TrainyJson
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.time.Instant

/**
 * `UserDefaults.standard` on Android: one SharedPreferences file, "trainy",
 * with the same keys the iOS app uses. Arrays, dictionaries and `Codable`
 * values (which UserDefaults keeps as plists or JSON `Data`) are kept as JSON
 * strings; dates as epoch milliseconds.
 */
object Prefs {
    const val FILE = "trainy"

    fun defaults(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
}

/** Typed access to a SharedPreferences file, in the shape of the UserDefaults calls the Swift makes. */
class Defaults(val prefs: SharedPreferences) : KeyValueStore {
    fun contains(key: String): Boolean = prefs.contains(key)

    override fun string(forKey: String): String? = prefs.getString(forKey, null)

    override fun set(value: String?, forKey: String) {
        prefs.edit().apply { if (value == null) remove(forKey) else putString(forKey, value) }.apply()
    }

    fun bool(key: String, default: Boolean = false): Boolean = prefs.getBoolean(key, default)
    fun set(value: Boolean, key: String) = prefs.edit().putBoolean(key, value).apply()

    fun int(key: String, default: Int = 0): Int = prefs.getInt(key, default)
    fun set(value: Int, key: String) = prefs.edit().putInt(key, value).apply()

    fun date(key: String): Instant? = if (prefs.contains(key)) Instant.ofEpochMilli(prefs.getLong(key, 0)) else null
    fun setDate(value: Instant?, key: String) {
        prefs.edit().apply { if (value == null) remove(key) else putLong(key, value.toEpochMilli()) }.apply()
    }

    fun stringArray(key: String): List<String>? = data(ListSerializer(String.serializer()), key)
    fun setStringArray(value: Collection<String>, key: String) = setData(value.toList(), ListSerializer(String.serializer()), key)

    fun intDictionary(key: String): Map<String, Int>? = data(MapSerializer(String.serializer(), Int.serializer()), key)
    fun setIntDictionary(value: Map<String, Int>, key: String) = setData(value, MapSerializer(String.serializer(), Int.serializer()), key)

    /** A `Codable` value kept as JSON (Swift `defaults.data(forKey:)` + `JSONDecoder`). Null when missing or unreadable. */
    fun <T> data(serializer: KSerializer<T>, key: String): T? =
        runCatching { prefs.getString(key, null) }.getOrNull()
            ?.let { runCatching { TrainyJson.decodeFromString(serializer, it) }.getOrNull() }

    fun <T> setData(value: T, serializer: KSerializer<T>, key: String) =
        set(TrainyJson.encodeToString(serializer, value), key)

    fun remove(key: String) = prefs.edit().remove(key).apply()
}

// MARK: - @AppStorage

/**
 * SwiftUI `@AppStorage(key)`: a value kept in the "trainy" preferences that
 * redraws every screen reading it when any of them changes it.
 */
@Composable
fun rememberPref(key: String, default: String): MutableState<String> =
    rememberPref(key, default, { getString(key, null) ?: default }, { putString(key, it) })

@Composable
fun rememberPref(key: String, default: Boolean): MutableState<Boolean> =
    rememberPref(key, default, { getBoolean(key, default) }, { putBoolean(key, it) })

@Composable
fun rememberPref(key: String, default: Int): MutableState<Int> =
    rememberPref(key, default, { getInt(key, default) }, { putInt(key, it) })

@Composable
private fun <T> rememberPref(
    key: String,
    default: T,
    read: SharedPreferences.() -> T,
    write: SharedPreferences.Editor.(T) -> Unit,
): MutableState<T> {
    val context = LocalContext.current
    val prefs = remember { Prefs.defaults(context) }
    val state = remember(key, default) {
        PrefState(mutableStateOf(runCatching { prefs.read() }.getOrDefault(default))) { prefs.edit().apply { write(it) }.apply() }
    }
    // Another screen (or the store) changed it.
    DisposableEffect(key) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { p, changed ->
            if (changed == key) state.state.value = runCatching { p.read() }.getOrDefault(default)
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return state
}

private class PrefState<T>(val state: MutableState<T>, private val save: (T) -> Unit) : MutableState<T> {
    override var value: T
        get() = state.value
        set(new) {
            state.value = new
            save(new)
        }

    override fun component1(): T = value
    override fun component2(): (T) -> Unit = { value = it }
}
