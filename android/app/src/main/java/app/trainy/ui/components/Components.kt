package app.trainy.ui.components

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.trainy.core.StatusKind
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.theme.TrainyType
import kotlinx.coroutines.launch

// MARK: Colours

/** The colour a [StatusKind] is drawn in. */
@Composable
fun statusColor(kind: StatusKind): Color = when (kind) {
    StatusKind.good -> TrainyColors.OnTime
    StatusKind.warn -> TrainyColors.Late
    StatusKind.bad -> TrainyColors.Cancelled
    StatusKind.hot -> TrainyColors.Yellow
    StatusKind.neutral -> MaterialTheme.colorScheme.onSurfaceVariant
}

/** Parses "#RRGGBB" / "RRGGBB" (friend colours come from the server like this). */
fun colorOf(hex: String, fallback: Color = TrainyColors.Route): Color =
    runCatching { Color(("FF" + hex.removePrefix("#").takeLast(6)).toLong(16)) }.getOrDefault(fallback)

// MARK: Cards and rows

/** The standard card on a sheet (#1D2025, radius 16). */
@Composable
fun TrainyCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    color: Color = MaterialTheme.colorScheme.surfaceContainer,
    brush: Brush? = null,
    shape: RoundedCornerShape = RoundedCornerShape(16.dp),
    contentPadding: PaddingValues = PaddingValues(16.dp),
    content: @Composable ColumnScope.() -> Unit,
) {
    val base = modifier.fillMaxWidth().clip(shape)
    val filled = if (brush != null) base.background(brush) else base.background(color)
    Column(
        (if (onClick != null) filled.clickable(onClick = onClick) else filled).padding(contentPadding),
        content = content,
    )
}

/** Section title inside a sheet ("Good to know", "Upcoming"). */
@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, trailing: (@Composable RowScope.() -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(top = 20.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
        trailing?.invoke(this)
    }
}

/** Small caps label above a group ("TRAVELLING NOW", "TRAINS"). */
@Composable
fun Overline(text: String, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Text(text.uppercase(), style = TrainyType.overline, color = color, modifier = modifier)
}

/** A tappable settings-style row with an icon, title, optional detail and a chevron. */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    iconTint: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    detail: String? = null,
    value: String? = null,
    chevron: Boolean = true,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = iconTint, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(16.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (detail != null) Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (value != null) Text(value, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (trailing != null) trailing()
        else if (chevron && onClick != null) Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Rows grouped in one rounded card with thin gaps, as in the Figma settings screens. */
@Composable
fun RowGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceContainer),
        content = content,
    )
}

// MARK: Badges

/** Round initials avatar. */
@Composable
fun Avatar(initials: String, color: Color, size: Dp = 40.dp, ring: Boolean = false, modifier: Modifier = Modifier) {
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .then(if (ring) Modifier.border(2.dp, Color.White, CircleShape) else Modifier)
            .background(color),
        contentAlignment = Alignment.Center,
    ) {
        // No name yet (signed out): a person, not a "?".
        if (initials.isBlank() || initials == "?") Icon(Icons.Rounded.Person, null, tint = Color.White, modifier = Modifier.size(size * 0.55f))
        else Text(initials, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.38f).sp, maxLines = 1)
    }
}

/**
 * Platform badge: "PF" small over the number (Figma 02). Yellow when [hot]
 * (your train, or one boarding now); grey otherwise, as on a station board (Figma 05).
 */
@Composable
fun PlatformBadge(platform: String, modifier: Modifier = Modifier, size: Dp = 44.dp, hot: Boolean = true) {
    val fill = if (hot) TrainyColors.Yellow else MaterialTheme.colorScheme.surfaceContainerHighest
    Column(
        modifier
            .size(size, size + 4.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(fill)
            .semantics(mergeDescendants = true) { contentDescription = "Platform ${platform.ifEmpty { "–" }}" },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("PF", color = if (hot) TrainyColors.OnYellowSoft else MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp, fontWeight = FontWeight.Medium, lineHeight = 11.sp)
        Text(platform.ifEmpty { "–" }, color = if (hot) TrainyColors.OnYellow else MaterialTheme.colorScheme.onSurface, fontSize = 20.sp, fontWeight = FontWeight.Bold, lineHeight = 22.sp, maxLines = 1, overflow = TextOverflow.Clip)
    }
}

/** Small yellow "PRO" tag. */
@Composable
fun ProTag(modifier: Modifier = Modifier) {
    Text(
        "PRO",
        modifier = modifier.clip(RoundedCornerShape(6.dp)).background(TrainyColors.Yellow).padding(horizontal = 6.dp, vertical = 2.dp),
        color = TrainyColors.OnYellow,
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
    )
}

/**
 * Round close button used at the top right of sheets (Figma 02: tonal circle with ✕).
 * The circle is the M3 default 40dp; the button keeps its 48dp touch target.
 */
@Composable
fun CloseButton(onClick: () -> Unit, modifier: Modifier = Modifier, description: String = "Close") {
    FilledTonalIconButton(
        onClick = onClick,
        modifier = modifier.semantics { contentDescription = description },
        colors = IconButtonDefaults.filledTonalIconButtonColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
    ) { Icon(Icons.Rounded.Close, null) }
}

// MARK: Sheets and pages

/**
 * iOS `.sheet`: a modal M3 bottom sheet that opens fully. The content is
 * scrollable; give it a title row with [SheetHeader].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainySheet(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    scrollable: Boolean = true,
    /** Wider than the M3 default (640dp) for two-column sheets on unfolded foldables. */
    sheetMaxWidth: Dp = BottomSheetDefaults.SheetMaxWidth,
    content: @Composable ColumnScope.(close: () -> Unit) -> Unit,
) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val close: () -> Unit = { scope.launch { state.hide() }.invokeOnCompletion { onDismiss() } }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        modifier = modifier.statusBarsPadding(),
        sheetMaxWidth = sheetMaxWidth,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .then(if (scrollable) Modifier.verticalScroll(rememberScrollState()) else Modifier)
                .padding(start = 16.dp, end = 16.dp, bottom = 24.dp)
                .navigationBarsPadding(),
        ) { content(close) }
    }
}

/** Title row for a sheet: big title, optional subtitle, round close button. */
@Composable
fun SheetHeader(title: String, onClose: (() -> Unit)?, modifier: Modifier = Modifier, subtitle: String? = null, onBack: (() -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        if (onBack != null) {
            IconButton(onClick = onBack, modifier = Modifier.semantics { contentDescription = "Back" }) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, null)
            }
            Spacer(Modifier.width(4.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineSmall)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (onClose != null) CloseButton(onClose)
    }
}

/** iOS `.fullScreenCover`: a full-screen page above everything, closed with back. */
@Composable
fun FullScreenPage(
    onDismiss: () -> Unit,
    background: Color = MaterialTheme.colorScheme.surface,
    content: @Composable () -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = background) { content() }
    }
}

/**
 * In-sheet navigation (iOS `NavigationLink` inside a sheet) without a
 * navigation library: pages are pushed and popped on a small stack and the
 * content slides between them. Back pops a page before it closes the sheet.
 */
class SheetStack<T : Any>(root: T) {
    val pages = mutableStateListOf(root)
    val top: T get() = pages.last()
    val canPop get() = pages.size > 1
    fun push(page: T) { pages.add(page) }
    fun pop() { if (pages.size > 1) pages.removeAt(pages.lastIndex) }
}

/**
 * A stack that keeps its pages through rotation and process death; pages
 * must be saveable in a Bundle (an enum, or Serializable). [above] are pushed
 * over [root] at the start.
 */
@Composable
fun <T : Any> rememberSheetStack(root: T, vararg above: T): SheetStack<T> = rememberSaveable(
    saver = listSaver(
        save = { it.pages.toList() },
        restore = { pages -> SheetStack(pages.first()).apply { pages.drop(1).forEach(::push) } },
    ),
) { SheetStack(root).apply { above.forEach(::push) } }

@Composable
fun <T : Any> SheetStackHost(stack: SheetStack<T>, content: @Composable (T) -> Unit) {
    BackHandler(enabled = stack.canPop) { stack.pop() }
    val depth = stack.pages.size
    AnimatedContent(
        targetState = stack.top to depth,
        transitionSpec = {
            val forward = targetState.second >= initialState.second
            (slideInHorizontally { if (forward) it / 3 else -it / 3 } + fadeIn()) togetherWith
                (slideOutHorizontally { if (forward) -it / 3 else it / 3 } + fadeOut())
        },
        label = "sheet-stack",
    ) { (page, _) -> content(page) }
}

/** Space so the last row clears the floating nav bar / toolbar. */
@Composable
fun BottomBarSpace() = Spacer(Modifier.height(96.dp).windowInsetsPadding(WindowInsets.systemBars))
