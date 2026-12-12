package app.trainy

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import app.trainy.services.AppleSignIn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import app.trainy.services.PushCenter
import androidx.compose.runtime.LaunchedEffect
import app.trainy.store.LocalAppStore
import app.trainy.ui.OpenRequest
import app.trainy.ui.RootScreen
import app.trainy.ui.components.NotificationAccess
import app.trainy.ui.theme.TrainyTheme

class MainActivity : ComponentActivity() {
    private var openRequest by mutableStateOf<OpenRequest?>(null)

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        NotificationAccess.markAsked(this)
        PushCenter.permissionAsked()
    }

    private val locationPermission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        TrainyApplication.instance.location.permissionAnswered()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Dark only, like the iOS app: light status and navigation bar icons.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val app = TrainyApplication.instance
        app.location.onNeedPermission = {
            locationPermission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }
        // Only a fresh start: after rotation, unfolding or a restored process the
        // intent was already handled, and a train link would open again each time.
        if (savedInstanceState == null) handle(intent)
        setContent {
            // Asked at the moments iOS asks (a train added, an alert switched on), on Android 13+,
            // and only once: after that the alert pages offer the way to Settings instead.
            val wantsNotifications = PushCenter.permissionWanted
            LaunchedEffect(wantsNotifications) {
                if (!wantsNotifications) return@LaunchedEffect
                if (android.os.Build.VERSION.SDK_INT >= 33 && !NotificationAccess.wasAsked(this@MainActivity)) {
                    notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    PushCenter.permissionAsked()
                }
            }
            TrainyTheme {
                CompositionLocalProvider(LocalAppStore provides app.store) {
                    RootScreen(
                        openRequest = openRequest,
                        onOpenHandled = { openRequest = null },
                        locationCenter = app.location,
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    override fun onResume() {
        super.onResume()
        // Back from Apple's page without an answer: the user closed it. (An answer
        // arrives in onNewIntent, before this, and has already been handled.)
        window.decorView.post { AppleSignIn.cancelIfWaiting() }
    }

    private fun handle(intent: Intent?) {
        intent ?: return
        // Debug builds only: `adb shell am start ... --ez debugPro true` unlocks Pro to test it before the Play products exist.
        if (BuildConfig.DEBUG && intent.hasExtra(EXTRA_DEBUG_PRO)) {
            TrainyApplication.instance.store.purchases.debugGrant(intent.getBooleanExtra(EXTRA_DEBUG_PRO, false))
            intent.removeExtra(EXTRA_DEBUG_PRO)
        }
        intent.getStringExtra(EXTRA_TRIP_ID)?.let { openRequest = OpenRequest.Train(it); intent.removeExtra(EXTRA_TRIP_ID); return }
        intent.getStringExtra(EXTRA_FRIEND_ID)?.let { openRequest = OpenRequest.Friend(it); intent.removeExtra(EXTRA_FRIEND_ID); return }
        val uri = intent.data ?: return
        // Handled once: a later onResume or recreation must not see it again.
        intent.data = null
        if (AppleSignIn.handle(this, uri, orphan = ::finishSignIn)) return
        if (uri.toString() == ADD_TRAIN_URL) { openRequest = OpenRequest.AddTrain; return }
        tripID(uri)?.let { openRequest = OpenRequest.Train(it) }
    }

    /** Apple answered after Android had restarted Trainy, so no screen is waiting: sign in here. */
    private fun finishSignIn(credential: AppleSignIn.Credential) {
        val store = TrainyApplication.instance.store
        lifecycleScope.launch {
            withContext(NonCancellable) {
                try {
                    store.signIn(credential.identityToken, credential.authorizationCode)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    store.accountNotice = "Sign in with Apple didn't finish. Please try again."
                }
            }
        }
    }

    companion object {
        const val EXTRA_TRIP_ID = "tripID"
        const val EXTRA_FRIEND_ID = "friendID"
        private const val EXTRA_DEBUG_PRO = "debugPro"
        /** The My Trains widget's "+": opens Add train. */
        const val ADD_TRAIN_URL = "trainy://add"

        /** `trainy://train/12951/2026-12-09` → the trip id "12951-2026-12-09" (see `PushTripRef`). */
        fun tripID(uri: Uri): String? {
            if (uri.scheme != "trainy" || uri.host != "train") return null
            val parts = uri.pathSegments
            return if (parts.size == 2) "${parts[0]}-${parts[1]}" else null
        }
    }
}
