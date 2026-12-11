package app.trainy.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.LocalContentColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/**
 * Colours from the "Trainy M3" variables in the Trainy Android Figma file
 * (Dark mode; the app is dark only, like the iOS app). Material Theme Builder
 * scheme from seed #6EA8FF with a yellow tertiary.
 */
object TrainyColors {
    val Yellow = Color(0xFFFFD60A)
    val OnYellow = Color(0xFF1A1400)
    val OnYellowSoft = Color(0xFF3A2F00)
    val OnTime = Color(0xFF4ADE80)
    val Late = Color(0xFFFFA94D)
    val Cancelled = Color(0xFFFF6B6B)
    val Route = Color(0xFF6EA8FF)
    val RouteBright = Color(0xFFDCE9FF)
    val StopDot = Color(0xFF4C8DFF)
    val MapLand = Color(0xFF3E4A3A)
    val MapWater = Color(0xFF14254A)
    val AccentBlue = Color(0xFF6EA8FF)

    // M3 scheme (dark)
    val Primary = Color(0xFFA8C8FF)
    val OnPrimary = Color(0xFF003061)
    val PrimaryContainer = Color(0xFF6EA8FF)
    val OnPrimaryContainer = Color(0xFF003C77)
    val Secondary = Color(0xFFB3C7ED)
    val OnSecondary = Color(0xFF1C314F)
    val SecondaryContainer = Color(0xFF334767)
    val OnSecondaryContainer = Color(0xFFA2B6DB)
    val Tertiary = Color(0xFFE9C400)
    val OnTertiary = Color(0xFF3B2F00)
    val TertiaryContainer = Color(0xFFC4A400)
    val OnTertiaryContainer = Color(0xFF483B00)
    val Error = Color(0xFFFFB4AB)
    val OnError = Color(0xFF690005)
    val ErrorContainer = Color(0xFF93000A)
    val OnErrorContainer = Color(0xFFFFDAD6)
    val Surface = Color(0xFF111319)
    val OnSurface = Color(0xFFE1E2EA)
    val SurfaceVariant = Color(0xFF424751)
    val OnSurfaceVariant = Color(0xFFC2C6D3)
    val Outline = Color(0xFF8C919D)
    val OutlineVariant = Color(0xFF424751)
    val InverseSurface = Color(0xFFE1E2EA)
    val InverseOnSurface = Color(0xFF2E3036)
    val InversePrimary = Color(0xFF105EB0)
    val SurfaceDim = Color(0xFF111319)
    val SurfaceBright = Color(0xFF37393F)
    val SurfaceContainerLowest = Color(0xFF0C0E13)
    val SurfaceContainerLow = Color(0xFF191C21)
    val SurfaceContainer = Color(0xFF1D2025)
    val SurfaceContainerHigh = Color(0xFF272A30)
    val SurfaceContainerHighest = Color(0xFF32353B)
}

private val scheme = darkColorScheme(
    primary = TrainyColors.Primary,
    onPrimary = TrainyColors.OnPrimary,
    primaryContainer = TrainyColors.PrimaryContainer,
    onPrimaryContainer = TrainyColors.OnPrimaryContainer,
    inversePrimary = TrainyColors.InversePrimary,
    secondary = TrainyColors.Secondary,
    onSecondary = TrainyColors.OnSecondary,
    secondaryContainer = TrainyColors.SecondaryContainer,
    onSecondaryContainer = TrainyColors.OnSecondaryContainer,
    tertiary = TrainyColors.Tertiary,
    onTertiary = TrainyColors.OnTertiary,
    tertiaryContainer = TrainyColors.TertiaryContainer,
    onTertiaryContainer = TrainyColors.OnTertiaryContainer,
    background = TrainyColors.Surface,
    onBackground = TrainyColors.OnSurface,
    surface = TrainyColors.Surface,
    onSurface = TrainyColors.OnSurface,
    surfaceVariant = TrainyColors.SurfaceVariant,
    onSurfaceVariant = TrainyColors.OnSurfaceVariant,
    surfaceTint = TrainyColors.Primary,
    inverseSurface = TrainyColors.InverseSurface,
    inverseOnSurface = TrainyColors.InverseOnSurface,
    error = TrainyColors.Error,
    onError = TrainyColors.OnError,
    errorContainer = TrainyColors.ErrorContainer,
    onErrorContainer = TrainyColors.OnErrorContainer,
    outline = TrainyColors.Outline,
    outlineVariant = TrainyColors.OutlineVariant,
    scrim = Color.Black,
    surfaceBright = TrainyColors.SurfaceBright,
    surfaceDim = TrainyColors.SurfaceDim,
    surfaceContainer = TrainyColors.SurfaceContainer,
    surfaceContainerHigh = TrainyColors.SurfaceContainerHigh,
    surfaceContainerHighest = TrainyColors.SurfaceContainerHighest,
    surfaceContainerLow = TrainyColors.SurfaceContainerLow,
    surfaceContainerLowest = TrainyColors.SurfaceContainerLowest,
)

/** Roboto (the system font), with the M3 type scale. Big clock times use [TrainyType.time]. */
private val typography = Typography()

object TrainyType {
    /** The large departure/arrival clock in the train sheet ("17:00"). */
    val time = TextStyle(fontFamily = FontFamily.Default, fontWeight = FontWeight.Normal, fontSize = 48.sp, lineHeight = 52.sp)
    /** Countdown in a train row ("10h"). */
    val countdown = TextStyle(fontFamily = FontFamily.Default, fontWeight = FontWeight.Normal, fontSize = 26.sp, lineHeight = 30.sp)
    /** Small caps labels ("PLATFORM", "ARRIVING NDLS · 08:32"). */
    val overline = TextStyle(fontFamily = FontFamily.Default, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 16.sp, letterSpacing = 0.5.sp)
}

@Composable
fun TrainyTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, typography = typography) {
        // Text drawn straight on the map or a custom background (not in a Surface) is light too.
        CompositionLocalProvider(LocalContentColor provides scheme.onSurface, content = content)
    }
}
