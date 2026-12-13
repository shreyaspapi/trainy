package app.trainy.ui.settings

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Coffee
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.TableRows
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.trainy.ui.components.PrimaryButton
import app.trainy.ui.components.RowAccessory
import app.trainy.ui.components.SettingsFootnote
import app.trainy.ui.components.SettingsGroup
import app.trainy.ui.components.SettingsRow
import app.trainy.ui.components.SettingsSectionLabel
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.theme.TrainyColors

// The Help Centre pages and About in Settings (SettingsHelpPages.swift).

/** Buy Me a Coffee's yellow. */
internal val Coffee = Color(0xFFFFDD00)

private val cardShape = RoundedCornerShape(20.dp)

// MARK: FAQ

private class FAQEntry(val question: String, val answer: String)

private val faqEntries = listOf(
    FAQEntry(
        "Where does Trainy get its train data?",
        "From Indian Railways' running information, which Trainy reads through data providers that collect it from the railway's systems. Trainy's server checks it often and sends it to your phone. Trainy is not an official Indian Railways app.",
    ),
    FAQEntry(
        "How accurate are the delays?",
        "As accurate as the railway's reports. A train reports at stations, so between two stations Trainy estimates where it is. A delay can jump when a new report comes in.",
    ),
    FAQEntry(
        "Why is my platform missing or different?",
        "Stations announce platforms, often only a short while before the train comes in, and they can change. Trainy shows a platform once the railway publishes it. When it differs from the station's announcement, go by the station.",
    ),
    FAQEntry(
        "How do friends and share codes work?",
        "Sign in with Apple and you get a 6-letter share code. Enter a friend's code and you become friends both ways: each of you sees the other's upcoming trains. Remove a friend at any time and they stop seeing yours. Friends are free.",
    ),
    FAQEntry(
        "What does Trainy keep about me?",
        "Your first name, the trains you follow, your friends and your past trips. They stay on this phone, and if you sign in with Apple they're backed up so you get them back on a new phone. Trainy gets no email from Apple, and your location never leaves your phone. You can export or erase everything in Account Data.",
    ),
    FAQEntry(
        "What's in Trainy Pro?",
        "Platform alerts, delay forecasts, where to stand for your coach, live updates on the lock screen and the full Passport. A Journey Pass unlocks Pro for one train, a Season Ticket for every train for a year, and Lifetime for good. Following trains, friends and the Passport's basics stay free.",
    ),
    FAQEntry(
        "Why isn't my train on the lock screen?",
        "Check that notifications are on for Trainy in the Settings app and that the train has Pro. Trainy starts a live update by itself about 3 hours before departure, or straight away from the train's page.",
    ),
    FAQEntry(
        "What is the Passport?",
        "Every journey you finish is kept in your Passport: the distance, time on trains, stations and states, and a map of the lines you've travelled. Add older journeys from Import Past Trips.",
    ),
    FAQEntry(
        "Does Trainy work without internet?",
        "It shows the last update it loaded and says how old it is. Once you're back online it catches up by itself.",
    ),
)

/** How Trainy works, as questions that open in place. */
@Composable
fun FAQPage() {
    val open = remember { mutableStateListOf<Int>() }
    SettingsPage(intro = "How Trainy works, in short.") {
        SettingsGroup {
            faqEntries.forEachIndexed { index, entry ->
                val expanded = index in open
                FAQRow(entry, expanded) { if (expanded) open.remove(index) else open.add(index) }
            }
        }
        SettingsFootnote("Something else? Write to us from Contact Us.")
    }
}

@Composable
private fun FAQRow(entry: FAQEntry, expanded: Boolean, onToggle: () -> Unit) {
    val turn by animateFloatAsState(if (expanded) 180f else 0f, label = "chevron")
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(4.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .clickable(onClick = onToggle)
            .semantics { stateDescription = if (expanded) "Expanded" else "Collapsed" }
            .padding(horizontal = 16.dp, vertical = 14.dp),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Text(entry.question, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Icon(Icons.Rounded.ExpandMore, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.rotate(turn))
        }
        AnimatedVisibility(expanded, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            Text(
                entry.answer,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

// MARK: Contact Us

/** Email, WhatsApp or call the person who builds Trainy (Figma 31), and the coffee card. */
@Composable
fun ContactPage() {
    val context = LocalContext.current
    SettingsPage(intro = "A question, an idea, or a train that looks wrong? Write or call Shreyas, who builds Trainy.") {
        SettingsGroup {
            ContactRow(Icons.Rounded.Mail, MaterialTheme.colorScheme.onSurfaceVariant, "Email", TrainyLinks.email) { context.writeEmail(TrainyLinks.email) }
            ContactRow(Icons.AutoMirrored.Rounded.Chat, TrainyColors.OnTime, "WhatsApp", TrainyLinks.phone) { context.openLink(TrainyLinks.whatsApp) }
            ContactRow(Icons.Rounded.Call, MaterialTheme.colorScheme.onSurfaceVariant, "Call", TrainyLinks.phone) { context.dial(TrainyLinks.call) }
        }
        SettingsFootnote("Include the train number and date when something looks wrong.")
        Spacer(Modifier.height(8.dp))
        CoffeeCard()
    }
}

@Composable
private fun ContactRow(icon: ImageVector, tint: Color, label: String, value: String, onClick: () -> Unit) {
    SettingsRow(
        title = label,
        detail = value,
        icon = icon,
        iconTint = tint,
        onClick = onClick,
        modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = "$label $value" },
    )
}

/** "Enjoying Trainy?" with the Buy Me a Coffee button (Figma 31). */
@Composable
fun CoffeeCard(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    Column(
        modifier
            .fillMaxWidth()
            .clip(cardShape)
            .background(Coffee.copy(alpha = 0.1f))
            .border(1.dp, Coffee.copy(alpha = 0.3f), cardShape)
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Coffee, null, tint = Coffee)
            Spacer(Modifier.width(12.dp))
            Text("Enjoying Trainy?", style = MaterialTheme.typography.titleMedium)
        }
        Text(
            "Trainy is built by one person. A coffee keeps the trains running.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 16.dp),
        )
        // The shared primary button, in Buy Me a Coffee's own colour.
        PrimaryButton(
            onClick = { context.openLink(TrainyLinks.coffee) },
            colors = ButtonDefaults.buttonColors(containerColor = Coffee, contentColor = Color.Black),
        ) {
            Text("Buy Me a Coffee", modifier = Modifier.padding(horizontal = 8.dp))
        }
    }
}

// MARK: What's New

private class NewItem(val icon: ImageVector, val title: String, val detail: String)

private val newItems = listOf(
    NewItem(Icons.Rounded.NotificationsActive, "Live Update from the train page", "Start or stop a train's live notification right from its page."),
    NewItem(Icons.Rounded.Alarm, "Alarms survive a restart", "Wake-up alarms are set again after your phone restarts or the app updates."),
    NewItem(Icons.Rounded.Settings, "Settings from your profile", "Open Settings from your profile, and your alerts from My Trains."),
    NewItem(Icons.Rounded.Group, "Friends are free", "Anyone signed in can add friends, no Pro needed."),
    NewItem(Icons.Rounded.SwapHoriz, "Friends both ways", "Add a friend's code and you're friends with each other."),
    NewItem(Icons.AutoMirrored.Rounded.MenuBook, "Friends' Passports", "See where your friends have travelled."),
    NewItem(Icons.Rounded.NotificationsActive, "Manage friends", "Remove friends and choose alerts for each one."),
    NewItem(Icons.Rounded.WbSunny, "Weather at both ends", "Good to Know shows the weather where you leave and arrive."),
    NewItem(Icons.Rounded.Settings, "Settings", "Everything in one place, with help and ways to reach us."),
    NewItem(Icons.Rounded.CalendarMonth, "Calendar Sync", "Your upcoming trains in your calendar."),
    NewItem(Icons.Rounded.ConfirmationNumber, "Add from a Ticket", "Paste an IRCTC SMS or email to add its trains."),
    NewItem(Icons.Rounded.Schedule, "Units and Time", "12 or 24-hour times, kilometres or miles."),
    NewItem(Icons.Rounded.Alarm, "Wake-up alarm", "An alarm before your stop, so you don't sleep past it."),
    NewItem(Icons.Rounded.TableRows, "Stations delay board", "How late trains are running at a station."),
    NewItem(Icons.Rounded.Coffee, "Contact and Buy Me a Coffee", "Write, call or send a coffee to the person who builds Trainy."),
)

@Composable
fun WhatsNewPage() {
    SettingsPage(intro = "Version 1.1.2") {
        TrainyCard(shape = cardShape) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                for (item in newItems) {
                    Row(verticalAlignment = Alignment.Top) {
                        Icon(item.icon, null, tint = TrainyColors.Yellow, modifier = Modifier.padding(top = 2.dp).size(22.dp))
                        Spacer(Modifier.width(14.dp))
                        Column {
                            Text(item.title, style = MaterialTheme.typography.titleMedium)
                            Text(item.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

// MARK: About

/** Version, where the data comes from, and links. */
@Composable
fun AboutPage() {
    val context = LocalContext.current
    SettingsPage {
        TrainyCard(shape = cardShape) {
            Text("Trainy", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text("Version ${AppVersion.text}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "Follow Indian trains live, with your platform, your coach and your friends' journeys.",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 8.dp),
            )
        }

        SettingsSectionLabel("Where the data comes from")
        TrainyCard(shape = cardShape) {
            DataSource(Icons.Rounded.Train, "Train running", "Indian Railways' running information, through data providers. Times are Indian Standard Time.")
            SourceLink("Data by RailRadar") { context.openLink(TrainyLinks.railRadar) }
            HorizontalDivider(Modifier.padding(vertical = 10.dp))
            DataSource(Icons.Rounded.Cloud, "Weather", "Apple Weather.")
            SourceLink("Weather data sources") { context.openLink(TrainyLinks.weatherAttribution) }
        }

        SettingsGroup {
            SettingsRow("Website", accessory = RowAccessory.external, onClick = { context.openLink(TrainyLinks.website) })
            SettingsRow("Privacy Policy", accessory = RowAccessory.external, onClick = { context.openLink(TrainyLinks.privacy) })
            SettingsRow("Support", accessory = RowAccessory.external, onClick = { context.openLink(TrainyLinks.support) })
            SettingsRow("Write a Review", accessory = RowAccessory.external, onClick = { context.openPlayStore() })
        }

        SettingsFootnote("Trainy is not affiliated with Indian Railways or IRCTC.")
    }
}

@Composable
private fun DataSource(icon: ImageVector, title: String, detail: String) {
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(30.dp))
        Spacer(Modifier.width(12.dp))
        Column {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun SourceLink(text: String, onClick: () -> Unit) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier
            .padding(start = 30.dp)
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
    )
}
