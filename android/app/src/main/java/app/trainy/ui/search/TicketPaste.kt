package app.trainy.ui.search

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.trainy.core.Format
import app.trainy.core.TicketText
import app.trainy.core.tr

/**
 * Reads a PNR from a copied IRCTC SMS or e-ticket.
 *
 * iOS scans the paper or screen ticket with the camera (VisionKit). Android
 * has no built-in text recogniser reachable by an Intent, and the app ships
 * no OCR library, so here the ticket comes in as text: the user copies the
 * booking SMS or the e-ticket email and taps "Paste ticket". The text goes
 * through the same parser as on iOS, [TicketText.pnrs]. One PNR is used
 * straight away; several are offered in [TicketPasteChooser].
 */
internal class TicketPaste(private val context: Context) {
    /** PNRs found in the pasted text while the user picks one. */
    var choices by mutableStateOf<List<String>>(emptyList())

    /**
     * Looks at the clipboard. Calls [onPNR] with the only PNR found, or opens
     * the chooser for several; returns what to tell the user when there is none.
     */
    fun paste(onPNR: (String) -> Unit): String? {
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        val text = clipboard?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
        if (text.isBlank()) return tr("Copy the booking SMS or e-ticket from IRCTC first, then tap Paste ticket.")
        val found = TicketText.pnrs(text)
        return when (found.size) {
            0 -> tr("No PNR in the copied text. Copy the booking SMS or e-ticket from IRCTC, then try again.")
            1 -> { onPNR(found[0]); null }
            else -> { choices = found; null }
        }
    }
}

@Composable
internal fun rememberTicketPaste(): TicketPaste {
    val context = LocalContext.current
    return remember(context) { TicketPaste(context) }
}

/** Lets the user pick one of several PNRs found in the pasted ticket. */
@Composable
internal fun TicketPasteChooser(paste: TicketPaste, onPNR: (String) -> Unit) {
    if (paste.choices.isEmpty()) return
    AlertDialog(
        onDismissRequest = { paste.choices = emptyList() },
        title = { Text(tr("Which booking?")) },
        text = {
            Column {
                for (pnr in paste.choices) {
                    Text(
                        Format.pnr(pnr),
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { paste.choices = emptyList(); onPNR(pnr) }
                            .padding(vertical = 14.dp),
                    )
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = { paste.choices = emptyList() }) { Text(tr("Cancel")) } },
    )
}
