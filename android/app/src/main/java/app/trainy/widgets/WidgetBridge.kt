package app.trainy.widgets

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.trainy.core.SharedContainer
import app.trainy.core.WidgetSnapshot
import app.trainy.core.WidgetTrain
import app.trainy.core.timeIntervalSince1970
import app.trainy.core.widgetBooking
import app.trainy.services.LiveUpdateCenter
import app.trainy.store.AppStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant
import java.util.concurrent.TimeUnit

/**
 * Leaves the saved trains where the widgets read them (iOS: the App Group
 * container), and redraws the widgets. Port of the iOS `WidgetBridge`.
 * The widgets run in the app's process, so the "container" is a folder in
 * the app's files.
 */
object WidgetBridge {
    private var lastWritten: List<WidgetTrain>? = null
    private var lastWrite: Instant = Instant.EPOCH
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun directory(context: Context): File = File(context.filesDir, "widgets")

    /** What the app last wrote; null before the first write. */
    fun read(context: Context): WidgetSnapshot? = SharedContainer.readSnapshot(directory(context))

    /** Called whenever the trains change (see `AppServices`). Main thread. */
    fun storeChanged(context: Context, store: AppStore) {
        // A train without a reading yet would be missing from the snapshot,
        // and the widget would say "No trains coming up". Keep the last one.
        if (store.tripsIncomplete) return
        val now = Instant.now()
        val trains = store.trips.mapNotNull { trip ->
            val train = store.train(trip.id) ?: return@mapNotNull null
            // Confirmed or WL 12, for the Next train and My Trains widgets.
            WidgetTrain.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode, now = now).copy(
                booking = trip.widgetBooking?.text,
                bookingConfirmed = trip.widgetBooking?.confirmed,
            )
        }
        // The store refreshes every half minute; only write when something
        // shown changed, or every ten minutes for the progress bar.
        val key = trains.map { it.copy(state = it.state.essentials) }
        if (key == lastWritten && now.epochSecond - lastWrite.epochSecond <= 600) return
        lastWritten = key
        lastWrite = now
        val snapshot = WidgetSnapshot(trains = trains, writtenAt = now.timeIntervalSince1970)
        val app = context.applicationContext
        scope.launch {
            SharedContainer.writeSnapshot(snapshot, directory(app))
            redraw(app)
        }
    }

    /** Redraws every widget from the snapshot (units changed, or the periodic refresh). */
    fun reload(context: Context) {
        val app = context.applicationContext
        scope.launch { redraw(app) }
    }

    suspend fun redraw(context: Context) {
        runCatching { NextTrainWidget().updateAll(context) }
        runCatching { MyTrainsWidget().updateAll(context) }
    }

    /** Keeps the countdowns (and the Live Update chip) right while the app is closed. */
    fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<WidgetRefreshWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("trainy-widgets", ExistingPeriodicWorkPolicy.KEEP, request)
    }
}

/** Every 15 minutes: redraws the widgets and the Live Update from what is already known. */
class WidgetRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        withContext(Dispatchers.Main) { LiveUpdateCenter.periodic() }
        WidgetBridge.redraw(applicationContext)
        return Result.success()
    }
}
