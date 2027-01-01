package app.trainy.ui.friends

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material.icons.rounded.PersonRemove
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.trainy.core.FriendTrip
import app.trainy.core.tr
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.Avatar
import app.trainy.ui.components.FriendChoiceCard
import app.trainy.ui.components.FriendFootnote
import app.trainy.ui.components.FriendGroup
import app.trainy.ui.components.FriendGroupLabel
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.ListRow
import app.trainy.ui.components.SheetStackHost
import app.trainy.ui.components.firstName
import app.trainy.ui.components.isReal
import app.trainy.ui.components.rememberSheetStack
import app.trainy.ui.map.color
import app.trainy.ui.passport.FriendPassportView
import app.trainy.ui.passport.PassportSharingSheet
import app.trainy.ui.settings.FriendAlertLevelPage
import app.trainy.ui.settings.friendAlertLevelTitle
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The pages of Manage friends; pushed and popped in place (no navigation stack). Serializable so they survive rotation. */
private sealed interface ManagePage : java.io.Serializable {
    data object Friends : ManagePage
    data class Friend(val id: String) : ManagePage
    data class Alerts(val id: String, val name: String) : ManagePage
}

/**
 * Manage friends (Figma 38, 39; iOS `ManageFriendsView` and the
 * `ManageFriendView` sheet): a full-screen page over the app with an in-page
 * back stack.
 *
 * Opened from the ⋮ menu it starts at the list of everyone followed (with
 * what each one sees of this phone, Passport sharing and an Add friend FAB);
 * opened from a friend's row ([friendID]) it starts at that friend. From a
 * friend: hide or show your trains to them, their alerts, their Passport and
 * Remove friend. Back pops a page; on the first page it closes.
 */
@Composable
fun ManageFriendsScreen(onDismiss: () -> Unit, friendID: String? = null) {
    val store = LocalAppStore.current
    val stack = rememberSheetStack<ManagePage>(friendID?.let { ManagePage.Friend(it) } ?: ManagePage.Friends)
    var showAdd by rememberSaveable { mutableStateOf(false) }
    var showSharing by rememberSaveable { mutableStateOf(false) }
    var passportFor by rememberSaveable { mutableStateOf<String?>(null) }

    FullScreenPage(onDismiss = onDismiss) {
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().statusBarsPadding()) {
                val top = stack.top
                val title = when (top) {
                    ManagePage.Friends -> tr("Trainy friends")
                    is ManagePage.Friend -> tr("Manage friend")
                    is ManagePage.Alerts -> friendAlertLevelTitle(top.name)
                }
                Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (stack.canPop) {
                        IconButton(onClick = { stack.pop() }, modifier = Modifier.semantics { contentDescription = tr("Back") }) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, null)
                        }
                    } else {
                        IconButton(onClick = onDismiss, modifier = Modifier.semantics { contentDescription = tr("Close") }) {
                            Icon(Icons.Rounded.Close, null)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                SheetStackHost(stack) { page ->
                    when (page) {
                        ManagePage.Friends -> FriendsListPage(
                            onFriend = { stack.push(ManagePage.Friend(it)) },
                            onSharing = { showSharing = true },
                        )
                        is ManagePage.Friend -> ManageFriendPage(
                            friendID = page.id,
                            onAlerts = { name -> stack.push(ManagePage.Alerts(page.id, name)) },
                            onPassport = { passportFor = page.id },
                            onRemoved = { if (stack.canPop) stack.pop() else onDismiss() },
                        )
                        is ManagePage.Alerts -> FriendAlertLevelPage(
                            friendID = page.id,
                            name = page.name,
                            modifier = Modifier.padding(horizontal = 16.dp).navigationBarsPadding(),
                        )
                    }
                }
            }
            if (stack.top == ManagePage.Friends) {
                ExtendedFloatingActionButton(
                    onClick = { showAdd = true },
                    icon = { Icon(Icons.Rounded.PersonAdd, null) },
                    text = { Text(tr("Add friend")) },
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(16.dp),
                )
            }
        }

        if (showAdd) AddFriendSheet(onDismiss = { showAdd = false })
        if (showSharing) PassportSharingSheet(onDismiss = { showSharing = false })
        store.friends.firstOrNull { it.id == passportFor }?.let { friend ->
            friend.shareCode?.let { code ->
                FriendPassportView(code = code, name = friend.name, initials = friend.initials, color = friend.color(), onDismiss = { passportFor = null })
            }
        }
    }
}

/** A scrolling page body with room for the FAB and the gesture bar. */
@Composable
private fun PageColumn(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
            .padding(bottom = 96.dp)
            .navigationBarsPadding(),
        content = content,
    )
}

@Composable
private fun Intro(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 4.dp, end = 4.dp, bottom = 16.dp))
}

/** Everyone followed, what each one sees of this phone, and Passport sharing (Figma 38). */
@Composable
private fun FriendsListPage(onFriend: (String) -> Unit, onSharing: () -> Unit) {
    val store = LocalAppStore.current
    val friends = store.friends.filter { it.isReal }
    val scheme = MaterialTheme.colorScheme

    fun subtitle(friend: FriendTrip): String {
        val code = friend.shareCode
        if (code == null) {
            val count = 1 + friend.moreTrips
            return if (count == 1) tr("Added by you · 1 train") else tr("Added by you · %lld trains", count)
        }
        if (code in store.hiddenFriends) return tr("Shares with you · Your trains are hidden")
        return if (store.sharesBothWays(code)) tr("Sharing both ways") else tr("Shares with you · Can't see yours")
    }

    PageColumn {
        Intro(tr("Choose who sees your trains, set alerts for each friend and open their Passport."))
        if (friends.isEmpty()) {
            Column(Modifier.fillMaxWidth().padding(vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(Icons.Rounded.Group, null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(32.dp))
                Spacer(Modifier.height(10.dp))
                Text(tr("No friends yet"), style = MaterialTheme.typography.titleMedium)
                Text(
                    tr("Friends you follow show up here, with what they can see of your trains."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        } else {
            FriendGroup {
                for (friend in friends) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .background(scheme.surfaceContainer)
                            .clickable { onFriend(friend.id) }
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(friend.initials, friend.color(), size = 44.dp)
                        Spacer(Modifier.width(16.dp))
                        Column(Modifier.weight(1f)) {
                            Text(friend.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(subtitle(friend), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = scheme.onSurfaceVariant)
                    }
                }
            }
        }
        FriendGroupLabel(tr("Your Passport"))
        FriendGroup {
            ListRow(
                title = tr("Passport sharing"),
                icon = Icons.Rounded.Badge,
                value = store.passportSharing.summary,
                onClick = onSharing,
                modifier = Modifier.background(scheme.surfaceContainer),
            )
        }
        FriendFootnote(tr("Friends see your trains once they add your code. You can hide your trains and Passport from anyone."))
    }
}

/**
 * One friend (Figma 39): what they see of this phone, their alerts, their
 * Passport, and removing them. Hiding needs the server; while it works the
 * choices are disabled and a failure is said under them.
 */
@Composable
private fun ManageFriendPage(friendID: String, onAlerts: (name: String) -> Unit, onPassport: () -> Unit, onRemoved: () -> Unit) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    var working by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var confirmRemove by remember { mutableStateOf(false) }

    val friend = store.friends.firstOrNull { it.id == friendID }
    if (friend == null) {
        PageColumn {
            Column(Modifier.fillMaxWidth().padding(vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(Icons.Rounded.PersonOff, null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(32.dp))
                Spacer(Modifier.height(10.dp))
                Text(tr("Friend removed"), style = MaterialTheme.typography.titleMedium)
                Text(tr("This friend is no longer on your list."), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            }
        }
        return
    }

    fun setHidden(hidden: Boolean, code: String) {
        if ((code in store.hiddenFriends) == hidden || working) return
        scope.launch {
            working = true
            message = null
            try {
                store.setHidden(hidden, friend = code)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                message = AppStore.describe(e)
            } finally {
                working = false
            }
        }
    }

    PageColumn {
        Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(friend.initials, friend.color(), size = 88.dp)
            Spacer(Modifier.height(12.dp))
            Text(friend.name, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(if (friend.shareCode == null) Icons.Rounded.Train else Icons.Rounded.Visibility, null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    if (friend.shareCode == null) tr("Trains you added for them") else tr("Sharing their trains with you"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
            }
        }

        friend.shareCode?.let { code ->
            val hidden = code in store.hiddenFriends
            val passportShared = store.passportSharing.isShared
            FriendGroupLabel(tr("Your trains"))
            FriendGroup {
                FriendChoiceCard(
                    icon = Icons.Rounded.VisibilityOff,
                    title = tr("None"),
                    detail = tr("%@ can't see your trains or Passport", friend.firstName),
                    selected = hidden,
                    enabled = !working,
                    onClick = { setHidden(true, code) },
                )
                FriendChoiceCard(
                    icon = Icons.Rounded.Visibility,
                    title = if (passportShared) tr("Trains and Passport") else tr("Trains"),
                    detail = if (passportShared) tr("%@ sees your trains and your Passport", friend.firstName)
                    else tr("%@ sees your trains. Your Passport is set to Only me.", friend.firstName),
                    selected = !hidden,
                    enabled = !working,
                    onClick = { setHidden(false, code) },
                )
            }
            if (working) {
                Box(Modifier.fillMaxWidth().padding(top = 12.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                }
            }
            message?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
            FriendFootnote(
                when {
                    hidden -> tr("Older versions of Trainy, and anyone who only follows without a code of their own, can still see your trains (never your Passport). To stop everyone, use Stop sharing and send a new code to the friends you want.")
                    store.sharesBothWays(code) -> tr("New trains you add show up for %@ too.", friend.firstName)
                    else -> tr("%@ hasn't added your code, so they can't see your trains yet.", friend.firstName)
                },
            )
        }

        FriendGroupLabel(tr("For %@", friend.firstName))
        FriendGroup {
            ListRow(
                title = tr("Alerts"),
                icon = Icons.Rounded.Notifications,
                value = store.alertLevel(friend.id).title,
                onClick = { onAlerts(friend.name) },
                modifier = Modifier.background(scheme.surfaceContainer),
            )
            if (friend.shareCode != null) {
                ListRow(
                    title = tr("Passport"),
                    icon = Icons.Rounded.Badge,
                    value = tr("Open"),
                    onClick = onPassport,
                    modifier = Modifier.background(scheme.surfaceContainer),
                )
            }
        }

        Button(
            onClick = { confirmRemove = true },
            colors = ButtonDefaults.buttonColors(containerColor = scheme.errorContainer, contentColor = scheme.onErrorContainer),
            modifier = Modifier.fillMaxWidth().padding(top = 28.dp).height(52.dp),
        ) {
            Icon(Icons.Rounded.PersonRemove, null, modifier = Modifier.size(ButtonDefaults.IconSize))
            Spacer(Modifier.width(ButtonDefaults.IconSpacing))
            Text(tr("Remove friend"))
        }
    }

    if (confirmRemove) {
        AlertDialog(
            onDismissRequest = { confirmRemove = false },
            title = { Text(tr("Remove %@?", friend.firstName)) },
            text = {
                Text(
                    if (friend.shareCode == null) tr("The trains you added for them are removed from this phone.")
                    else tr("You stop seeing their trains. They can still see yours until you hide them."),
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmRemove = false
                        onRemoved()
                        store.removeFriend(id = friend.id)
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = TrainyColors.Cancelled),
                ) { Text(tr("Remove friend")) }
            },
            dismissButton = { TextButton(onClick = { confirmRemove = false }) { Text(tr("Cancel")) } },
        )
    }
}
