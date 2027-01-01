package app.trainy.services

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import app.trainy.BuildConfig
import app.trainy.store.Prefs
import app.trainy.core.tr
import kotlinx.coroutines.CompletableDeferred
import java.security.SecureRandom
import android.util.Base64

/**
 * Sign in with Apple on Android, through Apple's web flow (the user chose
 * Apple on Android too). A Custom Tab opens Apple's page; Apple posts the
 * answer to the backend (`/v1/auth/apple/android`), which redirects to
 * `trainy://auth/apple?...`; MainActivity hands that link to [handle].
 *
 * The `state` sent to Apple is kept on disk too: Android may end Trainy's
 * process while the Custom Tab is open, and the answer must still be
 * accepted when it comes back to a fresh process.
 */
object AppleSignIn {
    data class Credential(val identityToken: String, val authorizationCode: String?)

    class Failure(message: String) : Exception(message)

    private val redirect get() = "${BuildConfig.SERVER}/v1/auth/apple/android"
    private const val KEY_STATE = "appleSignInState"
    private const val KEY_STARTED = "appleSignInStartedAt"
    /** An answer this long after the page opened is not accepted. */
    private const val MAX_AGE_MS = 30 * 60 * 1000L

    private var state: String? = null
    private var waiting: CompletableDeferred<Credential>? = null

    /** Opens Apple's sign-in page and waits for the answer. Throws [Failure] or cancellation. */
    suspend fun signIn(context: Context): Credential {
        waiting?.cancel()
        val nonce = ByteArray(24).also { SecureRandom().nextBytes(it) }
        val newState = Base64.encodeToString(nonce, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        state = newState
        Prefs.defaults(context).edit().putString(KEY_STATE, newState).putLong(KEY_STARTED, System.currentTimeMillis()).apply()
        val deferred = CompletableDeferred<Credential>()
        waiting = deferred
        val uri = Uri.parse("https://appleid.apple.com/auth/authorize").buildUpon()
            .appendQueryParameter("client_id", BuildConfig.APPLE_SERVICES_ID)
            .appendQueryParameter("redirect_uri", redirect)
            .appendQueryParameter("response_type", "code id_token")
            .appendQueryParameter("response_mode", "form_post")
            // The email comes in Apple's identity token; Trainy keeps it only to answer support requests.
            .appendQueryParameter("scope", "email")
            .appendQueryParameter("state", newState)
            .build()
        CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(0xFF111319.toInt()).build())
            .setShowTitle(true)
            .build()
            .launchUrl(context, uri)
        return deferred.await()
    }

    /**
     * True when [uri] was Apple's answer (and it was handled). When nothing is
     * waiting for it any more (the process was restarted while Apple's page
     * was open), a good answer goes to [orphan] so the app can finish signing in.
     */
    fun handle(context: Context, uri: Uri, orphan: (Credential) -> Unit): Boolean {
        if (uri.scheme != "trainy" || uri.host != "auth") return false
        val prefs = Prefs.defaults(context)
        val expected = state ?: prefs.getString(KEY_STATE, null)
            ?.takeIf { System.currentTimeMillis() - prefs.getLong(KEY_STARTED, 0L) < MAX_AGE_MS }
        prefs.edit().remove(KEY_STATE).remove(KEY_STARTED).apply()
        val deferred = waiting
        waiting = null
        state = null

        val error = uri.getQueryParameter("error")
        val token = uri.getQueryParameter("id_token")
        val outcome: Result<Credential> = when {
            expected == null || uri.getQueryParameter("state") != expected -> Result.failure(Failure(tr("Sign in didn't finish. Please try again.")))
            error != null -> Result.failure(
                if (error == "user_cancelled_authorize") kotlinx.coroutines.CancellationException("cancelled")
                else Failure(tr("Apple couldn't sign you in (%@). Please try again.", error))
            )
            token.isNullOrEmpty() -> Result.failure(Failure(tr("Apple didn't send a sign-in token. Please try again.")))
            else -> Result.success(Credential(token, uri.getQueryParameter("code")))
        }
        if (deferred != null) {
            outcome.fold(deferred::complete, deferred::completeExceptionally)
        } else {
            outcome.getOrNull()?.let(orphan)
        }
        return true
    }

    /** The user came back to the app without finishing (closed the tab). */
    fun cancelIfWaiting() {
        waiting?.cancel()
        waiting = null
    }
}
