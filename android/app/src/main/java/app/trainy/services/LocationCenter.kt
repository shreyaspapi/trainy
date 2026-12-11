package app.trainy.services

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import app.trainy.core.Coordinate
import app.trainy.core.OnBoard
import app.trainy.core.Trip
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The phone's location, used on the phone only: to show the blue dot on the
 * map and to place your train exactly while you ride it (see `OnBoard`). It
 * is never sent to the Trainy server or anyone else, and never logged.
 *
 * Permission is "While using the app" only, and asked for the first time you
 * open a train that is running (the root asks through [onNeedPermission]). If
 * you say no, Trainy never asks again. Updates run only while a running train
 * is on the map and the app is open. Port of the iOS `LocationCenter`.
 */
class LocationCenter(private val context: Context) {
    enum class Demand { off, follow, ask }

    /** True while location updates are on, so the map can show the blue dot. */
    var isFollowing by mutableStateOf(false)
        private set
    /** The latest good fix, while following. */
    var location by mutableStateOf<Coordinate?>(null)
        private set

    /** Called once when a running train is opened and permission was never asked. */
    var onNeedPermission: (() -> Unit)? = null

    private val client = LocationServices.getFusedLocationProviderClient(context)
    private val prefs = context.getSharedPreferences("location", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var demand = Demand.off
    private var expiry: Job? = null

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val fix = result.lastLocation ?: return
            // Skip vague or stale fixes; a train moves a long way in two minutes.
            val ageSeconds = (System.currentTimeMillis() - fix.time) / 1000.0
            if (!fix.hasAccuracy() || fix.accuracy > 200 || ageSeconds > MAX_AGE) return
            if (!isFollowing) return
            val coordinate = Coordinate(latitude = fix.latitude, longitude = fix.longitude)
            val last = location
            if (last == null || OnBoard.distance(last, coordinate) >= MINIMUM_MOVE) location = coordinate
            expire(MAX_AGE - ageSeconds)
        }
    }

    val hasPermission: Boolean
        get() = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    private var asked: Boolean
        get() = prefs.getBoolean("asked", false)
        set(value) = prefs.edit().putBoolean("asked", value).apply()

    fun setDemand(value: Demand) {
        if (value == demand) return
        demand = value
        apply()
    }

    /** Call after the permission dialog closes, whatever the answer. */
    fun permissionAnswered() {
        asked = true
        apply()
    }

    /** True when the phone is on board this trip's train. */
    fun isOnBoard(trip: Trip): Boolean = location?.let { OnBoard.isOnBoard(trip, it) } ?: false

    /** The trip with its train at the phone's location when you are on board it. */
    fun placed(trip: Trip): Trip {
        val here = location ?: return trip
        return if (OnBoard.isOnBoard(trip, here)) OnBoard.placing(trip, here) else trip
    }

    @SuppressLint("MissingPermission")
    private fun apply() {
        if (demand == Demand.ask && !hasPermission && !asked) {
            asked = true
            onNeedPermission?.invoke()
            return
        }
        val run = demand != Demand.off && hasPermission
        if (run && !isFollowing) {
            isFollowing = true
            val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5_000).setMinUpdateIntervalMillis(2_000).build()
            runCatching { client.requestLocationUpdates(request, callback, Looper.getMainLooper()) }
        } else if (!run && isFollowing) {
            isFollowing = false
            client.removeLocationUpdates(callback)
            expiry?.cancel()
            location = null
        }
    }

    /** Forgets the location [seconds] from now unless a newer fix comes first. */
    private fun expire(seconds: Double) {
        expiry?.cancel()
        expiry = scope.launch {
            delay((seconds.coerceAtLeast(0.0) * 1000).toLong())
            location = null
        }
    }

    private companion object {
        /** A fix older than this no longer says where the phone is. */
        const val MAX_AGE = 120.0
        /** Smaller moves are not shown, so the map isn't redrawn every second. */
        const val MINIMUM_MOVE = 20.0
    }
}
