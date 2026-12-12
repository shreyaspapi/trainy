package app.trainy.store

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.core.DisplayUnits

/**
 * 24 or 12-hour times and km or miles. Port of `UnitsSettings` in
 * SettingsServices.swift. iOS keeps it in the App Group so the widget reads
 * it too; here it is in the "trainy" preferences (keys `unitsClock`,
 * `unitsDistance`), which the widget can read the same way:
 * `DisplayUnits.read(Defaults(Prefs.defaults(context)))`.
 */
class UnitsSettings private constructor(private val defaults: Defaults) {
    var units: DisplayUnits by mutableStateOf(DisplayUnits.read(defaults))
        private set

    /** Makes the formatters use the saved choice. */
    fun apply() {
        DisplayUnits.current = units
    }

    /** Saves a new choice and redraws everything that shows times and distances. */
    fun update(new: DisplayUnits, store: AppStore) {
        if (new == units) return
        units = new
        new.write(defaults)
        apply()
        store.reformat()
        // iOS: WidgetCenter.shared.reloadAllTimelines()
        store.unitsChanged()
    }

    companion object {
        /** Swift `UnitsSettings.shared`; made by the store's init. */
        lateinit var shared: UnitsSettings
            private set

        @Synchronized
        fun setUp(context: Context): UnitsSettings {
            if (!::shared.isInitialized) shared = UnitsSettings(Defaults(Prefs.defaults(context)))
            return shared
        }
    }
}
