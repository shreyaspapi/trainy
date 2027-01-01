package app.trainy.ui.weather

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.Air
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Cyclone
import androidx.compose.material.icons.rounded.Dehaze
import androidx.compose.material.icons.rounded.Grain
import androidx.compose.material.icons.rounded.Thunderstorm
import androidx.compose.material.icons.rounded.Tornado
import androidx.compose.material.icons.rounded.Umbrella
import androidx.compose.material.icons.rounded.WbCloudy
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import app.trainy.core.WeatherSpot
import app.trainy.core.tr

/**
 * WeatherKit condition codes (what the backend sends as `conditionCode`, and
 * what `ForecastHour.symbol` holds on Android) drawn as Material icons, the
 * stand-in for the SF Symbols WeatherKit names on iOS.
 */
object WeatherIcons {
    /** The closest Material Rounded icon for a condition code; a cloud when the code is unknown. */
    fun icon(conditionCode: String): ImageVector = when (conditionCode) {
        "Clear", "MostlyClear", "Hot", "Frigid" -> Icons.Rounded.WbSunny
        "PartlyCloudy" -> Icons.Rounded.WbCloudy
        "Cloudy", "MostlyCloudy" -> Icons.Rounded.Cloud
        "Fog", "Foggy", "Haze", "Smoke", "Smoky", "Dust", "BlowingDust" -> Icons.Rounded.Dehaze
        "Breezy", "Windy" -> Icons.Rounded.Air
        "Drizzle", "FreezingDrizzle" -> Icons.Rounded.Grain
        "Rain", "HeavyRain", "Showers", "ScatteredShowers", "SunShowers", "MixedRainfall", "FreezingRain" -> Icons.Rounded.Umbrella
        "Snow", "HeavySnow", "Flurries", "SunFlurries", "SnowShowers", "ScatteredSnowShowers", "Blizzard", "BlowingSnow",
        "Sleet", "Hail", "WintryMix", "MixedRainAndSleet", "MixedRainAndSnow", "MixedSnowAndSleet" -> Icons.Rounded.AcUnit
        "Thunderstorms", "Thunderstorm", "IsolatedThunderstorms", "ScatteredThunderstorms", "StrongStorms", "SevereThunderstorm" -> Icons.Rounded.Thunderstorm
        "Hurricane", "TropicalStorm" -> Icons.Rounded.Cyclone
        "Tornado" -> Icons.Rounded.Tornado
        else -> Icons.Rounded.Cloud
    }

    /** The icon's colour, like the multicolour SF Symbols: sun yellow, rain blue, storms orange. */
    fun tint(conditionCode: String): Color = when (icon(conditionCode)) {
        Icons.Rounded.WbSunny -> Color(0xFFFFD60A)
        Icons.Rounded.Umbrella, Icons.Rounded.Grain -> Color(0xFF4FC3F7)
        Icons.Rounded.AcUnit -> Color(0xFFDCE9FF)
        Icons.Rounded.Thunderstorm, Icons.Rounded.Cyclone, Icons.Rounded.Tornado -> Color(0xFFFFA94D)
        else -> Color(0xFFE1E2EA)
    }

    /** The soft circle under a map reading, by how hard it rains (Swift `WeatherSpotLabel.fill`). */
    fun fill(spot: WeatherSpot): Color = when (spot.level) {
        3 -> Color(0xFFB04CFF)
        2 -> Color(0xFF2F6BFF)
        1 -> Color(0xFF4FC3F7)
        else -> Color.Transparent
    }

    /** The icon a map reading shows: a storm overrides the conditions. */
    fun icon(spot: WeatherSpot): ImageVector = if (spot.stormy) Icons.Rounded.Thunderstorm else icon(spot.symbol)
}

/**
 * "Weather data from Apple Weather · Data sources", linking to WeatherKit's
 * legal page. WeatherKit's terms ask for it wherever its data is shown, so
 * put it under the Good to Know forecast and on the weather sheet.
 */
@Composable
fun WeatherAttribution(modifier: Modifier = Modifier) {
    val attribution = WeatherSource.attribution
    val linkColor = MaterialTheme.colorScheme.primary
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            buildAnnotatedString {
                append(tr("Weather data from %@", attribution.serviceName))
                append(" · ")
                withLink(
                    LinkAnnotation.Url(
                        // Apple's attribution page, as on iOS and in Settings (the server sends a developer page).
                        app.trainy.ui.settings.TrainyLinks.weatherAttribution,
                        TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline)),
                    )
                ) { append(tr("Data sources")) }
            },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
