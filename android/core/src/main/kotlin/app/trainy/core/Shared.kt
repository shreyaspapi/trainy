package app.trainy.core

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

// The non-UI part of Sources/TrainyShared/Shared.swift: what both the app and
// its widgets use. On iOS the widgets are a separate extension that reads an
// App Group container; on Android they run in the app's own process, so the
// "container" is a directory of the app's choosing (e.g. `context.filesDir`)
// and the shared defaults are the app's own `KeyValueStore`.

/** Where the app leaves the widget snapshot and the settings both sides read. */
object SharedContainer {
    /** Writes `snapshot` to `directory`/`WidgetSnapshot.fileName`, replacing the old one in one step. */
    fun writeSnapshot(snapshot: WidgetSnapshot, directory: File) {
        try {
            val data = TrainyJson.encodeToString(WidgetSnapshot.serializer(), snapshot).toByteArray()
            directory.mkdirs()
            val target = File(directory, WidgetSnapshot.fileName)
            val temporary = File.createTempFile(WidgetSnapshot.fileName, ".tmp", directory)
            try {
                temporary.writeBytes(data)
                Files.move(temporary.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
            } finally {
                temporary.delete()
            }
        } catch (_: Exception) {
            // As in Swift (`try?`): a snapshot that can't be written is skipped.
        }
    }

    /** The snapshot in `directory`, or null when there is none or it can't be read. */
    fun readSnapshot(directory: File): WidgetSnapshot? =
        try {
            val data = File(directory, WidgetSnapshot.fileName).readBytes()
            TrainyJson.decodeFromString(WidgetSnapshot.serializer(), data.decodeToString())
        } catch (_: Exception) {
            null
        }

    /**
     * Makes this process format times and distances the way the user picked
     * in Settings > Units and Time.
     */
    fun loadDisplayUnits(defaults: KeyValueStore) {
        DisplayUnits.current = DisplayUnits.read(from = defaults)
    }
}

object WidgetKinds {
    const val nextTrain = "NextTrain"
    const val myTrains = "MyTrains"
    const val arrival = "ArrivalAccessory"
    const val platform = "PlatformAccessory"
}

/**
 * Colours of the Lock Screen, Dynamic Island and widgets: the app's night
 * navy with signal yellow. ARGB, as Compose's `Color(Long)` takes them.
 */
object TrainyPalette {
    const val navy = 0xFF0B1530
    const val deepNavy = 0xFF070B18
    const val yellow = 0xFFFFD60A
    const val onYellow = 0xFF1A1400
    const val good = 0xFF30D158
    const val warn = 0xFFFF9F0A
    const val bad = 0xFFFF453A

    /** White at 16% opacity (alpha 0x29). */
    const val track = 0x29FFFFFFL

    /** Green on time, orange late, red an hour late or cancelled. */
    fun color(state: TrainLiveState): Long {
        if (state.status == TrainLiveState.Status.cancelled || state.delayMinutes >= 60) return bad
        return if (state.delayMinutes > 0) warn else good
    }
}
