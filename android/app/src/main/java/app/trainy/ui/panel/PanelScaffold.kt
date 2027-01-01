package app.trainy.ui.panel

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt
import app.trainy.core.tr

/**
 * Where the tabs' panels sit, chosen once by the root from the window width
 * (see `PanelGeometry` in :core) and handed down, so the panels, the map and
 * the floating bars all agree.
 */
@Immutable
data class PanelLayout(val sideWidth: Dp?) {
    val isSide get() = sideWidth != null

    companion object {
        val BottomSheet = PanelLayout(null)
        val SideEdge = 12.dp
        val SideFoot = 8.dp
        val SideCornerRadius = 28.dp
        /** Share of the screen the half-height sheet covers; the map frames routes above it. */
        const val COLLAPSED = 0.52f
    }
}

val LocalPanelLayout = staticCompositionLocalOf { PanelLayout.BottomSheet }

/**
 * How far up the screen a tab's bottom sheet reaches, in px, so the search bar
 * over the map can get out of its way as the sheet rises. The root gives each
 * tab its own; the sheet that is showing writes into it.
 */
class SheetReach {
    var heightPx by mutableFloatStateOf(0f)
}

val LocalSheetReach = staticCompositionLocalOf<SheetReach?> { null }

/** Room a side column leaves at its top for the search bar the root draws there (Figma 67). */
val LocalSideTopSpace = compositionLocalOf { 0.dp }

/** Lets content inside a sheet ask the sheet to expand or collapse (e.g. when a search field gets focus). */
class PanelController internal constructor(
    private val expandTo: (Boolean) -> Unit,
    private val expandedNow: () -> Boolean,
) {
    val isExpanded: Boolean get() = expandedNow()
    fun expand() = expandTo(true)
    fun collapse() = expandTo(false)
}

val LocalPanelController = compositionLocalOf<PanelController?> { null }

/**
 * A panel over the shared map (the map is drawn by the root, so it stays put
 * when the tab changes). Port of the iOS `PanelScaffold`.
 *
 * On a phone the panel is a bottom sheet with two heights that behaves like a
 * map app's sheet (and like Flighty's):
 * - at half height the content does not scroll; dragging up anywhere on the
 *   panel raises the sheet first,
 * - once the sheet is fully up the content scrolls,
 * - pulling down while the content is at its top lowers the sheet again.
 *
 * On a wide screen (an open foldable, a tablet, a phone on its side) the panel
 * is a floating column on the leading side and the map takes the rest.
 *
 * @param header stays pinned at the top while the content scrolls; dragging it moves the sheet.
 * @param aboveSheet floats just above the sheet's top-right corner (the "Add train" FAB) and fades out as the sheet rises.
 * @param topStart floats over the map's top-left corner (a back button) on a phone, and fades out as the sheet rises over it.
 */
@Composable
fun PanelScaffold(
    modifier: Modifier = Modifier,
    collapsed: Float = PanelLayout.COLLAPSED,
    startExpanded: Boolean = false,
    panelHidden: Boolean = false,
    /** Changing this key collapses the sheet back to half height and scrolls to the top. */
    resetKey: Any? = null,
    footerSpace: Dp = 120.dp,
    header: (@Composable () -> Unit)? = null,
    aboveSheet: (@Composable () -> Unit)? = null,
    topStart: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val layout = LocalPanelLayout.current
    val side = layout.sideWidth
    if (side != null) {
        SideColumn(side, panelHidden, header, footerSpace, modifier, content)
    } else {
        BottomSheet(collapsed, startExpanded, panelHidden, resetKey, footerSpace, header, aboveSheet, topStart, modifier, content)
    }
}

@Composable
private fun SideColumn(
    width: Dp,
    hidden: Boolean,
    header: (@Composable () -> Unit)?,
    footerSpace: Dp,
    modifier: Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val alpha by animateFloatAsState(if (hidden) 0f else 1f, label = "side-alpha")
    val bars = WindowInsets.systemBars.asPaddingValues()
    val scroll = rememberScrollState()
    val controller = remember { PanelController({}, { true }) }
    val topSpace by animateDpAsState(LocalSideTopSpace.current, label = "side-top")
    Box(modifier.fillMaxSize()) {
        Column(
            Modifier
                .padding(start = PanelLayout.SideEdge, top = bars.calculateTopPadding() + PanelLayout.SideFoot, bottom = bars.calculateBottomPadding() + PanelLayout.SideFoot)
                .width(width)
                .fillMaxHeight()
                .alpha(alpha)
                .clip(RoundedCornerShape(PanelLayout.SideCornerRadius))
                .background(MaterialTheme.colorScheme.surfaceContainerLow)
                .then(if (hidden) Modifier.semantics { contentDescription = "" } else Modifier)
        ) {
            CompositionLocalProvider(LocalPanelController provides controller) {
                if (header != null) Box(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp + topSpace)) { header() }
                Column(
                    Modifier
                        .fillMaxWidth()
                        .verticalScroll(scroll)
                        .padding(start = 16.dp, end = 16.dp, top = 12.dp + if (header == null) topSpace else 0.dp, bottom = footerSpace),
                    content = content,
                )
            }
        }
        if (hidden) Box(Modifier.width(width).fillMaxHeight().clickable(remember { MutableInteractionSource() }, null) {})
    }
}

/** The draggable two-height sheet used on a phone held upright. */
@Composable
private fun BottomSheet(
    collapsed: Float,
    startExpanded: Boolean,
    hidden: Boolean,
    resetKey: Any?,
    footerSpace: Dp,
    header: (@Composable () -> Unit)?,
    aboveSheet: (@Composable () -> Unit)?,
    topStart: (@Composable () -> Unit)?,
    modifier: Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    BoxWithConstraints(modifier.fillMaxSize()) {
        val density = LocalDensity.current
        val topInset = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        val full = constraints.maxHeight.toFloat()
        val small = full * collapsed
        val large = full - with(density) { (topInset + 8.dp).toPx() }
        val minHeight = small * 0.85f

        val height = remember { SheetHeight(if (startExpanded) large else small) }
        val scroll = rememberScrollState()
        val scope = rememberCoroutineScope()
        val focus = LocalFocusManager.current

        // Keep the resting heights right when the window size changes (rotation, fold).
        LaunchedEffect(small, large) {
            height.value = if (height.value > (small + large) / 2) large else small
        }

        val sheet = remember(small, large) { SheetMotion(height, scroll, small, large, minHeight, scope) { focus.clearFocus() } }

        LaunchedEffect(resetKey) {
            if (resetKey != null) sheet.settle(expand = startExpanded)
        }

        // Tell the root how high this sheet is while it's the one showing.
        val reach = LocalSheetReach.current
        if (reach != null) {
            LaunchedEffect(reach, hidden) {
                if (!hidden) snapshotFlow { height.value }.collect { reach.heightPx = it }
            }
        }

        val expanded by remember { derivedStateOf { height.value >= large - 1f } }
        val hideOffset by animateFloatAsState(if (hidden) 1f else 0f, spring(stiffness = Spring.StiffnessMediumLow), label = "sheet-hide")
        val controller = remember(sheet) { PanelController({ sheet.settle(it) }, { height.value >= large - 1f }) }

        val sheetHeightDp = with(density) { height.value.toDp() }

        // Something floating above the sheet's top edge (the Add train button).
        if (aboveSheet != null) {
            val fade = ((large - height.value) / (large - small)).coerceIn(0f, 1f)
            Box(
                Modifier
                    .align(Alignment.BottomEnd)
                    .offset { IntOffset(0, -(height.value + with(density) { 16.dp.toPx() }).roundToInt() + (hideOffset * (height.value + 200)).roundToInt()) }
                    .padding(end = 16.dp)
                    .graphicsLayer { alpha = fade * (1f - hideOffset) }
            ) { if (fade > 0.05f && !hidden) aboveSheet() }
        }

        // Something over the map's top-left corner (the back button); gone once the sheet covers it.
        if (topStart != null) {
            val cover = with(density) { (topInset + 72.dp).toPx() }
            val fade = ((full - cover - height.value) / (small * 0.25f)).coerceIn(0f, 1f) * (1f - hideOffset)
            Box(
                Modifier
                    .align(Alignment.TopStart)
                    .padding(start = 16.dp, top = topInset + 12.dp)
                    .graphicsLayer { alpha = fade }
            ) { if (fade > 0.05f) topStart() }
        }

        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(sheetHeightDp)
                .offset { IntOffset(0, (hideOffset * (height.value + 60)).roundToInt()) }
                .clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                .background(MaterialTheme.colorScheme.surfaceContainerLow)
                .nestedScroll(sheet.connection)
        ) {
            CompositionLocalProvider(LocalPanelController provides controller) {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .draggable(rememberDraggableState { sheet.dragBy(it) }, Orientation.Vertical, onDragStopped = { v -> sheet.release(v) })
                ) {
                    Column {
                        Grabber(expanded) { sheet.settle(!expanded) }
                        if (header != null) {
                            Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp)) { header() }
                            val scrolled by remember { derivedStateOf { scroll.value > 0 } }
                            HorizontalDivider(Modifier.alpha(if (scrolled) 1f else 0f), color = MaterialTheme.colorScheme.outlineVariant)
                        }
                    }
                }
                Column(
                    Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .verticalScroll(scroll)
                        .padding(start = 16.dp, end = 16.dp, bottom = footerSpace),
                    content = content,
                )
            }
        }
    }
}

@Composable
private fun Grabber(expanded: Boolean, onTap: () -> Unit) {
    Box(
        Modifier
            .fillMaxWidth()
            .height(28.dp)
            .clickable(remember { MutableInteractionSource() }, null, onClick = onTap)
            .semantics { contentDescription = if (expanded) tr("Collapse panel") else tr("Expand panel") },
        contentAlignment = Alignment.Center,
    ) {
        Spacer(
            Modifier
                .size(width = 32.dp, height = 4.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f))
        )
    }
}

/**
 * The sheet's motion: the nested-scroll rules that make the content and the
 * sheet share one drag, and the settle between the two heights.
 */
/** The sheet's current height in pixels, moved directly by drags and animated by settles. */
private class SheetHeight(initial: Float) {
    var value by mutableFloatStateOf(initial)
    var job: Job? = null
}

private class SheetMotion(
    private val height: SheetHeight,
    private val scroll: ScrollState,
    private val small: Float,
    private val large: Float,
    private val minHeight: Float,
    private val scope: CoroutineScope,
    private val onDragStart: () -> Unit,
) {
    /** True while the current drag is moving the sheet rather than the content. */
    private var movingSheet = false
    private var keyboardDismissed = false

    private fun setHeight(value: Float) {
        height.job?.cancel()
        height.value = value.coerceIn(minHeight, large)
    }

    /** Drag on the grabber or pinned header: always moves the sheet. Positive delta is downwards. */
    fun dragBy(delta: Float) {
        if (!keyboardDismissed) { keyboardDismissed = true; onDragStart() }
        movingSheet = true
        setHeight(height.value - delta)
    }

    fun release(velocity: Float) {
        keyboardDismissed = false
        movingSheet = false
        val v = velocity
        val mid = (small + large) / 2
        val expand = when {
            v < -900f -> true
            v > 900f -> false
            else -> height.value > mid
        }
        settle(expand)
    }

    fun settle(expand: Boolean) {
        height.job?.cancel()
        height.job = scope.launch {
            animate(height.value, if (expand) large else small, animationSpec = spring(dampingRatio = 0.9f, stiffness = Spring.StiffnessMediumLow)) { v, _ ->
                height.value = v
            }
        }
        if (!expand) scope.launch { scroll.animateScrollTo(0) }
    }

    val connection = object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            if (source != NestedScrollSource.UserInput) return Offset.Zero
            val dy = available.y
            if (abs(dy) > 1f && !keyboardDismissed) { keyboardDismissed = true; onDragStart() }
            // Finger moving up while the sheet is not fully raised: raise the sheet first.
            if (dy < 0 && height.value < large - 0.5f) {
                val newHeight = (height.value - dy).coerceAtMost(large)
                val used = height.value - newHeight
                movingSheet = true
                setHeight(newHeight)
                return Offset(0f, used)
            }
            // Finger moving down while the sheet is being pulled down: keep lowering it.
            if (dy > 0 && movingSheet && height.value < large - 0.5f) {
                setHeight(height.value - dy)
                return Offset(0f, dy)
            }
            return Offset.Zero
        }

        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            if (source != NestedScrollSource.UserInput) return Offset.Zero
            // Content is at its top and the finger keeps pulling down: lower the sheet.
            if (available.y > 0) {
                movingSheet = true
                setHeight(height.value - available.y)
                return Offset(0f, available.y)
            }
            return Offset.Zero
        }

        override suspend fun onPreFling(available: Velocity): Velocity {
            keyboardDismissed = false
            if (!movingSheet) return Velocity.Zero
            movingSheet = false
            val v = available.y
            val atLarge = height.value >= large - 0.5f
            val expand = when {
                atLarge && v <= 0 -> true
                v < -900f -> true
                v > 900f -> false
                else -> height.value > (small + large) / 2
            }
            settle(expand)
            return available
        }

        override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
            keyboardDismissed = false
            if (height.value < large - 0.5f && height.value != small) settle(height.value > (small + large) / 2)
            return Velocity.Zero
        }
    }
}

/** How much of the shared map the panel covers, so routes are framed in the part that stays visible. */
object MapInsets {
    fun bottom(screenHeight: Dp, layout: PanelLayout): Dp = if (layout.isSide) 0.dp else screenHeight * PanelLayout.COLLAPSED
    fun start(layout: PanelLayout): Dp = layout.sideWidth?.let { it + PanelLayout.SideEdge } ?: 0.dp
}
