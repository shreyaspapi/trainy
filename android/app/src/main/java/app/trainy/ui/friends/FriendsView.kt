package app.trainy.ui.friends

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.ManageAccounts
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PersonRemove
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.FriendTrip
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.account.ProfileSheet
import app.trainy.ui.components.Avatar
import app.trainy.ui.components.FriendRow
import app.trainy.ui.components.OfflineBanner
import app.trainy.ui.components.Overline
import app.trainy.ui.components.StaleBanner
import app.trainy.ui.components.firstName
import app.trainy.ui.components.isReal
import app.trainy.ui.map.color
import app.trainy.ui.panel.PanelScaffold
import app.trainy.ui.passport.FriendPassportView
import app.trainy.ui.settings.SettingsSheet
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.launch

/**
 * The Friends tab (Figma 07, 35–37; iOS `FriendsView`): a panel over the
 * shared map with everyone you follow.
 *
 * The map itself is drawn by the root from [focusedID]: tapping a friend's
 * row or chip zooms the map to their train ([onFocus] with their id), tapping
 * the same one again zooms back out ([onFocus] with null). Long-pressing a
 * row offers their Passport, Manage and Stop following.
 *
 * What the panel shows:
 * - nobody followed yet: an empty state with Add friend,
 * - a focused friend with nothing coming up: a card about them,
 * - otherwise "Travelling now" and "Upcoming"; when nobody is on a train, a
 *   note above them that offers friends' Passports instead. Friends with
 *   nothing coming up only appear as chips.
 *
 * Everything else is a sheet over the map: Add friend, Share my trains,
 * Manage friends, a friend's Passport, Profile and Settings.
 */
@Composable
fun FriendsView(focusedID: String?, onFocus: (String?) -> Unit) {
    val store = LocalAppStore.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var showAdd by rememberSaveable { mutableStateOf(false) }
    var showProfile by rememberSaveable { mutableStateOf(false) }
    var showShare by rememberSaveable { mutableStateOf(false) }
    var showManage by rememberSaveable { mutableStateOf(false) }
    var showSettings by rememberSaveable { mutableStateOf(false) }
    var manageID by rememberSaveable { mutableStateOf<String?>(null) }
    var passportFriendID by rememberSaveable { mutableStateOf<String?>(null) }
    // "Add a friend" was chosen in the Share sheet: open Add friend once that
    // sheet has gone, not while it is still sliding away.
    var addAfterShare by remember { mutableStateOf(false) }

    val friends = store.friends
    val focused = friends.firstOrNull { it.id == focusedID }
    // Friends whose Passport can be opened: followed with a code.
    val withPassports = friends.filter { it.shareCode != null }

    fun focus(id: String?) {
        if (id != focusedID) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        onFocus(id)
    }
    /** Tapping a friend zooms to them; tapping the focused one zooms back out. */
    fun toggle(friend: FriendTrip) = focus(if (focused?.id == friend.id) null else friend.id)
    fun stopFollowing(friend: FriendTrip) {
        if (focusedID == friend.id) onFocus(null)
        store.removeFriend(id = friend.id)
    }

    PanelScaffold {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("Friends"), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
            IconButton(onClick = { showShare = true }, modifier = Modifier.semantics { contentDescription = tr("Share my trains") }) {
                Icon(Icons.Rounded.Share, null)
            }
            MoreMenu(
                onProfile = { showProfile = true },
                onManage = { showManage = true },
                onSettings = { showSettings = true },
            )
        }

        Chips(friends, focused, onEveryone = { focus(null) }, onFriend = ::toggle, onAdd = { showAdd = true })

        if (friends.isNotEmpty() || store.refreshFailed) StaleBanner(Modifier.padding(vertical = 4.dp))
        else if (store.isOffline) OfflineBanner(retry = { scope.launch { store.refresh() } }, modifier = Modifier.padding(vertical = 4.dp))

        when {
            friends.isEmpty() -> CenteredState(
                icon = Icons.Rounded.Group,
                title = tr("No one is travelling yet"),
                message = tr("Tap Add friend and enter the code a friend sent you, or share your own trains with the button at the top."),
            ) {
                Button(onClick = { showAdd = true }, modifier = Modifier.padding(top = 8.dp)) { Text(tr("Add friend")) }
            }

            focused != null && focused.route.isEmpty() -> IdleCard(
                focused,
                onPassport = { passportFriendID = focused.id },
                onManage = { manageID = focused.id },
            )

            else -> {
                if (friends.none { it.travelling }) {
                    NobodyTravelling(withPassports, onPassport = { passportFriendID = it.id })
                }
                Section(tr("Travelling now"), friends.filter { it.travelling }, focused, onTap = ::toggle,
                    onPassport = { passportFriendID = it.id }, onManage = { manageID = it.id },
                    onRemove = ::stopFollowing)
                // Friends with nothing coming up stay in the chips above.
                Section(tr("Upcoming"), friends.filter { !it.travelling && it.route.isNotEmpty() }, focused, onTap = ::toggle,
                    onPassport = { passportFriendID = it.id }, onManage = { manageID = it.id },
                    onRemove = ::stopFollowing)
            }
        }
    }

    if (showAdd) AddFriendSheet(onDismiss = { showAdd = false })
    if (showProfile) ProfileSheet(onDismiss = { showProfile = false })
    if (showManage) ManageFriendsScreen(onDismiss = { showManage = false })
    if (showSettings) SettingsSheet(onDismiss = { showSettings = false })
    manageID?.let { id -> ManageFriendsScreen(onDismiss = { manageID = null }, friendID = id) }
    // A friend removed elsewhere closes their Passport.
    LaunchedEffect(passportFriendID, friends) {
        if (passportFriendID != null && friends.none { it.id == passportFriendID }) passportFriendID = null
    }
    friends.firstOrNull { it.id == passportFriendID }?.let { friend ->
        FriendPassportView(
            code = friend.shareCode ?: friend.id,
            name = friend.name,
            initials = friend.initials,
            color = friend.color(),
            onDismiss = { passportFriendID = null },
        )
    }
    if (showShare) {
        ShareChooserSheet(
            onDismiss = {
                showShare = false
                if (addAfterShare) {
                    addAfterShare = false
                    showAdd = true
                }
            },
            onEnterCode = { addAfterShare = true },
        )
    }
}

/** ⋮ at the top (Figma 35): your name and Edit profile, Manage friends, Settings. */
@Composable
private fun MoreMenu(onProfile: () -> Unit, onManage: () -> Unit, onSettings: () -> Unit) {
    val store = LocalAppStore.current
    var open by remember { mutableStateOf(false) }
    val name = store.userName.trim()
    Box {
        IconButton(onClick = { open = true }, modifier = Modifier.semantics { contentDescription = tr("More") }) {
            Icon(Icons.Rounded.MoreVert, null)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, shape = RoundedCornerShape(16.dp)) {
            DropdownMenuItem(
                text = {
                    Column {
                        if (name.isNotEmpty()) Text(name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            tr("Edit profile"),
                            style = if (name.isEmpty()) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodySmall,
                            color = if (name.isEmpty()) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                },
                leadingIcon = { YellowInitials(store.initials) },
                onClick = { open = false; onProfile() },
            )
            HorizontalDivider()
            DropdownMenuItem(
                text = { Text(tr("Manage friends")) },
                leadingIcon = { Icon(Icons.Rounded.ManageAccounts, null) },
                onClick = { open = false; onManage() },
            )
            DropdownMenuItem(
                text = { Text(tr("Settings")) },
                leadingIcon = { Icon(Icons.Rounded.Settings, null) },
                onClick = { open = false; onSettings() },
            )
        }
    }
}

/** Your initials on a yellow circle, as in the menu in Figma 35. */
@Composable
private fun YellowInitials(initials: String) {
    Box(Modifier.size(32.dp).clip(CircleShape).background(TrainyColors.Yellow), contentAlignment = Alignment.Center) {
        if (initials.isBlank() || initials == "?") Icon(Icons.Rounded.Person, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(18.dp))
        else Text(initials, color = TrainyColors.OnYellow, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

/**
 * Everyone, one chip per friend, and Add friend. A friend's chip zooms the
 * map to their train, like tapping their row.
 */
@Composable
private fun Chips(
    friends: List<FriendTrip>,
    focused: FriendTrip?,
    onEveryone: () -> Unit,
    onFriend: (FriendTrip) -> Unit,
    onAdd: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FriendChip(tr("Everyone"), selected = focused == null, onClick = onEveryone)
        for (friend in friends) {
            FriendChip(friend.firstName, selected = focused?.id == friend.id, onClick = { onFriend(friend) })
        }
        AssistChip(
            onClick = onAdd,
            label = { Text(tr("Add friend")) },
            leadingIcon = { Icon(Icons.Rounded.Add, null, modifier = Modifier.size(FilterChipDefaults.IconSize)) },
        )
    }
}

@Composable
private fun FriendChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(label, maxLines = 1) },
        leadingIcon = if (selected) ({ Icon(Icons.Rounded.Check, null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }) else null,
        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MaterialTheme.colorScheme.secondaryContainer),
    )
}

/**
 * "Travelling now" / "Upcoming": friends' rows as one rounded block (Figma 07).
 * Long press opens the row's menu.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Section(
    title: String,
    list: List<FriendTrip>,
    focused: FriendTrip?,
    onTap: (FriendTrip) -> Unit,
    onPassport: (FriendTrip) -> Unit,
    onManage: (FriendTrip) -> Unit,
    onRemove: (FriendTrip) -> Unit,
) {
    if (list.isEmpty()) return
    Overline(title, modifier = Modifier.padding(top = 16.dp, bottom = 8.dp))
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        for (friend in list) {
            val selected = focused?.id == friend.id
            var menu by remember { mutableStateOf(false) }
            Box {
                FriendRow(
                    friend,
                    selected = selected,
                    modifier = Modifier
                        .background(if (selected) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.surfaceContainer)
                        .combinedClickable(
                            onClickLabel = if (selected) tr("Show all friends on the map") else tr("Show this friend's train on the map"),
                            onLongClickLabel = tr("More"),
                            onLongClick = { menu = true },
                            onClick = { onTap(friend) },
                        )
                        .semantics { if (selected) stateDescription = tr("Selected") },
                )
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, shape = RoundedCornerShape(16.dp)) {
                    if (friend.shareCode != null) {
                        DropdownMenuItem(
                            text = { Text(tr("%@'s Passport", friend.firstName)) },
                            leadingIcon = { Icon(Icons.Rounded.Badge, null) },
                            onClick = { menu = false; onPassport(friend) },
                        )
                    }
                    if (friend.isReal) {
                        DropdownMenuItem(
                            text = { Text(tr("Manage %@", friend.firstName)) },
                            leadingIcon = { Icon(Icons.Rounded.ManageAccounts, null) },
                            onClick = { menu = false; onManage(friend) },
                        )
                    }
                    DropdownMenuItem(
                        text = { Text(tr("Stop following"), color = TrainyColors.Cancelled) },
                        leadingIcon = { Icon(Icons.Rounded.PersonRemove, null, tint = TrainyColors.Cancelled) },
                        onClick = { menu = false; onRemove(friend) },
                    )
                }
            }
        }
    }
}

/** A focused friend with nothing coming up (Figma 36). */
@Composable
private fun IdleCard(friend: FriendTrip, onPassport: () -> Unit, onManage: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(top = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Avatar(friend.initials, friend.color(), size = 56.dp)
        Text(tr("%@ has no upcoming trains", friend.firstName), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Text(
            tr("Their next train shows up here as soon as they add it."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (friend.shareCode != null) {
            FilledTonalButton(onClick = onPassport, modifier = Modifier.padding(top = 8.dp)) {
                Icon(Icons.Rounded.Badge, null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(tr("Explore %@'s Passport", friend.firstName))
            }
        }
        if (friend.isReal) TextButton(onClick = onManage) { Text(tr("Manage %@", friend.firstName)) }
    }
}

/** Everyone is at home (Figma 37): say so, and offer their Passports instead. */
@Composable
private fun NobodyTravelling(withPassports: List<FriendTrip>, onPassport: (FriendTrip) -> Unit) {
    CenteredState(
        icon = Icons.Rounded.Group,
        title = tr("No one is travelling"),
        message = tr("Tap Add friend to follow someone's train.") +
            if (withPassports.isNotEmpty()) " " + tr("Or explore your friends' latest Passports.") else "",
    ) {
        if (withPassports.isNotEmpty()) {
            Row(
                Modifier.horizontalScroll(rememberScrollState()).padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (friend in withPassports) {
                    Column(
                        Modifier
                            .width(72.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(onClickLabel = tr("Open Passport")) { onPassport(friend) }
                            .semantics(mergeDescendants = true) { contentDescription = tr("%@'s Passport", friend.firstName) }
                            .padding(vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Avatar(friend.initials, friend.color(), size = 48.dp)
                        Spacer(Modifier.height(4.dp))
                        Text(friend.firstName, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

/** Icon in a tonal circle, a title, a message and optional actions, centred. */
@Composable
private fun CenteredState(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    message: String,
    actions: @Composable () -> Unit = {},
) {
    Column(
        Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 8.dp, start = 12.dp, end = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            Modifier.size(56.dp).clip(CircleShape).background(MaterialTheme.colorScheme.secondaryContainer),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, null, tint = MaterialTheme.colorScheme.onSecondaryContainer) }
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        actions()
    }
}
