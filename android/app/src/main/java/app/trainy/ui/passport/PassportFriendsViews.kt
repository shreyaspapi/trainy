package app.trainy.ui.passport

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Tram
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.trainy.core.Format
import app.trainy.core.FriendTrip
import app.trainy.core.LeaderboardEntry
import app.trainy.core.Passport
import app.trainy.core.PassportComparison
import app.trainy.core.PassportPeriodDTO
import app.trainy.core.PassportRecentDTO
import app.trainy.core.PassportSharing
import app.trainy.core.ServerFeatures
import app.trainy.core.SharePassportDTO
import app.trainy.core.insights
import app.trainy.core.period
import app.trainy.core.rounded
import app.trainy.core.stats
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.Avatar
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.PassportBooklet
import app.trainy.ui.components.PassportColors
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.rgbHex
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.launch
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

// MARK: Friends this year

/**
 * "Friends this year" on the Passport tab (Figma 47): everyone ranked by
 * distance, you among them and highlighted. Tapping a friend opens their
 * Passport; "Sharing" opens Passport Sharing.
 */
@Composable
fun PassportLeaderboardCard(
    rows: List<LeaderboardEntry>,
    openFriend: (FriendTrip) -> Unit,
    openSharing: () -> Unit,
) {
    val store = LocalAppStore.current
    val friends = store.friendsWithCodes
    fun friend(row: LeaderboardEntry): FriendTrip? = friends.firstOrNull { it.shareCode == row.id }

    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(Modifier.padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("Friends this year"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            Text(tr("By distance"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        for (row in rows) {
            val match = friend(row)
            val tint = if (row.isMe) PassportColors.Me else match?.let { rgbHex(it.colorHex) } ?: Color.Gray
            val initials = if (row.isMe) store.initials else match?.initials ?: Format.initials(row.name)
            val shape = RoundedCornerShape(14.dp)
            val base = Modifier.fillMaxWidth().clip(shape)
            val modifier = when {
                row.isMe -> base.background(PassportColors.Me.copy(alpha = 0.16f))
                match != null -> base.clickable(onClickLabel = tr("Opens %@'s Passport", row.name)) { openFriend(match) }
                else -> base
            }
            LeaderboardLine(row, tint, initials, modifier)
        }
        Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                tr("Tap a friend to open their Passport"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            Row(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(onClick = openSharing)
                    .semantics(mergeDescendants = true) { contentDescription = tr("Passport Sharing") }
                    .padding(horizontal = 6.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(tr("Sharing"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            }
        }
    }
}

@Composable
private fun LeaderboardLine(row: LeaderboardEntry, tint: Color, initials: String, modifier: Modifier) {
    val km = Format.km(row.distanceKm.rounded().toInt())
    Row(
        modifier
            .padding(horizontal = 10.dp, vertical = 8.dp)
            .clearAndSetSemantics { contentDescription = "${row.rank}. ${row.name}, $km, ${row.tripsText}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "${row.rank}",
            style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
            color = if (row.rank == 1) TrainyColors.Yellow else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(16.dp),
        )
        Avatar(initials, tint, size = 36.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Text(row.name, style = MaterialTheme.typography.titleMedium, maxLines = 1)
            BoxWithConstraints(Modifier.fillMaxWidth().height(5.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.1f))) {
                Box(Modifier.width(maxOf(6.dp, maxWidth * row.share.toFloat())).height(5.dp).clip(CircleShape).background(tint))
            }
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(km, style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"), maxLines = 1)
            Text(row.tripsText, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

// MARK: Passport Sharing

/**
 * Passport Sharing (Figma 48): who can open your Passport (friends or only
 * you), and which parts friends see. Kept on this phone; every change is
 * saved and synced by the store at once.
 */
@Composable
fun PassportSharingSheet(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val haptics = LocalHapticFeedback.current
    val sharing = store.passportSharing

    fun update(change: (PassportSharing) -> PassportSharing) {
        val next = change(store.passportSharing)
        if (next != store.passportSharing) {
            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            store.passportSharing = next
        }
    }

    TrainySheet(onDismiss = onDismiss) { close ->
        Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Text(tr("Passport sharing"), style = MaterialTheme.typography.headlineSmall)
                Text(tr("Choose who can open your Passport."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = close) { Text(tr("Done")) }
        }

        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceContainer)) {
            AudienceRow(tr("Friends"), tr("Everyone who follows you with your code"), sharing.audience == PassportSharing.Audience.friends) {
                update { it.copy(audience = PassportSharing.Audience.friends) }
            }
            AudienceRow(tr("Only me"), tr("Your Passport stays private"), sharing.audience == PassportSharing.Audience.onlyMe) {
                update { it.copy(audience = PassportSharing.Audience.onlyMe) }
            }
        }

        Text(
            tr("What friends see"),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 10.dp),
        )
        val enabled = sharing.audience != PassportSharing.Audience.onlyMe
        val leaderboardTitle = tr("Friends leaderboard")
        val toggles = buildList {
            add(Triple(tr("Stats and map"), sharing.stats) { on: Boolean -> update { it.copy(stats = on) } })
            add(Triple(tr("Past trips"), sharing.pastTrips) { on: Boolean -> update { it.copy(pastTrips = on) } })
            add(Triple(tr("Delays"), sharing.delays) { on: Boolean -> update { it.copy(delays = on) } })
            if (ServerFeatures.leaderboardOptOut) {
                // Being on friends' leaderboards needs the stats.
                add(Triple(leaderboardTitle, sharing.leaderboard && sharing.stats) { on: Boolean -> update { it.copy(leaderboard = on) } })
            }
        }
        Column(Modifier.alpha(if (enabled) 1f else 0.45f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            toggles.forEachIndexed { index, (title, on, set) ->
                val blocked = title == leaderboardTitle && !sharing.stats
                val top = if (index == 0) 20.dp else 4.dp
                val bottom = if (index == toggles.lastIndex) 20.dp else 4.dp
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom))
                        .background(MaterialTheme.colorScheme.surfaceContainer)
                        .toggleable(value = on, enabled = enabled && !blocked, role = Role.Switch, onValueChange = set)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Switch(checked = on, onCheckedChange = null, enabled = enabled && !blocked)
                }
            }
        }

        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Footnote(tr("Friends see the month of each trip, never the exact date. PNR, coach and seat numbers are never shared."))
            if (sharing.audience == PassportSharing.Audience.friends && !sharing.isShared) {
                Footnote(tr("With Stats and map and Past trips both off, friends see nothing of your Passport."))
            }
            if (store.myShare == null) {
                Footnote(tr("Friends can open your Passport once you share your trains with them from the Friends tab."))
            }
        }
    }
}

@Composable
private fun AudienceRow(title: String, detail: String, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null, modifier = Modifier.padding(end = 16.dp, start = 4.dp))
        Column {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun Footnote(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

// MARK: A friend's Passport

/**
 * A friend's Passport, as their share last showed it to this phone (Figma
 * 49): the card for each year, their delays, "You vs Aarav" and their recent
 * trips by month. "Compare with you" scrolls to the comparison. Port of the
 * iOS `FriendPassportView` (FriendManageViews.swift).
 */
@Composable
fun FriendPassportView(code: String, name: String, initials: String, color: Color, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    val firstName = name.split(" ").firstOrNull { it.isNotEmpty() } ?: name
    val passport = store.friendPassport(code = code)
    val period = passport?.let { it.period(year) ?: it.period(null) }
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    var compareAt by rememberSaveable { mutableFloatStateOf(0f) }

    FullScreenPage(onDismiss = onDismiss) {
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().statusBarsPadding()) {
                Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 16.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onDismiss) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, tr("Close")) }
                    Text(tr("%@'s Passport", firstName), style = MaterialTheme.typography.headlineSmall, maxLines = 1, modifier = Modifier.weight(1f).padding(start = 4.dp))
                    Avatar(initials, color, size = 40.dp)
                }
                if (passport != null && passport.years.isNotEmpty()) {
                    Row(
                        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        YearChip(tr("All-time"), year == null) { year = null }
                        for (value in passport.years) YearChip("$value", year == value) { year = value }
                    }
                }

                when {
                    passport != null && period != null -> Column(
                        Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(scroll)
                            .padding(horizontal = 16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        FriendContent(passport, period, name, firstName, color, Modifier.widthIn(max = 640.dp), onCompareAt = { compareAt = it })
                        Spacer(Modifier.height(120.dp).navigationBarsPadding())
                    }
                    passport != null && passport.recent.isNotEmpty() -> Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(22.dp),
                    ) {
                        // Their stats are private (Passport Sharing), their trips aren't.
                        Text(tr("%@ keeps their stats private.", firstName), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        RecentTrips(passport.recent)
                        Spacer(Modifier.navigationBarsPadding())
                    }
                    else -> Column(
                        Modifier.weight(1f).fillMaxWidth().padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.MenuBook, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(48.dp))
                        Text(tr("No Passport yet"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 12.dp))
                        Text(
                            tr("%@'s Passport shows here once they update Trainy and finish a journey.", firstName),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
            }

            if (passport != null && period != null) {
                ExtendedFloatingActionButton(
                    onClick = { scope.launch { scroll.animateScrollTo(compareAt.toInt()) } },
                    icon = { Icon(Icons.Rounded.Group, null) },
                    text = { Text(tr("Compare with you")) },
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 16.dp),
                )
            }
        }
    }
}

@Composable
private fun YearChip(title: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(title) },
        leadingIcon = if (selected) ({ Icon(Icons.Rounded.Check, null, Modifier.size(18.dp)) }) else null,
    )
}

@Composable
private fun FriendContent(
    passport: SharePassportDTO,
    period: PassportPeriodDTO,
    name: String,
    firstName: String,
    color: Color,
    modifier: Modifier,
    onCompareAt: (Float) -> Unit,
) {
    val store = LocalAppStore.current
    val mine = store.myPassport.period(period.year) ?: Passport.period(emptyList(), key = period.key)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        PassportBooklet(
            stats = Passport.stats(period = period, recent = passport.recent),
            insights = Passport.insights(period = period, stationCodes = passport.stationCodes),
            period = period.year?.toString() ?: tr("All-Time"),
            name = name,
            firstTrip = passport.firstTrip,
        )
        // Left out when they don't share their delays.
        if (period.knownDelays > 0) {
            val stats = Passport.stats(period = period, recent = emptyList())
            DelayCard(stats) {
                val onTime = ((period.knownDelays - period.delayedTrips).toDouble() / period.knownDelays * 100).rounded().toInt()
                Text(tr("Arrived on time: %lld%%", onTime), color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.titleSmall)
            }
        }
        Column(Modifier.onGloballyPositioned { onCompareAt(it.positionInParent().y) }) {
            Comparison(mine, period, firstName, color)
        }
        RecentTrips(passport.recent.filter { period.year == null || it.month.startsWith("${period.year}-") })
    }
}

/** "You vs Aarav": who is ahead, and one split bar per figure. */
@Composable
private fun Comparison(mine: PassportPeriodDTO, theirs: PassportPeriodDTO, firstName: String, color: Color) {
    Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(tr("You vs %@", firstName), style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold))
        PassportComparison.headline(mine = mine, theirs = theirs, name = firstName)?.let {
            Text(it, style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold))
        }
        val rows = PassportComparison.rows(mine = mine, theirs = theirs).filter { it.label != tr("Lost to delays") || theirs.knownDelays > 0 }
        for (row in rows) {
            Column(
                Modifier.clearAndSetSemantics { contentDescription = tr("%@: you %@, %@ %@", row.label, row.mine, firstName, row.theirs) },
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(row.mine, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    Text(row.label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(row.theirs, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                }
                BoxWithConstraints(Modifier.fillMaxWidth().height(8.dp)) {
                    val width = maxWidth
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        Box(Modifier.width(maxOf(4.dp, (width - 2.dp) * row.myShare.toFloat())).height(8.dp).clip(CircleShape).background(PassportColors.Violet))
                        Box(Modifier.weight(1f).height(8.dp).clip(CircleShape).background(color))
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Legend(PassportColors.Violet, tr("You"))
            Legend(color, firstName)
        }
    }
}

@Composable
private fun Legend(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Their recent journeys, grouped by month (only the month is shared). */
@Composable
private fun RecentTrips(trips: List<PassportRecentDTO>) {
    if (trips.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(tr("Recent Trips"), style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold))
        val months = trips.fold(listOf<String>()) { acc, t -> if (acc.lastOrNull() != t.month) acc + t.month else acc }
        for (month in months) {
            Text(
                monthTitle(month),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            for (trip in trips.filter { it.month == month }) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(MaterialTheme.colorScheme.surfaceContainer)
                        .padding(12.dp)
                        .semantics(mergeDescendants = true) { },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).background(TrainyColors.Yellow), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.Tram, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(18.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text(tr("%@ to %@", trip.fromCode, trip.toCode), style = MaterialTheme.typography.titleMedium)
                        Text("${trip.trainNumber} ${trip.trainName}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                    }
                    Text(
                        delayText(trip),
                        style = MaterialTheme.typography.titleSmall,
                        color = when {
                            trip.cancelled -> TrainyColors.Cancelled
                            (trip.delayMinutes ?: 0) > 15 -> TrainyColors.Late
                            else -> TrainyColors.OnTime
                        },
                    )
                }
            }
        }
    }
}

internal fun delayText(trip: PassportRecentDTO): String {
    if (trip.cancelled) return tr("Cancelled")
    val delay = trip.delayMinutes ?: return "–"
    return if (delay <= 0) tr("On time") else tr("%@ late", Format.span(minutes = delay))
}

/** `2026-11` as "November 2026", the month in the app's language. */
internal fun monthTitle(month: String): String =
    runCatching {
        val date = YearMonth.parse(month)
        "${tr(date.format(DateTimeFormatter.ofPattern("MMMM", Locale.ENGLISH)))} ${date.year}"
    }.getOrDefault(month)
