package app.trainy.ui.account

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.services.AppleSignIn
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.theme.TrainyColors
import app.trainy.core.tr
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant

// Port of AccountViews.swift: the Sign in with Apple button and the Account
// card (Profile, Account Data), plus the two confirmations they share.

/**
 * Apple's white "Sign in with Apple" button (Figma apple-button.png). Opens
 * Apple's page in a Custom Tab ([AppleSignIn]), then signs in to Trainy with
 * what came back. Closing Apple's page is not an error; anything else shows
 * under the button. Trainy never asks Apple for the email.
 */
@Composable
fun SignInWithAppleButton(onSignedIn: () -> Unit, modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var working by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }

    fun signIn() {
        working = true
        failure = null
        scope.launch {
            try {
                val credential = AppleSignIn.signIn(context)
                // Like the Swift `Task`: once Apple answered, finish signing in even if this screen goes away.
                withContext(NonCancellable) { store.signIn(credential.identityToken, credential.authorizationCode) }
                onSignedIn()
            } catch (_: CancellationException) {
                // The user closed Apple's page.
            } catch (e: AppleSignIn.Failure) {
                failure = e.message ?: tr("Sign in with Apple did not finish. Please try again.")
            } catch (e: Exception) {
                failure = AppStore.describe(e)
            }
            working = false
        }
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(56.dp)
                .clip(CircleShape)
                .background(Color.White)
                .clickable(enabled = !working, role = Role.Button, onClickLabel = tr("Sign in with Apple"), onClick = ::signIn),
            contentAlignment = Alignment.Center,
        ) {
            Row(Modifier.alpha(if (working) 0.4f else 1f), verticalAlignment = Alignment.CenterVertically) {
                Icon(AppleLogo, null, tint = Color.Black, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(tr("Sign in with Apple"), color = Color.Black, fontSize = 17.sp, fontWeight = FontWeight.Medium)
            }
            if (working) CircularProgressIndicator(Modifier.size(24.dp), color = Color.Black, strokeWidth = 2.5.dp)
        }
        failure?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.fillMaxWidth())
        }
    }
}

/**
 * The Account card (Figma 56, 57): signed out, why to sign in and the Apple
 * button; signed in, when the backup last ran, Sign out and Delete account.
 */
@Composable
fun AccountCard(modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var editingEmail by rememberSaveable { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }

    TrainyCard(modifier, shape = RoundedCornerShape(20.dp)) {
        store.accountNotice?.let { notice ->
            Row(Modifier.padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Error, null, tint = TrainyColors.Late, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(notice, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late)
            }
        }
        if (store.isSignedIn) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(TrainyColors.OnTime.copy(alpha = 0.16f)),
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Rounded.Verified, null, tint = TrainyColors.OnTime) }
                Spacer(Modifier.width(14.dp))
                Column {
                    Text(tr("Signed in with Apple"), style = MaterialTheme.typography.titleMedium)
                    Text(syncText(store.lastSynced), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            HorizontalDivider(Modifier.padding(top = 12.dp))
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(enabled = !working, role = Role.Button) { editingEmail = true }
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(tr("Support email"), style = MaterialTheme.typography.bodyLarge)
                    Text(
                        store.accountEmail ?: tr("Add one so Trainy can reply when you ask for help."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Text(if (store.accountEmail == null) tr("Add") else tr("Edit"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
            HorizontalDivider()
            CardAction(tr("Sign out"), MaterialTheme.colorScheme.primary, enabled = !working) {
                working = true
                scope.launch {
                    withContext(NonCancellable) { store.signOut() }
                    working = false
                }
            }
            HorizontalDivider()
            CardAction(tr("Delete account"), MaterialTheme.colorScheme.error, enabled = !working) { confirmDelete = true }
            failure?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
        } else {
            Text(tr("Account"), style = MaterialTheme.typography.titleMedium)
            Text(
                tr("Back up your trains, friends and Passport, and get them back on a new phone."),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
            )
            SignInWithAppleButton(onSignedIn = {})
        }
    }

    if (editingEmail) {
        SupportEmailDialog(
            current = store.accountEmail,
            onDismiss = { editingEmail = false },
            onSave = { text ->
                editingEmail = false
                working = true
                failure = null
                scope.launch {
                    try {
                        withContext(NonCancellable) { store.setAccountEmail(text) }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        failure = AppStore.describe(e)
                    }
                    working = false
                }
            },
        )
    }

    if (confirmDelete) {
        DeleteAccountDialog(
            onDismiss = { confirmDelete = false },
            onDelete = {
                confirmDelete = false
                working = true
                failure = null
                scope.launch {
                    try {
                        withContext(NonCancellable) { store.deleteAccount() }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        failure = AppStore.describe(e)
                    }
                    working = false
                }
            },
        )
    }
}

/** A full-width text action inside a card (Sign out, Delete account). */
@Composable
private fun CardAction(text: String, color: Color, enabled: Boolean, onClick: () -> Unit) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge,
        color = color.copy(alpha = if (enabled) 1f else 0.4f),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 16.dp),
    )
}

/** "Backed up 2 minutes ago." */
private fun syncText(date: Instant?): String {
    date ?: return tr("Backing up your trains, friends and Passport.")
    val now = System.currentTimeMillis()
    val millis = date.toEpochMilli()
    if (now - millis < DateUtils.MINUTE_IN_MILLIS) return tr("Backed up just now.")
    return tr("Backed up %@.", DateUtils.getRelativeTimeSpanString(millis, now, DateUtils.MINUTE_IN_MILLIS).toString())
}

/** The email Trainy replies to for support; saving it blank removes it. */
@Composable
private fun SupportEmailDialog(current: String?, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var draft by rememberSaveable { mutableStateOf(current ?: "") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tr("Support email")) },
        text = {
            Column {
                Text(
                    tr("Used only to reply when you contact Trainy for support. Friends never see it, and Trainy sends no marketing email."),
                    style = MaterialTheme.typography.bodyMedium,
                )
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    singleLine = true,
                    placeholder = { Text("you@example.com") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                )
            }
        },
        confirmButton = { TextButton(onClick = { onSave(draft) }) { Text(tr("Save")) } },
        dismissButton = {
            Row {
                if (current != null) {
                    TextButton(
                        onClick = { onSave("") },
                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    ) { Text(tr("Remove")) }
                }
                TextButton(onClick = onDismiss) { Text(tr("Cancel")) }
            }
        },
    )
}

/** Figma 58: deleting the account, which can't be undone. */
@Composable
private fun DeleteAccountDialog(onDismiss: () -> Unit, onDelete: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(Icons.Rounded.Delete, null, tint = MaterialTheme.colorScheme.error) },
        title = { Text(tr("Delete your Trainy account?")) },
        text = {
            Text(tr("Your backed-up trains, friends, Passport and share code are deleted from Trainy's server, and friends stop seeing your trains. What's on this phone stays. This cannot be undone."))
        },
        confirmButton = {
            TextButton(onClick = onDelete, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) { Text(tr("Delete account")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}

/**
 * "Erase everything saved on this phone?" (Profile and Account Data). Erasing
 * also empties the backup when signed in, so the message says so.
 */
@Composable
internal fun EraseDataDialog(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(Icons.Rounded.Delete, null, tint = MaterialTheme.colorScheme.error) },
        title = { Text(tr("Erase everything saved on this phone?")) },
        text = {
            Text(
                if (store.isSignedIn) tr("Your followed trains, friends, alerts and past trips are removed from this phone and from your backup. This cannot be undone.")
                else tr("Your followed trains, friends, alerts and past trips are removed. This cannot be undone."),
            )
        },
        confirmButton = {
            TextButton(
                onClick = { store.resetData(); onDismiss() },
                colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
            ) { Text(tr("Erase")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}

/** The red "Erase data on this phone" button (Figma 55–57). */
@Composable
internal fun EraseButton(onClick: () -> Unit, modifier: Modifier = Modifier) {
    Button(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().height(52.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.55f),
            contentColor = MaterialTheme.colorScheme.onErrorContainer,
        ),
    ) {
        Icon(Icons.Rounded.Delete, null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(tr("Erase data on this phone"))
    }
}

/** Apple's logo (24×24), for the sign-in button. */
private val AppleLogo: ImageVector by lazy {
    ImageVector.Builder(name = "AppleLogo", defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
        .addPath(
            pathData = addPathNodes(
                "M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 " +
                    "1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 " +
                    "3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559" +
                    "-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83" +
                    "-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701",
            ),
            fill = SolidColor(Color.Black),
        )
        .build()
}
