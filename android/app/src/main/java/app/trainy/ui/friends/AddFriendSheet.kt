package app.trainy.ui.friends

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.QrCode2
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import app.trainy.core.tr
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.account.SignInWithAppleButton
import app.trainy.ui.components.CloseButton
import app.trainy.ui.components.MyCodeCard
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.WorkingLabel
import app.trainy.ui.search.AddTrainSheet
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Share codes are six characters. */
private const val CodeLength = 6

/**
 * Add friend (Figma 34, 59; iOS `AddFriendView`): follow a friend by typing
 * the 6-character code they shared, or add a train yourself for a friend who
 * doesn't share theirs.
 *
 * Friends are kept with the account, so signed out it only offers Sign in
 * with Apple; once signed in the code field appears and takes the focus.
 * Following closes the sheet; a failure is said under the button.
 */
@Composable
fun AddFriendSheet(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    var showFriendTrain by rememberSaveable { mutableStateOf(false) }

    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(tr("Add friend"), onClose = close)
        if (store.isSignedIn) {
            AddCards(onAdded = close, onFriendTrain = { showFriendTrain = true })
        } else {
            SignInCard()
        }
    }

    if (showFriendTrain) AddTrainSheet(onDismiss = { showFriendTrain = false }, forFriend = true)
}

/** Friends are tied to an account, so adding one needs Sign in with Apple (Figma 59). */
@Composable
private fun SignInCard() {
    TrainyCard(shape = RoundedCornerShape(20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.PersonAdd, null, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(12.dp))
            Text(tr("Sign in to add friends"), style = MaterialTheme.typography.titleMedium)
        }
        Spacer(Modifier.height(8.dp))
        Text(
            tr("Friends you follow are kept with your Apple account, so they come back on a new phone. Trainy only gets your name."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(16.dp))
        // Signing in swaps this card for the code field, which then takes the focus.
        SignInWithAppleButton(onSignedIn = {}, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun AddCards(onAdded: () -> Unit, onFriendTrain: () -> Unit) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    var code by rememberSaveable { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }

    fun add() {
        if (code.length != CodeLength || working) return
        scope.launch {
            working = true
            try {
                store.addFriend(code = code)
                onAdded()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                message = AppStore.describe(e)
            } finally {
                working = false
            }
        }
    }

    // Asking for the keyboard while the sheet is still sliding up is ignored,
    // so wait until it has settled.
    LaunchedEffect(Unit) {
        delay(450)
        runCatching { focus.requestFocus() }
        keyboard?.show()
    }

    Text(tr("Enter a share code"), style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.height(8.dp))
    Text(
        tr("Your friend taps Share on their Friends tab and sends you a 6-character code. You'll see all their trains, including ones they add later."),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(16.dp))
    CodeField(
        code = code,
        onChange = {
            code = it
            message = null
        },
        onDone = { add() },
        modifier = Modifier.focusRequester(focus),
    )
    Spacer(Modifier.height(16.dp))
    Button(
        onClick = { add() },
        enabled = !working && code.length == CodeLength,
        modifier = Modifier.fillMaxWidth().height(56.dp),
    ) { WorkingLabel(if (working) tr("Finding friend…") else tr("Follow friend"), working, icon = Icons.Rounded.PersonAdd) }
    message?.let {
        Text(it, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late, modifier = Modifier.padding(top = 8.dp))
    }

    Spacer(Modifier.height(16.dp))
    // Friend not sharing: add their train yourself.
    LinkCard(
        icon = Icons.Rounded.Train,
        title = tr("Friend not sharing?"),
        detail = tr("Add their train yourself with its PNR or train number. It shows here under their name. Only you see it."),
        actionLabel = tr("Add a friend's train"),
        onClick = {
            focusManager.clearFocus()
            onFriendTrain()
        },
    )

    if (!store.canShare) {
        Spacer(Modifier.height(12.dp))
        TrainyCard(shape = RoundedCornerShape(20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.WifiOff, null, tint = TrainyColors.Late)
                Spacer(Modifier.width(12.dp))
                Text(tr("You're offline"), style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(6.dp))
            Text(
                tr("Share codes can be checked once your phone is back online."),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * The share code as six boxes (Figma 34). One text field underneath takes the
 * typing; the box the next character goes in is outlined while it has focus.
 * Spaces are dropped and letters upper-cased; it stops at six characters.
 */
@Composable
private fun CodeField(code: String, onChange: (String) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) {
    var focused by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    BasicTextField(
        value = code,
        onValueChange = { onChange(it.filterNot(Char::isWhitespace).uppercase().take(CodeLength)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.Characters,
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Ascii,
            imeAction = ImeAction.Done,
        ),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        modifier = modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }
            .semantics { contentDescription = tr("Share code, 6 characters") },
        decorationBox = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                repeat(CodeLength) { index ->
                    val current = focused && index == code.length.coerceAtMost(CodeLength - 1)
                    val shape = RoundedCornerShape(10.dp)
                    Box(
                        Modifier
                            .weight(1f)
                            .height(60.dp)
                            .clip(shape)
                            .background(scheme.surfaceContainerHighest)
                            .border(if (current) 2.dp else 0.dp, if (current) scheme.primary else Color.Transparent, shape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            code.getOrNull(index)?.toString() ?: "",
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Medium,
                            fontSize = 26.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        },
    )
}

/** A card that reads as a row: icon, title and detail, chevron (Figma 34 "Friend not sharing?"). */
@Composable
private fun LinkCard(icon: ImageVector, title: String, detail: String, actionLabel: String, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .clickable(onClickLabel = actionLabel, onClick = onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * Share my trains (iOS `ShareChooserView`): one code that lets friends follow
 * every train in My Trains, including ones added later. Shows [MyCodeCard]
 * in place (back returns to the intro), or hands over to Add friend.
 *
 * @param onEnterCode called when Add a friend is chosen; the sheet then
 *   closes and the owner opens Add friend once it has gone.
 */
@Composable
fun ShareChooserSheet(onDismiss: () -> Unit, onEnterCode: () -> Unit) {
    val store = LocalAppStore.current
    var showingCode by rememberSaveable { mutableStateOf(false) }

    TrainySheet(onDismiss = onDismiss) { close ->
        BackHandler(enabled = showingCode) { showingCode = false }
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (showingCode) {
                IconButton(onClick = { showingCode = false }, modifier = Modifier.semantics { contentDescription = tr("Back") }) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, null)
                }
            }
            Spacer(Modifier.weight(1f))
            CloseButton(close)
        }
        AnimatedContent(showingCode, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "share-chooser") { code ->
            if (code) {
                MyCodeCard()
            } else {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Bubbles()
                    Text(tr("Share my trains"), style = MaterialTheme.typography.headlineSmall)
                    Text(
                        tr("Friends enter your code once and see every train in My Trains, including ones you add later."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                    Button(onClick = { showingCode = true }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                        WorkingLabel(if (store.myShare == null) tr("Get my code") else tr("Show my code"), working = false, icon = Icons.Rounded.QrCode2)
                    }
                    FilledTonalButton(
                        onClick = {
                            onEnterCode()
                            close()
                        },
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { WorkingLabel(tr("Add a friend"), working = false, icon = Icons.Rounded.PersonAdd) }
                }
            }
        }
    }
}

/** Three overlapping round icons: friends, share, train. */
@Composable
private fun Bubbles() {
    Box(Modifier.height(80.dp).width(190.dp), contentAlignment = Alignment.Center) {
        Bubble(Icons.Rounded.Group, Color(0xFF5AC8FA), Modifier.offset(x = (-48).dp))
        Bubble(Icons.Rounded.Train, Color(0xFF34C759), Modifier.offset(x = 48.dp))
        Bubble(Icons.Rounded.Share, Color(0xFFFF9F0A), Modifier.zIndex(1f).scale(1.15f))
    }
}

@Composable
private fun Bubble(icon: ImageVector, color: Color, modifier: Modifier = Modifier) {
    Box(
        modifier
            .size(62.dp)
            .clip(CircleShape)
            .background(Brush.verticalGradient(listOf(color, color.copy(alpha = 0.8f).compositeOverBlack())))
            .border(2.dp, Color.Black.copy(alpha = 0.25f), CircleShape),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = Color.White, modifier = Modifier.size(28.dp)) }
}

private fun Color.compositeOverBlack(): Color = Color(red * alpha, green * alpha, blue * alpha)
