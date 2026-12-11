package app.trainy.services

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import app.trainy.BuildConfig
import kotlinx.coroutines.CompletableDeferred
import java.security.SecureRandom
import android.util.Base64

/**
 * Sign in with Apple on Android, through Apple's web flow (the user chose
 * Apple on Android too). A Custom Tab opens Apple's page; Apple posts the
 * answer to the backend (`/v1/auth/apple/android`), which redirects to
 * `trainy://auth/apple?...`; MainActivity hands that link to [handle].
 */
object AppleSignIn {
    data class Credential(val identityToken: String, val authorizationCode: String?)

    class Failure(message: String) : Exception(message)

    private const val REDIRECT = "https://api.trainy.co.in/v1/auth/apple/android"
    private var state: String? = null
    private var waiting: CompletableDeferred<Credential>? = null

    /** Opens Apple's sign-in page and waits for the answer. Throws [Failure] or cancellation. */
    suspend fun signIn(context: Context): Credential {
        waiting?.cancel()
        val nonce = ByteArray(24).also { SecureRandom().nextBytes(it) }
        val newState = Base64.encodeToString(nonce, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        state = newState
        val deferred = CompletableDeferred<Credential>()
        waiting = deferred
        val uri = Uri.parse("https://appleid.apple.com/auth/authorize").buildUpon()
            .appendQueryParameter("client_id", BuildConfig.APPLE_SERVICES_ID)
            .appendQueryParameter("redirect_uri", REDIRECT)
            .appendQueryParameter("response_type", "code id_token")
            .appendQueryParameter("response_mode", "form_post")
            .appendQueryParameter("state", newState)
            .build()
        CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(0xFF111319.toInt()).build())
            .setShowTitle(true)
            .build()
            .launchUrl(context, uri)
        return deferred.await()
    }

    /** True when [uri] was Apple's answer (and it was handled). */
    fun handle(uri: Uri): Boolean {
        if (uri.scheme != "trainy" || uri.host != "auth") return false
        val deferred = waiting ?: return true
        val error = uri.getQueryParameter("error")
        val token = uri.getQueryParameter("id_token")
        when {
            uri.getQueryParameter("state") != state -> deferred.completeExceptionally(Failure("Sign in didn't finish. Please try again."))
            error != null -> deferred.completeExceptionally(
                if (error == "user_cancelled_authorize") kotlinx.coroutines.CancellationException("cancelled")
                else Failure("Apple couldn't sign you in ($error). Please try again.")
            )
            token.isNullOrEmpty() -> deferred.completeExceptionally(Failure("Apple didn't send a sign-in token. Please try again."))
            else -> deferred.complete(Credential(token, uri.getQueryParameter("code")))
        }
        waiting = null
        state = null
        return true
    }

    /** The user came back to the app without finishing (closed the tab). */
    fun cancelIfWaiting() {
        waiting?.cancel()
        waiting = null
    }
}
