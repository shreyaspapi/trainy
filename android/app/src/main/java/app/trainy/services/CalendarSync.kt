package app.trainy.services

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import app.trainy.core.CalendarEventDraft
import app.trainy.core.CalendarPlan
import app.trainy.core.IST
import app.trainy.store.AppStore
import app.trainy.store.Defaults
import app.trainy.store.Prefs
import app.trainy.core.tr
import java.time.Instant

/**
 * Adds an event to the user's calendar for each upcoming train in My Trains,
 * once. Port of the iOS `CalendarSync` (SettingsServices.swift) over the
 * calendar provider. The READ/WRITE_CALENDAR permission is asked for by the
 * Calendar Sync page; it then calls [turnOn]. Events are never moved or
 * removed afterwards, which is why their times are the timetable's and the
 * notes say so.
 */
@SuppressLint("StaticFieldLeak") // Holds the application context only.
object CalendarSync {
    /** The switch on the Calendar Sync page. */
    var isOn by mutableStateOf(false)
        private set
    /** True when Trainy may write to the calendar. */
    var canWrite by mutableStateOf(false)
        private set
    /** Trains added to the calendar so far. */
    var addedCount by mutableIntStateOf(0)
        private set
    /** Something to tell the user, shown on the Calendar Sync page. */
    var problem by mutableStateOf<String?>(null)
        private set

    /** The permissions the Calendar Sync page asks for before [turnOn]. */
    val permissions = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

    private lateinit var context: Context
    private lateinit var defaults: Defaults
    /** Saved trip ids that already have an event. */
    private var added: Set<String> = emptySet()

    private object Keys {
        const val ON = "calendarSyncOn"
        const val ADDED = "calendarSyncAdded"
    }

    /** Called once from `AppServices.install`. */
    fun attach(context: Context) {
        if (::context.isInitialized) return
        this.context = context.applicationContext
        defaults = Defaults(Prefs.defaults(this.context))
        isOn = defaults.bool(Keys.ON)
        refreshAccess()
        val saved = defaults.stringArray(Keys.ADDED).orEmpty().toSet()
        added = CalendarPlan.prune(saved, today = IST.isoDay(Instant.now()))
        addedCount = added.size
        if (added != saved) saveAdded()
    }

    /** After the permission was answered: turns on and adds every upcoming train, or stays off when refused. */
    fun turnOn(store: AppStore) {
        problem = null
        refreshAccess()
        if (!canWrite) {
            // The page explains how to allow it in Settings.
            switchTo(false)
            return
        }
        switchTo(true)
        addMissing(store)
    }

    /** Stops adding trains. Events already added stay in the calendar. */
    fun turnOff() {
        switchTo(false)
        problem = null
    }

    /** Called whenever My Trains changes (see `AppServices`). */
    fun storeChanged(store: AppStore) {
        if (!::context.isInitialized || !isOn) return
        refreshAccess()
        if (!canWrite) return
        addMissing(store)
    }

    /** Calendar access may have changed in Settings. */
    fun refreshAccess() {
        if (!::context.isInitialized) return
        canWrite = permissions.all { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }
    }

    private fun switchTo(value: Boolean) {
        isOn = value
        defaults.set(value, Keys.ON)
    }

    private fun addMissing(store: AppStore) {
        val drafts = store.trips.mapNotNull { trip -> store.train(trip.id)?.let { CalendarPlan.draft(trip = trip, train = it) } }
        val pending = CalendarPlan.pending(drafts, added = added, now = Instant.now())
        if (pending.isEmpty()) return
        val calendar = defaultCalendar() ?: run {
            problem = tr("There's no calendar to add to. Add an account with a calendar in the Calendar app.")
            return
        }
        for (draft in pending) {
            if (insert(calendar, draft)) {
                added = added + draft.tripID
                problem = null
            } else {
                problem = tr("%@ couldn't be added to your calendar.", draft.title)
            }
        }
        addedCount = added.size
        saveAdded()
    }

    /** The primary writable calendar, else the first writable one that is shown. */
    @SuppressLint("MissingPermission")
    private fun defaultCalendar(): Long? = try {
        context.contentResolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.IS_PRIMARY, CalendarContract.Calendars.VISIBLE),
            "${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ?",
            arrayOf(CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR.toString()),
            null,
        )?.use { cursor ->
            var first: Long? = null
            while (cursor.moveToNext()) {
                val id = cursor.getLong(0)
                if (cursor.getInt(1) == 1) return@use id
                if (first == null && cursor.getInt(2) == 1) first = id
            }
            first
        }
    } catch (_: Exception) {
        null
    }

    @SuppressLint("MissingPermission")
    private fun insert(calendar: Long, draft: CalendarEventDraft): Boolean = try {
        val values = ContentValues().apply {
            put(CalendarContract.Events.CALENDAR_ID, calendar)
            put(CalendarContract.Events.TITLE, draft.title)
            put(CalendarContract.Events.DTSTART, draft.start.toEpochMilli())
            put(CalendarContract.Events.DTEND, draft.end.toEpochMilli())
            put(CalendarContract.Events.EVENT_TIMEZONE, IST.zone.id)
            put(CalendarContract.Events.EVENT_LOCATION, draft.location)
            // No URL field on Android: the link that opens the train goes in the notes.
            put(CalendarContract.Events.DESCRIPTION, "${draft.notes}\n${draft.url}")
        }
        context.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values) != null
    } catch (_: Exception) {
        false
    }

    private fun saveAdded() {
        defaults.setStringArray(added, Keys.ADDED)
    }
}
